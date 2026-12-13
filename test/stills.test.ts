import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { access, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { payoffAt, saveStills } from '../engine/stills.mjs';
import { parseConfig } from '../src/config.ts';
import { continueStills, runJob, type StillsWaiting } from '../src/job.ts';
import { readLoop } from '../src/loop.ts';
import { createM3 } from '../src/minimax.ts';
import { drain, enqueue, startWorker, type WorkerOptions } from '../src/queue.ts';
import { readJob, readRunRecord, runDir } from '../src/record.ts';
import { createApi } from '../src/server.ts';
import { KIT } from './fixtures/stage.ts';
import { startFakeMiniMax, type Step } from './fixtures/fake-minimax.ts';

// cutroom-v2 #146: `make --stills` stops after one still per shot; `continue` finishes the same run from its saved work.

const root = await mkdtemp(path.join(tmpdir(), 'cutroom-stills-'));
process.on('exit', () => {
  rmSync(root, { recursive: true, force: true });
});
const fakeEngine = path.join(import.meta.dirname, 'fixtures', 'fake-engine.mjs');
const originalsDir = path.join(root, 'templates');
await mkdir(originalsDir);
await writeFile(path.join(originalsDir, '_base.md'), '# base\n\n## story\nBASE STORY\n');
await writeFile(
  path.join(originalsDir, 'alpha.md'),
  '# alpha\n\n## about\nALPHA ABOUT\n\n## look\nALPHA LOOK\n',
);

const usage = { input_tokens: 1000, output_tokens: 100 };
const reply = (o: unknown): Step => ({ kind: 'stream', chunks: [JSON.stringify(o)], usage });
const intake = reply({
  template: 'alpha',
  fit: 'good',
  reason: 'fits',
  subject: 'the Sun, a star',
  subject_kind: 'data',
  covers: 'ALPHA ABOUT',
  excludes: '',
  audience: 'curious adults',
  goal: 'show the size',
  tone: 'wondering',
  seconds: 45,
});
const approve = reply({
  approve: true,
  summary: 'Ready.',
  scores: { hook: 4, clarity: 4, visual: 3, pacing: 4, audio: 4, fit: 4 },
  notes: {},
});

let counter = 0;
const newVar = (): string => path.join(root, `var${String(++counter)}`);
const optionsFor = (varDir: string, endpoint: string): WorkerOptions => ({
  config: parseConfig({
    MINIMAX_API_KEY: 'test-key',
    CUTROOM_VAR: varDir,
    CUTROOM_ENGINE: fakeEngine,
    CUTROOM_VOICE_MODELS: 'heygen,minimax',
  }),
  m3: createM3({ apiKey: 'test-key', endpoint, retryWaitsMs: [] }),
  originalsDir,
});

const Invocation = z.object({ argv: z.array(z.string()), present: z.array(z.string()) });
async function invocations(varDir: string, id: string) {
  const text = await readFile(
    path.join(runDir(varDir, id), 'reel-work', 'invocations.log'),
    'utf8',
  );
  return text
    .trim()
    .split('\n')
    .map((l) => Invocation.parse(JSON.parse(l)));
}
const exists = (file: string): Promise<boolean> =>
  access(file).then(
    () => true,
    () => false,
  );

/** Runs `make --stills` against the fake engine; the fake MiniMax serves `script` across the stop and the continuation. */
async function stopped(
  script: Step[],
  body: (o: WorkerOptions, waiting: StillsWaiting) => Promise<void>,
): Promise<void> {
  const fake = await startFakeMiniMax(script);
  try {
    const options = optionsFor(newVar(), fake.url);
    const run = await runJob({
      ...options,
      request: { request: 'how big is the Sun', stills: true },
    });
    if (!('kind' in run)) throw new Error('the job did not stop at its stills');
    await body(options, run);
  } finally {
    await fake.close();
  }
}

await test('--stills stops after the stills: files and sheet exist, no music, no video, the run waits', async () => {
  await stopped([intake], async (o, run) => {
    const varDir = o.config.varDir;
    assert.equal(run.files.length, 2);
    for (const f of [...run.files, run.sheet]) assert.ok(await exists(f), f);
    assert.ok(run.sheet.endsWith('contact-sheet.jpg'));
    // the engine ran once, with --until stills, and left no cut (no reel, no audio, no timeline)
    const inv = await invocations(varDir, run.id);
    assert.equal(inv.length, 1);
    assert.ok(inv[0]?.argv.join(' ').includes('--until stills'));
    // only the asset sheets are drawn before the stop (as the engine does): no reel, timeline or audio
    assert.equal(await exists(path.join(run.folder, 'reel-v1', 'assets.jpg')), true);
    for (const f of ['reel.mp4', 'timeline.json', 'audio.json', 'plan.json']) {
      assert.equal(await exists(path.join(run.folder, 'reel-v1', f)), false, f);
    }
    assert.equal(await exists(path.join(run.folder, 'run.json')), false);
    // the cost so far: the engine's calls (0.005) and its voice (0.002), and the intake call
    const intakeUsd =
      (await readLoop(run.folder))?.harness_calls.reduce((a, c) => a + c.usd, 0) ?? 0;
    assert.ok(intakeUsd > 0);
    assert.ok(Math.abs(run.usd - (0.007 + intakeUsd)) < 1e-9, String(run.usd));
    const job = await readJob(varDir, run.id);
    assert.equal(job.status, 'waiting');
    assert.equal(job.stage, 'stills');
    assert.equal(job.error, null);
    assert.equal(job.finished, null);
    assert.equal(job.owner, null);
  });
});

await test('a waiting run is not picked up: drain and the worker leave it, a queued job still runs', async () => {
  await stopped([intake, intake, approve], async (o, run) => {
    const varDir = o.config.varDir;
    assert.deepEqual(await drain(o), []);
    const other = await enqueue(varDir, { request: 'another reel' });
    assert.deepEqual(await drain(o), [other]);
    assert.equal((await readJob(varDir, run.id)).status, 'waiting');
    const worker = startWorker(o, 20);
    await new Promise((r) => setTimeout(r, 200));
    await worker.stop();
    const job = await readJob(varDir, run.id);
    assert.equal(job.status, 'waiting');
    assert.equal((await invocations(varDir, run.id)).length, 1);
  });
});

await test('the API shows a waiting run as running at stage stills, and has no result for it', async () => {
  await stopped([intake], async (o, run) => {
    const server = createApi({ varDir: o.config.varDir, token: 'tok-0123456789abcdef' });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`; // our own server
      const headers = { authorization: 'Bearer tok-0123456789abcdef' };
      const status = await fetch(`${base}/reels/${run.id}`, { headers });
      const body = z.object({ status: z.string(), stage: z.string() }).parse(await status.json());
      assert.deepEqual([body.status, body.stage], ['running', 'stills']);
      assert.equal((await fetch(`${base}/reels/${run.id}/result`, { headers })).status, 404);
    } finally {
      server.close();
      server.closeAllConnections();
    }
  });
});

await test('continue finishes the same run from its saved work: nothing is made or bought again', async () => {
  await stopped([intake, approve], async (o, waiting) => {
    const varDir = o.config.varDir;
    const startedBefore = (await readJob(varDir, waiting.id)).started;
    const run = await continueStills({ ...o, id: waiting.id });
    assert.equal((await readJob(varDir, waiting.id)).started, startedBefore); // the first start is kept
    assert.equal(run.id, waiting.id);
    assert.equal(run.status, 'done');
    assert.equal(run.approved, true);
    const job = await readJob(varDir, waiting.id);
    assert.equal(job.status, 'done');
    // the intake was not asked again (the fake serves intake once, then the review)
    assert.deepEqual(
      run.harness_calls.map((c) => c.step),
      ['intake', 'review-1'],
    );
    const inv = await invocations(varDir, waiting.id);
    assert.equal(inv.length, 2);
    const [first, second] = inv;
    assert.ok(second !== undefined && first !== undefined);
    assert.ok(!second.argv.includes('--until'));
    // every checkpoint the first invocation made was restored, none made again
    for (const f of [
      'script.json',
      'facts.json',
      'plan.json',
      'kit.js',
      'asset_sun.js',
      'shot_1.js',
      'shot_2.js',
    ]) {
      assert.ok(second.present.includes(f), `${f} restored`);
    }
    // the same voice model, so the voice cache is hit
    const voice = (argv: string[]): string | undefined => argv[argv.indexOf('--voice-model') + 1];
    assert.equal(voice(second.argv), voice(first.argv));
    // the stills' spend is in the total and shown as earlier attempts
    const earlier = run.cuts[0]?.engine_cost['earlier attempts']?.usd ?? 0;
    assert.ok(Math.abs(earlier - 0.007) < 1e-9, String(earlier));
    assert.equal((await readRunRecord(varDir, waiting.id)).status, 'done');
    assert.ok(await exists(path.join(runDir(varDir, waiting.id), 'report.md')));
    assert.ok(await exists(path.join(runDir(varDir, waiting.id), 'reel-v1', 'reel.mp4')));
    // a finished run cannot be continued again
    await assert.rejects(continueStills({ ...o, id: waiting.id }), /is done, not waiting/);
  });
});

await test('without the option nothing changes: no --until, no waiting, no stills', async () => {
  const fake = await startFakeMiniMax([intake, approve]);
  try {
    const options = optionsFor(newVar(), fake.url);
    const run = await runJob({ ...options, request: { request: 'how big is the Sun' } });
    assert.equal(run.status, 'done');
    const inv = await invocations(options.config.varDir, run.id);
    assert.equal(inv.length, 1);
    assert.ok(!inv[0]?.argv.includes('--until'));
    assert.equal(await exists(path.join(run.id, 'reel-stills')), false);
    assert.equal((await readJob(options.config.varDir, run.id)).status, 'done');
  } finally {
    await fake.close();
  }
});

await test('the still of a shot is at its cue word plus 0.8 s, else at 55%, never past the last frame', () => {
  const lines = [
    {
      words: [
        { w: 'How', start: 0.1 },
        { w: 'big,', start: 0.4 },
      ],
    },
  ];
  const near = (got: number, want: number): void => {
    assert.ok(Math.abs(got - want) < 1e-9, `${String(got)} is not ${String(want)}`);
  };
  near(payoffAt({ dur: 3, cue: 'big', lines }), 1.2);
  near(payoffAt({ dur: 3, cue: 'Big!', lines }), 1.2);
  near(payoffAt({ dur: 1, cue: 'big', lines }), 1 - 1 / 30);
  near(payoffAt({ dur: 2, cue: 'never', lines }), 1.1);
  near(payoffAt({ dur: 2, lines }), 1.1);
});

interface EngineStage {
  browser: { close: () => Promise<void>; newPage: () => Promise<unknown> };
  newPage: () => Promise<unknown>;
}
const isEngineLib = (m: unknown): m is { launchStage: (url: string) => Promise<EngineStage> } =>
  typeof m === 'object' && m !== null && 'launchStage' in m && typeof m.launchStage === 'function';

// the pixel (r, g, b) at the middle of a still, read back with ffmpeg
function middle(file: string): number[] {
  const r = spawnSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-vf', 'format=rgb24,crop=1:1:540:960', '-f', 'rawvideo', '-'],
    { windowsHide: true },
  );
  assert.equal(r.status, 0, String(r.stderr));
  return [...r.stdout];
}
function size(file: string): string {
  const r = spawnSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file],
    { encoding: 'utf8', windowsHide: true },
  );
  return r.stdout.trim();
}

await test('the stage draws a full-size still per shot at its payoff and a numbered contact sheet', async () => {
  const lib: unknown = await import(
    pathToFileURL(path.join(import.meta.dirname, '..', 'engine', 'lib.mjs')).href
  );
  if (!isEngineLib(lib)) throw new Error('engine/lib.mjs exports no launchStage');
  const url = pathToFileURL(
    path.join(import.meta.dirname, '..', 'engine', 'stage_asset.html'),
  ).href;
  const stage = await lib.launchStage(url);
  try {
    // red until the shot's own 1.2 s (the cue word at 0.4 s plus 0.8 s), then green
    const code = `function draw(ctx, lt, sh, h, kit) { ctx.fillStyle = lt >= 1.19 ? '#00ff00' : '#ff0000'; ctx.fillRect(0, 0, h.W, h.H); }`;
    const lines = [
      { who: 'narrator', text: 'How big', start: 0, end: 1, words: [{ w: 'big', start: 0.4 }] },
    ];
    const shot = (start: number) => ({ start, dur: 3, lines, code, cue: 'big', background: 'x' });
    const tl = {
      W: 1080,
      H: 1920,
      fps: 30,
      total: 6,
      kit: KIT,
      assets: [],
      shots: [shot(0), shot(3)],
    };
    const out = path.join(root, 'stills');
    const made = await saveStills(tl, out, stage);
    assert.equal(made.files.length, 2);
    for (const f of made.files) {
      assert.equal(size(f), '1080,1920');
      assert.deepEqual(
        middle(f)
          .slice(0, 3)
          .map((v) => Math.round(v / 128)),
        [0, 2, 0],
      );
    }
    assert.ok(made.sheet.endsWith('contact-sheet.jpg'));
    assert.equal(size(made.sheet), '564,496'); // two 270 x 480 tiles and the gaps
  } finally {
    await stage.browser.close();
  }
});

const continueScript = path.join(import.meta.dirname, 'fixtures', 'continue.ts');
function runContinue(
  o: WorkerOptions,
  endpoint: string,
  id: string,
): Promise<{ ok?: true | undefined; error?: string | undefined }> {
  const child = spawn(
    process.execPath,
    [
      continueScript,
      JSON.stringify({
        varDir: o.config.varDir,
        engine: fakeEngine,
        endpoint,
        originals: originalsDir,
        id,
      }),
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
  );
  let out = '';
  child.stdout.on('data', (d: Buffer) => {
    out += d.toString();
  });
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', () => {
      try {
        resolve(
          z
            .object({ ok: z.literal(true).optional(), error: z.string().optional() })
            .parse(JSON.parse(out.trim().split('\n').at(-1) ?? '')),
        );
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  });
}

await test('two continues started together: one finishes the run, the other is refused, the run is not failed', async () => {
  for (let round = 0; round < 3; round++) {
    await stopped([intake, approve, approve], async (o, waiting) => {
      const fake = await startFakeMiniMax([approve, approve]);
      try {
        const both = await Promise.all([
          runContinue(o, fake.url, waiting.id),
          runContinue(o, fake.url, waiting.id),
        ]);
        assert.equal(both.filter((r) => r.ok === true).length, 1, JSON.stringify(both));
        assert.equal(both.filter((r) => r.error !== undefined).length, 1, JSON.stringify(both));
        const job = await readJob(o.config.varDir, waiting.id);
        assert.equal(job.status, 'done', String(job.error));
        assert.equal((await invocations(o.config.varDir, waiting.id)).length, 2);
      } finally {
        await fake.close();
      }
    });
  }
});

await test('continue takes over a continued run whose process died; a live run, or one never continued, is refused', async () => {
  await stopped([intake, approve], async (o, waiting) => {
    const varDir = o.config.varDir;
    const dead = spawnSync(process.execPath, ['-e', '']).pid;
    // a continue that crashed: running, owner and claim from a dead process, the marker written
    const jobFile = path.join(waiting.folder, 'job.json');
    const job = JSON.parse(await readFile(jobFile, 'utf8')) as Record<string, unknown>;
    await writeFile(
      jobFile,
      JSON.stringify({ ...job, status: 'running', stage: 'cut-1', owner: { pid: dead } }),
    );
    await writeFile(path.join(waiting.folder, 'continue.claim'), String(dead));
    // never continued (no marker): refused
    await assert.rejects(continueStills({ ...o, id: waiting.id }), /not waiting/);
    await writeFile(path.join(waiting.folder, 'stills-approved.json'), '{}');
    // a live owner: refused
    await writeFile(
      jobFile,
      JSON.stringify({ ...job, status: 'running', owner: { pid: process.pid } }),
    );
    await assert.rejects(continueStills({ ...o, id: waiting.id }), /not waiting/);
    await writeFile(jobFile, JSON.stringify({ ...job, status: 'running', owner: { pid: dead } }));
    const run = await continueStills({ ...o, id: waiting.id });
    assert.equal(run.status, 'done');
    assert.equal((await readJob(varDir, waiting.id)).status, 'done');
  });
});
