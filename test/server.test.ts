import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { rmSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parseConfig } from '../src/config.ts';
import { ReelResult } from '../src/contract.ts';
import { createM3 } from '../src/minimax.ts';
import { startWorker } from '../src/queue.ts';
import { RunRecord, runDir } from '../src/record.ts';
import { createApi } from '../src/server.ts';
import { syncTemplates } from '../src/templates.ts';
import { startFakeMiniMax, type Step } from './fixtures/fake-minimax.ts';

const root = await mkdtemp(path.join(tmpdir(), 'cutroom-server-'));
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
const review = reply({
  approve: true,
  summary: 'Ready.',
  scores: { hook: 4, clarity: 4, visual: 3, pacing: 4, audio: 4, fit: 4 },
  notes: {},
});

const TOKEN = 'test-token-0123456789';
const auth = { authorization: `Bearer ${TOKEN}` };

/** The API and a worker on a random port, a temp var folder, a fake engine and a fake MiniMax. */
async function withService(
  script: Step[],
  body: (base: string, varDir: string) => Promise<void>,
): Promise<void> {
  const varDir = await mkdtemp(path.join(root, 'var-'));
  await syncTemplates(originalsDir, path.join(varDir, 'templates'));
  const fake = await startFakeMiniMax(script);
  const worker = startWorker(
    {
      config: parseConfig({
        MINIMAX_API_KEY: 'test-key',
        CUTROOM_VAR: varDir,
        CUTROOM_ENGINE: fakeEngine,
        CUTROOM_VOICE_MODELS: 'heygen,minimax',
      }),
      m3: createM3({ apiKey: 'test-key', endpoint: fake.url, retryWaitsMs: [] }),
      originalsDir,
    },
    20,
  );
  const server = createApi({ varDir, token: TOKEN, onEnqueue: worker.wake });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await body(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}`, varDir); // listening on a TCP port: AddressInfo
  } finally {
    server.closeAllConnections();
    server.close();
    await worker.stop();
    await fake.close();
  }
}

const postReel = (base: string, body: unknown, headers: Record<string, string> = auth) =>
  fetch(`${base}/reels`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

await test('401 without or with a wrong token, on every route but /health', async () => {
  await withService([], async (base) => {
    const wrong = { authorization: 'Bearer wrong' };
    for (const headers of [{}, wrong, { authorization: TOKEN }]) {
      assert.equal((await postReel(base, { request: 'x' }, headers)).status, 401);
      assert.equal((await fetch(`${base}/reels/20260101-000000-x`, { headers })).status, 401);
    }
  });
});

await test('health needs no token', async () => {
  await withService([], async (base) => {
    const res = await fetch(`${base}/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  });
});

await test('400 on a bad body, nothing is queued', async () => {
  await withService([], async (base, varDir) => {
    const bad: unknown[] = [
      'not json',
      {},
      { request: '' },
      { request: 'x'.repeat(4001) },
      { request: 5 },
      { request: 'ok', seconds: 29 },
      { request: 'ok', seconds: 91 },
      { request: 'ok', template: 'no-such-template' },
      { request: 'ok', extra: 1 },
    ];
    for (const body of bad) {
      const res = await postReel(base, body);
      assert.equal(res.status, 400, JSON.stringify(body).slice(0, 60));
    }
    await assert.rejects(readFile(path.join(varDir, 'runs', 'index.jsonl')));
    const ok = await postReel(base, { request: 'x'.repeat(4000), seconds: 30, template: 'alpha' });
    assert.equal(ok.status, 202);
    // a client that escapes every non-ASCII character (Python json.dumps) sends 6 bytes per character
    const escaped = `{"request":"${'\\u00e9'.repeat(4000)}","seconds":45}`;
    assert.ok(escaped.length > 16 * 1024);
    assert.equal((await postReel(base, escaped)).status, 202);
  });
});

await test('POST, poll, done, and the downloaded reel equals the file', async () => {
  await withService([intake, review], async (base, varDir) => {
    const res = await postReel(base, { request: 'how big is the Sun' });
    assert.equal(res.status, 202);
    const { id } = (await res.json()) as { id: string }; // the body is what this server just sent
    assert.match(id, /^\d{8}-\d{6}-how-big-is-the-sun$/);

    let state: { status: string; stage: string; cuts: unknown[]; report: unknown } | undefined;
    for (let i = 0; i < 400; i++) {
      const r = await fetch(`${base}/reels/${id}`, { headers: auth });
      assert.equal(r.status, 200);
      state = (await r.json()) as typeof state; // this server's own JSON
      if (state?.status === 'done') break;
      assert.notEqual(state?.status, 'failed');
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(state?.status, 'done');
    assert.equal(state.cuts.length, 1);
    assert.notEqual(state.report, null);

    const mp4 = await fetch(`${base}/reels/${id}/reel.mp4`, { headers: auth });
    assert.equal(mp4.status, 200);
    assert.equal(mp4.headers.get('content-type'), 'video/mp4');
    const bytes = Buffer.from(await mp4.arrayBuffer());
    const file = await readFile(path.join(runDir(varDir, id), 'reel-v1', 'reel.mp4'));
    assert.ok(file.length > 0);
    assert.equal(mp4.headers.get('content-length'), String(file.length));
    assert.ok(bytes.equals(file));

    const report = await fetch(`${base}/reels/${id}/report`, { headers: auth });
    assert.equal(report.status, 200);
    const run = (await report.json()) as { id: string; status: string }; // run.json
    assert.deepEqual([run.id, run.status], [id, 'done']);
  });
});

await test('a queued job has no reel and no report yet (404)', async () => {
  await withService([], async (base, varDir) => {
    const { createJob } = await import('../src/record.ts');
    const job = await createJob(varDir, { request: 'waiting' });
    const status = await fetch(`${base}/reels/${job.id}`, { headers: auth });
    assert.equal(((await status.json()) as { status: string }).status, 'queued');
    for (const tail of ['/reel.mp4', '/report']) {
      assert.equal((await fetch(`${base}/reels/${job.id}${tail}`, { headers: auth })).status, 404);
    }
  });
});

await test('404 for an unknown id; a malformed id is refused before any file is read', async () => {
  await withService([], async (base, varDir) => {
    assert.equal(
      (await fetch(`${base}/reels/20260101-000000-nope`, { headers: auth })).status,
      404,
    );
    // a real job.json outside runs/, reachable only by walking out of the folder
    await writeFile(path.join(varDir, 'job.json'), '{}');
    await mkdir(path.join(varDir, 'runs'), { recursive: true });
    for (const id of ['..%2F..', '..%2Fjob.json', '%2e%2e', '..', 'a%2Fb', '%zz', '..%5C..']) {
      for (const tail of ['', '/report', '/reel.mp4']) {
        const res = await fetch(`${base}/reels/${id}${tail}`, { headers: auth });
        assert.equal(res.status, 404, `${id}${tail}`);
      }
    }
    assert.equal((await fetch(`${base}/nothing`, { headers: auth })).status, 404);
  });
});

await test('serve: needs the token, then serves with the templates synced', async () => {
  const varDir = await mkdtemp(path.join(root, 'var-'));
  const env = {
    ...process.env,
    CUTROOM_ENV_FILE: undefined,
    MINIMAX_API_KEY: 'test-key',
    CUTROOM_VAR: varDir,
    CUTROOM_ENGINE: fakeEngine,
    CUTROOM_PORT: '18765',
    CUTROOM_HOST: '127.0.0.1',
  };
  const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
  const noToken = spawn(process.execPath, [cli, 'serve'], {
    env: { ...env, CUTROOM_API_TOKEN: '' },
  });
  const code = ((await once(noToken, 'exit')) as [number | null])[0]; // 'exit' emits [code, signal]
  assert.notEqual(code, 0);

  const child = spawn(process.execPath, [cli, 'serve'], {
    env: { ...env, CUTROOM_API_TOKEN: TOKEN },
  });
  try {
    let up = false;
    for (let i = 0; i < 200 && !up; i++) {
      up = await fetch('http://127.0.0.1:18765/health').then(
        (r) => r.ok,
        () => false,
      );
      if (!up) await new Promise((r) => setTimeout(r, 50));
    }
    assert.ok(up, 'serve answered /health');
    const res = await fetch('http://127.0.0.1:18765/reels/20260101-000000-x');
    assert.equal(res.status, 401);
    // serve synced the templates before it took requests
    await readFile(path.join(varDir, 'templates', 'comic-story.md'));
  } finally {
    child.kill();
    await once(child, 'exit');
  }
});

const get = (base: string, tail: string) => fetch(`${base}${tail}`, { headers: auth });

async function waitDone(base: string, id: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    const state = (await (await get(base, `/reels/${id}`)).json()) as { status: string };
    if (state.status === 'done') return;
    assert.notEqual(state.status, 'failed');
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.fail('job did not finish');
}

await test('request_id: a repeat returns the first job, a changed body is 409, two at once make one job', async () => {
  await withService([intake, review], async (base, varDir) => {
    const body = { request: 'how big is the Sun', seconds: 45, request_id: 'ks:order-1' };
    const [a, b] = await Promise.all([postReel(base, body), postReel(base, body)]);
    const sent = [a, b].map((r) => r.status).sort();
    assert.deepEqual(sent, [200, 202]);
    const [ja, jb] = [(await a.json()) as { id: string }, (await b.json()) as { id: string }]; // our own JSON
    assert.equal(ja.id, jb.id);
    assert.deepEqual(await (await postReel(base, body)).json(), { id: ja.id, existing: true });
    // key order does not matter; the body does
    const same = await postReel(base, {
      seconds: 45,
      request_id: 'ks:order-1',
      request: body.request,
    });
    assert.equal(same.status, 200);
    const other = await postReel(base, { ...body, request: 'how big is the Moon' });
    assert.equal(other.status, 409);
    assert.deepEqual(await other.json(), { error: 'request_id reused with a different body' });
    for (const bad of ['', 'has space', 'x'.repeat(129), 'a/b']) {
      assert.equal((await postReel(base, { request: 'ok', request_id: bad })).status, 400, bad);
    }
    await waitDone(base, ja.id);
    const names = (await readdir(path.join(varDir, 'runs'))).filter((n) => n !== 'index.jsonl');
    assert.deepEqual(names, [ja.id]);
    const job = JSON.parse(
      await readFile(path.join(runDir(varDir, ja.id), 'job.json'), 'utf8'),
    ) as {
      request_id: string;
    };
    assert.equal(job.request_id, 'ks:order-1');
  });
});

await test('lookup by request id works for a new server on the same folder, and 404s otherwise', async () => {
  await withService([intake, review], async (base, varDir) => {
    const made = await postReel(base, { request: 'how big is the Sun', request_id: 'again.1' });
    const { id } = (await made.json()) as { id: string }; // our own JSON
    const restarted = createApi({ varDir, token: TOKEN });
    restarted.listen(0, '127.0.0.1');
    await once(restarted, 'listening');
    try {
      const other = `http://127.0.0.1:${String((restarted.address() as AddressInfo).port)}`; // TCP: AddressInfo
      const found = await get(other, '/reels/by-request/again.1');
      assert.equal(found.status, 200);
      const viaId = await get(other, `/reels/${id}`);
      assert.equal(((await found.json()) as { id: string }).id, id);
      assert.equal(viaId.status, 200);
      assert.equal(
        (await postReel(other, { request: 'how big is the Sun', request_id: 'again.1' })).status,
        200,
      );
      for (const rid of ['unknown', 'report', '..', 'a%2Fb']) {
        assert.equal((await get(other, `/reels/by-request/${rid}`)).status, 404, rid);
      }
    } finally {
      restarted.closeAllConnections();
      restarted.close();
    }
  });
});

await test('result: 404 until done, then a valid object whose sha256 is the served reel', async () => {
  await withService([intake, review], async (base) => {
    const made = await postReel(base, { request: 'how big is the Sun', request_id: 'res-1' });
    const { id } = (await made.json()) as { id: string }; // our own JSON
    assert.equal((await get(base, `/reels/${id}/result`)).status, 404);
    await waitDone(base, id);
    const res = await get(base, `/reels/by-request/res-1`);
    assert.equal(res.status, 200);
    const got = await get(base, `/reels/${id}/result`);
    assert.equal(got.status, 200);
    const result = ReelResult.parse(await got.json());
    assert.equal(result.request_id, 'res-1');
    assert.equal(result.approved, true);
    assert.equal(result.contract, 'cutroom-v2.reel-result.v1');
    assert.deepEqual(
      result.shots.map((s) => [s.start_s, s.end_s, s.facts, s.lines.length]),
      [
        [0, 0.5, ['f1'], 1],
        [0.5, 1, [], 1],
      ],
    );
    assert.equal(result.shots[0]?.lines[0]?.text, 'How big is it?');
    assert.deepEqual(
      [result.shots[1]?.lines[0]?.start_s, result.shots[1]?.lines[0]?.end_s],
      [0.6, 0.9],
    );
    assert.equal(result.mp4.width, 1080);
    assert.equal(result.mp4.height, 1920);
    assert.equal(result.mp4.fps, 30);
    assert.equal(result.mp4.audio_hz, 44100);
    const bytes = Buffer.from(await (await get(base, `/reels/${id}/reel.mp4`)).arrayBuffer());
    assert.equal(result.mp4.bytes, bytes.length);
    assert.equal(result.mp4.sha256, createHash('sha256').update(bytes).digest('hex'));
  });
});

/** The Venus run (a real finished job, four cuts, three fix rounds) with its JSON files trimmed and a tiny reel. */
async function venusVar(): Promise<{ varDir: string; id: string; dir: string }> {
  const varDir = await mkdtemp(path.join(root, 'var-'));
  const id = '20261127-013542-why-a-day-on-venus-is-longer-than-its-ye';
  const dir = runDir(varDir, id);
  await cp(path.join(import.meta.dirname, 'fixtures', 'venus-run'), dir, { recursive: true });
  const mp4 = spawnSync(
    'ffmpeg',
    [
      ...['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=s=108x192:r=30'],
      ...['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:d=1'],
      ...['-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '1'],
      path.join(dir, 'reel-v4', 'reel.mp4'),
    ],
    { encoding: 'utf8' },
  );
  assert.equal(mp4.status, 0, mp4.stderr);
  return { varDir, id, dir };
}

async function withApi(varDir: string, body: (base: string) => Promise<void>): Promise<void> {
  const server = createApi({ varDir, token: TOKEN });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await body(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}`); // TCP: AddressInfo
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

await test('result of a real earlier run: real shot times, the cut it selected, no request id', async () => {
  const { varDir, id, dir } = await venusVar();
  const before = await readFile(path.join(dir, 'run.json'), 'utf8');
  await withApi(varDir, async (base) => {
    const res = await get(base, `/reels/${id}/result`);
    assert.equal(res.status, 200);
    const r = ReelResult.parse(await res.json());
    assert.equal(r.request_id, null);
    assert.equal(r.selected_cut, 4);
    assert.equal(r.approved, false);
    assert.equal(r.title, 'Venus Has the Longest Day');
    assert.equal(r.facts.length, 20);
    assert.equal(r.shots.length, 8);
    assert.deepEqual([r.shots[1]?.start_s, r.shots[1]?.end_s], [4.198, 8.497]);
    assert.deepEqual([r.shots[0]?.lines[0]?.start_s, r.shots[0]?.lines[0]?.end_s], [0.35, 3.598]);
    // film times: line 0 of shot 1 starts 0.35 s into its shot, which starts at 4.198
    assert.deepEqual([r.shots[1]?.lines[0]?.start_s, r.shots[1]?.lines[0]?.end_s], [4.548, 7.897]);
    // the shots tile the film and every line sits inside its shot
    let at = 0;
    for (const s of r.shots) {
      assert.ok(Math.abs(s.start_s - at) <= 0.05);
      at = s.end_s;
      assert.ok(s.lines.length > 0);
      for (const l of s.lines)
        assert.ok(l.start_s >= s.start_s - 0.05 && l.end_s <= s.end_s + 0.05);
    }
    assert.ok(Math.abs(at - r.film_s) <= 0.1);
    assert.deepEqual([...new Set(r.facts.map((f) => f.source))].sort(), ['derived', 'reference']);
    assert.ok(r.blocking_fails.length > 0);
    assert.equal(r.cost_usd, 0.41033401999999997);
    assert.equal(r.mp4.audio_hz, 48000);
    assert.equal(r.mp4.channels, 1);
    assert.match(r.credits, /Whimsy Groove/);
  });
  assert.equal(await readFile(path.join(dir, 'run.json'), 'utf8'), before);
});

await test('result: shots of plan.json and timeline.json that differ in number are a 500, not a guess', async () => {
  const { varDir, id, dir } = await venusVar();
  const file = path.join(dir, 'reel-v4', 'timeline.json');
  const timeline = JSON.parse(await readFile(file, 'utf8')) as { shots: unknown[] }; // the fixture's own file
  timeline.shots.pop();
  await writeFile(file, JSON.stringify(timeline));
  await withApi(varDir, async (base) => {
    const res = await get(base, `/reels/${id}/result`);
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: 'internal error' });
  });
});

await test('request_id: a job whose index entry is missing or torn is still found, not made twice', async () => {
  await withService([intake, review], async (base, varDir) => {
    const body = { request: 'how big is the Sun', request_id: 'lost-index' };
    const { id } = (await (await postReel(base, body)).json()) as { id: string }; // our own JSON
    const index = path.join(varDir, 'requests');
    for (const damage of ['missing', 'torn']) {
      for (const f of await readdir(index)) await rm(path.join(index, f));
      if (damage === 'torn')
        await writeFile(
          path.join(index, `${createHash('sha256').update('lost-index').digest('hex')}.json`),
          '{"req',
        );
      const found = await get(base, '/reels/by-request/lost-index');
      assert.equal(found.status, 200);
      assert.equal(((await found.json()) as { id: string }).id, id);
      for (const f of await readdir(index)) await rm(path.join(index, f));
      const again = await postReel(base, body);
      assert.equal(again.status, 200);
      assert.deepEqual(await again.json(), { id, existing: true });
      assert.equal((await postReel(base, { ...body, request: 'other' })).status, 409);
    }
    const names = (await readdir(path.join(varDir, 'runs'))).filter((n) => n !== 'index.jsonl');
    assert.deepEqual(names, [id]);
  });
});

const FACTS = [
  { id: 'claim-1', text: 'The Sun is a star.' },
  { id: 'claim.2', text: 'Its diameter is about 109 times the Earth.' },
  { id: 'a:3', text: 'Light takes about 8 minutes to arrive.' },
];

await test('facts, research and max_seconds: defaults and 400s, nothing queued on a 400', async () => {
  await withService([], async (base, varDir) => {
    const bad: [string, unknown][] = [
      ['research false without facts', { request: 'ok', research: false }],
      ['research false with 2 facts', { request: 'ok', research: false, facts: FACTS.slice(0, 2) }],
      ['an empty facts list', { request: 'ok', facts: [] }],
      [
        '61 facts',
        {
          request: 'ok',
          facts: Array.from({ length: 61 }, (_, i) => ({ id: `f${String(i)}`, text: 't' })),
        },
      ],
      ['a repeated id', { request: 'ok', facts: [FACTS[0], FACTS[0]] }],
      ['an id of 81 characters', { request: 'ok', facts: [{ id: 'a'.repeat(81), text: 't' }] }],
      ['an id with a space', { request: 'ok', facts: [{ id: 'a b', text: 't' }] }],
      ['an empty text', { request: 'ok', facts: [{ id: 'a', text: '' }] }],
      ['a text of 601 characters', { request: 'ok', facts: [{ id: 'a', text: 'x'.repeat(601) }] }],
      ['an extra key in a fact', { request: 'ok', facts: [{ id: 'a', text: 't', source: 'x' }] }],
      ['max_seconds 29', { request: 'ok', max_seconds: 29 }],
      ['max_seconds 121', { request: 'ok', max_seconds: 121 }],
      ['max_seconds under seconds', { request: 'ok', seconds: 60, max_seconds: 59 }],
      ['research not a boolean', { request: 'ok', facts: FACTS, research: 'no' }],
    ];
    for (const [name, body] of bad) {
      assert.equal((await postReel(base, body)).status, 400, name);
    }
    await assert.rejects(readdir(path.join(varDir, 'runs')));
    const jobOf = async (body: unknown): Promise<Record<string, unknown>> => {
      const res = await postReel(base, body);
      assert.equal(res.status, 202);
      const { id } = (await res.json()) as { id: string };
      const job = JSON.parse(await readFile(path.join(runDir(varDir, id), 'job.json'), 'utf8')) as {
        request: Record<string, unknown>;
      };
      return job.request;
    };
    // facts and no research: research is off
    assert.deepEqual(await jobOf({ request: 'one', facts: FACTS }), {
      request: 'one',
      facts: FACTS,
      research: false,
    });
    // facts and research: both
    assert.equal((await jobOf({ request: 'two', facts: FACTS, research: true }))['research'], true);
    // no facts: research is the default and is not written out
    assert.deepEqual(await jobOf({ request: 'three', research: true }), { request: 'three' });
    // KnowScroll's shape
    const ks = await jobOf({
      request: 'four',
      facts: FACTS,
      seconds: 45,
      max_seconds: 59,
      request_id: 'ks:1',
    });
    assert.equal(ks['max_seconds'], 59);
    assert.equal(ks['seconds'], 45);
    // 91 was over the old cap; 120 is the top of the range (D-477)
    assert.equal((await jobOf({ request: 'cap91', max_seconds: 91 }))['max_seconds'], 91);
    assert.equal((await jobOf({ request: 'cap', max_seconds: 120 }))['max_seconds'], 120);
    // 60 facts of 600 non-ASCII characters, escaped, fit the body limit
    const many = Array.from({ length: 60 }, (_, i) => ({
      id: `f${String(i)}`,
      text: '\u00e9'.repeat(600),
    }));
    assert.equal((await postReel(base, { request: 'five', facts: many })).status, 202);
  });
});

await test('request_id: the facts and the length cap are part of the body that must match', async () => {
  await withService([], async (base) => {
    const body = { request: 'same', facts: FACTS, max_seconds: 59, request_id: 'ks:facts' };
    const first = await postReel(base, body);
    assert.equal(first.status, 202);
    const { id } = (await first.json()) as { id: string };
    const again = await postReel(base, body);
    assert.equal(again.status, 200);
    assert.deepEqual(await again.json(), { id, existing: true });
    // research:false is what facts mean by default, so it is the same order
    assert.equal((await postReel(base, { ...body, research: false })).status, 200);
    for (const other of [
      { ...body, max_seconds: 60 },
      { ...body, facts: FACTS.slice(0, 2).concat({ id: 'x', text: 'y' }) },
      { ...body, research: true },
    ]) {
      assert.equal((await postReel(base, other)).status, 409, JSON.stringify(other).slice(0, 80));
    }
  });
});

await test('D33: the result applies 15 of 30 to a recorded run: approved when it was made and still above 15, never below', async () => {
  const { varDir, id, dir } = await venusVar();
  const file = path.join(dir, 'run.json');
  const run = RunRecord.parse(JSON.parse(await readFile(file, 'utf8')));
  const at = async (scores: Record<string, number>, approved: boolean): Promise<boolean> => {
    const cuts = run.cuts.map((c) =>
      c.n !== 4 || c.review === null
        ? c
        : {
            ...c,
            gates: c.gates.map((g) => ({ ...g, pass: true })),
            review: {
              ...c.review,
              scores: { ...c.review.scores, ...scores },
              notes: {},
              severity: undefined,
              fact_errors: [],
              wrong_template: undefined,
            },
          },
    );
    await writeFile(file, JSON.stringify({ ...run, cuts, approved }));
    let out = false;
    await withApi(varDir, async (base) => {
      out = ReelResult.parse(await (await get(base, `/reels/${id}/result`)).json()).approved;
      const status = (await (await get(base, `/reels/${id}`)).json()) as {
        report: { approved: boolean } | null;
      }; // our own JSON
      assert.equal(status.report?.approved, out, 'the status and the result agree');
    });
    return out;
  };
  const fourteen = { hook: 3, clarity: 3, visual: 2, pacing: 2, audio: 2, fit: 2 };
  const fifteen = { hook: 3, clarity: 3, visual: 3, pacing: 2, audio: 2, fit: 2 };
  assert.equal(await at(fifteen, true), true);
  assert.equal(await at(fourteen, true), false, 'an old approval below 15 does not hold');
  assert.equal(await at(fifteen, false), false, 'a run refused when it was made stays refused');
});
