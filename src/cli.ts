#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { MaxSeconds, SuppliedFacts, orderProblems, storedResearch } from './contract.ts';
import { loadConfig, requireApiToken } from './config.ts';
import { continueStills, runJob, type StillsWaiting } from './job.ts';
import { createM3 } from './minimax.ts';
import { startWorker } from './queue.ts';
import { rereviewCut } from './rereview.ts';
import { readJob, runDir } from './record.ts';
import { createApi } from './server.ts';
import { syncTemplates } from './templates.ts';

// the order fields beyond the request: --seconds is clamped by the intake, not checked here
const OrderExtras = z.strictObject({
  max_seconds: MaxSeconds.optional(),
  facts: SuppliedFacts.optional(),
});

const originalsDir = path.resolve(import.meta.dirname, '..', 'templates');

const usage = `cutroom: turn a request into a vertical reel

Usage:
  cutroom make "<request>" [--template <kind>] [--seconds <n>] [--max-seconds <n>] [--facts <file.json>] [--research true|false] [--stills]
  cutroom continue <id>
  cutroom serve
  cutroom status <id>
  cutroom review <run-folder> --cut <n>
  cutroom sync

Commands:
  make     run one job in the foreground; prints the run folder and the report path
           --stills stops after one still per shot (no music, no video) so you can approve the look
  continue finish a run that is waiting for its stills, from its saved work; nothing paid for is bought again
  serve    the HTTP API and the queue worker (CUTROOM_HOST:CUTROOM_PORT, needs CUTROOM_API_TOKEN)
  status   print a job's status, stage and error
  review   review finished cut <n> of a recorded run again; writes review-<n>-rerun.json beside the originals, keeps them
  sync     bring <var>/templates in line with the originals and print what changed
`;

async function make(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    options: {
      template: { type: 'string' },
      seconds: { type: 'string' },
      'max-seconds': { type: 'string' },
      facts: { type: 'string' },
      research: { type: 'string' },
      stills: { type: 'boolean' },
    },
    allowPositionals: true,
  });
  const request = positionals.join(' ').trim();
  if (request === '') {
    process.stderr.write('make: a request is required\n');
    return 2;
  }
  const seconds = values.seconds === undefined ? undefined : Number(values.seconds);
  if (seconds !== undefined && !(seconds > 0)) {
    process.stderr.write('make: --seconds must be a positive number\n');
    return 2;
  }
  const maxSeconds =
    values['max-seconds'] === undefined ? undefined : Number(values['max-seconds']);
  if (values.research !== undefined && !['true', 'false'].includes(values.research)) {
    process.stderr.write('make: --research must be true or false\n');
    return 2;
  }
  const research = values.research === undefined ? undefined : values.research === 'true';
  let facts: unknown;
  if (values.facts !== undefined) {
    try {
      facts = JSON.parse(await readFile(values.facts, 'utf8'));
    } catch (e) {
      process.stderr.write(
        `make: --facts ${values.facts}: ${e instanceof Error ? e.message : String(e)}\n`,
      );
      return 2;
    }
  }
  const order = OrderExtras.safeParse({
    ...(maxSeconds === undefined ? {} : { max_seconds: maxSeconds }),
    ...(facts === undefined ? {} : { facts }),
  });
  const problems = order.success
    ? orderProblems({ ...order.data, seconds, research })
    : order.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`);
  if (!order.success || problems.length > 0) {
    process.stderr.write(`make: ${problems.join('; ')}\n`);
    return 2;
  }
  const config = loadConfig();
  // Tests point the client at a fake server; nothing else sets this.
  const endpoint = process.env['CUTROOM_MINIMAX_URL'];
  const m3 = createM3({
    apiKey: config.llmApiKey,
    llm: config.llm,
    ...(endpoint === undefined || endpoint === '' ? {} : { endpoint }),
    log: (line) => process.stderr.write(`${line}\n`),
  });
  const run = await runJob({
    config,
    request: {
      request,
      ...(values.template === undefined ? {} : { template: values.template }),
      ...(seconds === undefined ? {} : { seconds }),
      ...order.data,
      ...storedResearch({ facts: order.data.facts, research }),
      ...(values.stills === true ? { stills: true } : {}),
    },
    m3,
    log: (line) => process.stdout.write(`${line}\n`),
  });
  if ('kind' in run) return printStills(run);
  const folder = runDir(config.varDir, run.id);
  process.stdout.write(`run folder: ${folder}\nreport: ${path.join(folder, 'report.md')}\n`);
  if (run.status === 'failed') {
    process.stderr.write(`job failed: ${run.error ?? 'no error recorded'}\n`);
    return 1;
  }
  return 0;
}

function printStills(run: StillsWaiting): number {
  process.stdout.write(
    `${[
      'stopped at the stills: no music bought, no video made',
      `run: ${run.id} (waiting for your approval)`,
      `contact sheet: ${run.sheet}`,
      ...run.files.map((f) => `still: ${f}`),
      `cost so far: $${run.usd.toFixed(3)}`,
      `to finish this run from its saved work: cutroom continue ${run.id}`,
    ].join('\n')}\n`,
  );
  return 0;
}

const JOB_ID = /^\d{8}-\d{6}-[a-z0-9]+(?:-[a-z0-9]+)*$/;

function m3Of(config: ReturnType<typeof loadConfig>): ReturnType<typeof createM3> {
  // Tests point the client at a fake server; nothing else sets this.
  const endpoint = process.env['CUTROOM_MINIMAX_URL'];
  return createM3({
    apiKey: config.llmApiKey,
    llm: config.llm,
    ...(endpoint === undefined || endpoint === '' ? {} : { endpoint }),
    log: (line) => process.stderr.write(`${line}\n`),
  });
}

async function continueRun(args: string[]): Promise<number> {
  const id = args[0];
  if (id === undefined || !JOB_ID.test(id)) {
    process.stderr.write('continue: usage: cutroom continue <id>\n');
    return 2;
  }
  const config = loadConfig();
  let run;
  try {
    run = await continueStills({
      config,
      id,
      m3: m3Of(config),
      log: (line) => process.stdout.write(`${line}\n`),
    });
  } catch (e) {
    process.stderr.write(`continue: ${e instanceof Error ? e.message : String(e)}\n`);
    return 1;
  }
  const folder = runDir(config.varDir, run.id);
  process.stdout.write(`run folder: ${folder}\nreport: ${path.join(folder, 'report.md')}\n`);
  if (run.status === 'failed') {
    process.stderr.write(`job failed: ${run.error ?? 'no error recorded'}\n`);
    return 1;
  }
  return 0;
}

async function review(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    options: { cut: { type: 'string' } },
    allowPositionals: true,
  });
  const folder = positionals[0];
  const cut = Number(values.cut);
  if (folder === undefined || !Number.isInteger(cut) || cut < 1) {
    process.stderr.write('review: usage: cutroom review <run-folder> --cut <n>\n');
    return 2;
  }
  const config = loadConfig();
  const result = await rereviewCut({
    runDir: path.resolve(folder),
    cut,
    templatesDir: path.join(config.varDir, 'templates'),
    m3: m3Of(config),
  });
  const must = result.mustFix.length > 0 ? ` (${result.mustFix.join(', ')})` : '';
  process.stdout.write(
    `${[
      `review of cut ${String(cut)} written: ${result.file}`,
      `approved: ${result.approved ? 'yes' : 'no'} (${result.why}; the review said ${result.review.approve ? 'approve' : 'fixes wanted'})`,
      `blocking gate FAILs: ${String(result.blockingFails)}, fact errors: ${String(result.factErrors)}, must-fix notes: ${String(result.mustFix.length)}${must}`,
      ...Object.entries(result.review.dropped_notes ?? {}).map(
        ([key, d]) => `dropped, the frames contradict it: ${key} (${d.frames_show})`,
      ),
      ...(result.review.dropped_shapes ?? []).map(
        (d) => `dropped, the drawn curve disproves it: ${d.what} (${d.said})`,
      ),
      ...Object.entries(result.review.softened_notes ?? {}).map(
        ([key, d]) => `now polish, not a fault that blocks: ${key} (${d.frames_show})`,
      ),
      ...(result.restated.length > 0
        ? [
            `fact errors that restated their claim, asked once more: ${String(result.restated.length)}`,
          ]
        : []),
      `cost: $${result.usd.toFixed(3)}`,
    ].join('\n')}\n`,
  );
  return 0;
}

async function sync(): Promise<number> {
  const config = loadConfig();
  const result = await syncTemplates(originalsDir, path.join(config.varDir, 'templates'));
  for (const e of result.events) process.stdout.write(`${e.action}: ${e.file} (${e.detail})\n`);
  if (result.events.length === 0) process.stdout.write('templates are in sync\n');
  for (const c of result.conflicts) process.stdout.write(`conflict: ${c}\n`);
  return result.conflicts.length === 0 ? 0 : 1;
}

async function status(args: string[]): Promise<number> {
  const id = args[0];
  if (id === undefined || !JOB_ID.test(id)) {
    process.stderr.write('status: a job id is required\n');
    return 2;
  }
  const config = loadConfig();
  let job;
  try {
    job = await readJob(config.varDir, id);
  } catch {
    process.stderr.write(`status: no job ${id}\n`);
    return 1;
  }
  process.stdout.write(`${job.id}\nstatus: ${job.status}\nstage: ${job.stage}\n`);
  if (job.status === 'waiting') {
    process.stdout.write(`waiting for your approval of the stills: cutroom continue ${job.id}\n`);
  }
  if (job.error !== null) process.stdout.write(`error: ${job.error}\n`);
  process.stdout.write(`folder: ${runDir(config.varDir, id)}\n`);
  return job.status === 'failed' ? 1 : 0;
}

async function serve(): Promise<number> {
  const config = loadConfig();
  const token = requireApiToken(config);
  const log = (line: string): void => {
    process.stdout.write(`${line}\n`);
  };
  const result = await syncTemplates(originalsDir, path.join(config.varDir, 'templates'));
  for (const c of result.conflicts) log(`sync conflict: ${c}`);
  const worker = startWorker({ config, m3: m3Of(config), log });
  const server = createApi({ varDir: config.varDir, token, onEnqueue: worker.wake });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, resolve);
  });
  log(`serving on ${config.host}:${String(config.port)}`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      server.close();
      server.closeAllConnections();
      // While an engine runs, its own handler (registered later) stops the engine's tree and exits; otherwise exit
      // now. Either way a job left running is resumed by the next start.
      if (process.listenerCount(signal) <= 1) process.exit(signal === 'SIGINT' ? 130 : 143);
    });
  }
  return await new Promise<number>(() => undefined);
}

const [command, ...rest] = process.argv.slice(2);
if (command === 'make') {
  process.exitCode = await make(rest);
} else if (command === 'continue') {
  process.exitCode = await continueRun(rest);
} else if (command === 'serve') {
  process.exitCode = await serve();
} else if (command === 'status') {
  process.exitCode = await status(rest);
} else if (command === 'review') {
  process.exitCode = await review(rest);
} else if (command === 'sync') {
  process.exitCode = await sync();
} else {
  process.stdout.write(usage);
  process.exitCode = command === undefined ? 0 : 2;
}
