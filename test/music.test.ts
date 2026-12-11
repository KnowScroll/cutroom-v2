import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { z } from 'zod';

// engine/audio.mjs pickMusic against a fake OpenRouter (CUTROOM_OPENROUTER_URL, tests only) and a temp CUTROOM_VAR (#95).
// The engine reads CUTROOM_VAR when it is imported, so the variable is set first and the module imported after.

const root = mkdtempSync(path.join(tmpdir(), 'cutroom-music-'));
const varDir = path.join(root, 'var');
process.env['CUTROOM_VAR'] = varDir;
const { pickMusic } = await import('../engine/audio.mjs');

const tone = path.join(root, 'tone.mp3');
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-f',
  'lavfi',
  '-i',
  'sine=f=440:d=40',
  '-af',
  "volume='min(1,0.2+t/30)':eval=frame",
  tone,
]);
const toneBytes = readFileSync(tone);
const toneSha = createHash('sha256').update(toneBytes).digest('hex');
const lib = path.join(varDir, 'music-library');
const Row = z.object({
  sha256: z.string(),
  file: z.string(),
  model: z.string(),
  prompt: z.string(),
  mood: z.array(z.string()),
  bpm: z.array(z.number()).nullable(),
  length_s: z.number().nullable(),
  created: z.string(),
  job: z.string(),
});
const rows = (): z.infer<typeof Row>[] =>
  readFileSync(path.join(lib, 'index.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => Row.parse(JSON.parse(l)));

let status = 200;
let junk = false;
let models: string[] = [];
const plan = { music: { feel: 'Driving Bright', bpm: '90-115' } };

const server: Server = createServer((req, res) => {
  let body = '';
  req.on('data', (c: Buffer) => (body += c.toString()));
  req.on('end', () => {
    models.push(z.object({ model: z.string() }).parse(JSON.parse(body)).model);
    if (status !== 200) {
      res.writeHead(status).end('boom');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const b64 = junk
      ? Buffer.from('not audio at all').toString('base64')
      : toneBytes.toString('base64');
    const half = Math.floor(b64.length / 8) * 4; // split on a base64 quad so each chunk decodes alone
    for (const part of [b64.slice(0, half), b64.slice(half)])
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { audio: { data: part } } }] })}\n\n`);
    res.end(`data: ${JSON.stringify({ choices: [], usage: { cost: 0.04 } })}\n\ndata: [DONE]\n\n`);
  });
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
process.env['CUTROOM_OPENROUTER_URL'] =
  `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
// an empty, fresh CC BY catalogue so no test touches the network
mkdirSync(path.join(varDir, 'cache'), { recursive: true });
writeFileSync(path.join(varDir, 'cache', 'incompetech_pieces.json'), '[]');
process.on('exit', () => {
  rmSync(root, { recursive: true, force: true });
});

function fresh(): string {
  status = 200;
  junk = false;
  models = [];
  rmSync(lib, { recursive: true, force: true });
  return mkdtempSync(path.join(root, 'work-'));
}

await test('Lyria is called first with the clip model for 30 s and the pro model for 45 s, and the track is saved', async () => {
  for (const [dur, model] of [
    [30, 'google/lyria-3-clip-preview'],
    [45, 'google/lyria-3-pro-preview'],
  ] as const) {
    const work = fresh();
    const bed = await pickMusic({ key: 'k', plan, dur, payoff: dur - 5, workDir: work });
    assert.deepEqual(models, [model]);
    assert.equal(bed.source, 'lyria');
    assert.equal(bed.usd, 0.04);
    const [row, ...more] = rows();
    assert.ok(row);
    assert.equal(more.length, 0);
    assert.equal(row.sha256, toneSha);
    assert.equal(row.file, `${toneSha}.mp3`);
    assert.equal(row.model, model);
    assert.deepEqual(row.mood, ['Driving', 'Bright']);
    assert.deepEqual(row.bpm, [90, 115]);
    assert.ok((row.length_s ?? 0) > 39);
    assert.deepEqual(readFileSync(path.join(lib, row.file)), toneBytes);
    assert.deepEqual(
      readdirSync(lib).filter((f) => f.endsWith('.part')),
      [],
    );
    assert.ok(existsSync(path.join(work, 'music_lyria.mp3')));
    assert.ok(existsSync(path.join(work, 'music.json')));
  }
});

await test('a resumed run with music.json makes no Lyria call', async () => {
  const work = fresh();
  await pickMusic({ key: 'k', plan, dur: 30, payoff: 25, workDir: work });
  models = [];
  const again = await pickMusic({ key: 'k', plan, dur: 28, payoff: 22, workDir: work });
  assert.deepEqual(models, []);
  assert.equal(again.source, 'lyria');
  assert.equal(again.usd, 0);
  assert.equal(rows().length, 1);
});

await test('when Lyria answers 500 a saved Lyria track that matches mood and bpm is reused', async () => {
  const work = fresh();
  await pickMusic({ key: 'k', plan, dur: 30, payoff: 25, workDir: work }); // saves one matching track
  const other = Buffer.concat([toneBytes, Buffer.from('x')]); // a track of another mood
  const otherSha = createHash('sha256').update(other).digest('hex');
  writeFileSync(path.join(lib, `${otherSha}.mp3`), other);
  appendFileSync(
    path.join(lib, 'index.jsonl'),
    JSON.stringify({
      sha256: otherSha,
      file: `${otherSha}.mp3`,
      model: 'm',
      prompt: 'p',
      mood: ['Dark'],
      bpm: [60, 70],
      length_s: 40,
      created: '2026-01-01T00:00:00Z',
      job: 'j',
    }) + '\n',
  );
  status = 500;
  models = [];
  const next = fresh2(work);
  const bed = await pickMusic({ key: 'k', plan, dur: 30, payoff: 25, workDir: next });
  assert.equal(models.length, 1);
  assert.equal(bed.source, 'lyria');
  assert.equal(bed.reused, true);
  assert.equal(bed.usd, 0);
  assert.equal(path.basename(bed.file), `${toneSha}.mp3`);
  assert.equal(rows().length, 2, 'a failed call adds no index line');
});

await test('with Lyria down and nothing in the library the synth is used', async () => {
  const work = fresh();
  status = 500;
  const bed = await pickMusic({ key: 'k', plan, dur: 12, payoff: 9, workDir: work });
  assert.equal(models.length, 1);
  assert.equal(bed.source, 'synth');
  assert.equal(existsSync(path.join(lib, 'index.jsonl')), false);
});

await test('without a key Lyria is not called; --music-source synth and lyria are honoured', async () => {
  const work = fresh();
  const none = await pickMusic({ key: undefined, plan, dur: 12, payoff: 9, workDir: work });
  assert.deepEqual(models, []);
  assert.equal(none.source, 'synth');
  const synth = await pickMusic({
    key: 'k',
    plan,
    dur: 12,
    payoff: 9,
    workDir: fresh(),
    source: 'synth',
  });
  assert.deepEqual(models, []);
  assert.equal(synth.source, 'synth');
  // 'lyria' never searches the library: a saved track is ignored when Lyria fails
  await pickMusic({ key: 'k', plan, dur: 30, payoff: 25, workDir: fresh2(work) });
  status = 500;
  const only = await pickMusic({
    key: 'k',
    plan,
    dur: 30,
    payoff: 25,
    workDir: fresh2(work),
    source: 'lyria',
  });
  assert.equal(only.source, 'synth');
});

function fresh2(sibling: string): string {
  return mkdtempSync(path.join(path.dirname(sibling), 'work-'));
}

await test('a paid Lyria track that cannot be fitted falls to the synth and its cost still counts', async () => {
  const work = fresh();
  junk = true;
  const bed = await pickMusic({ key: 'k', plan, dur: 12, payoff: 9, workDir: work });
  assert.equal(models.length, 1);
  assert.equal(bed.source, 'synth');
  assert.equal(bed.usd, 0.04);
});

// a 40 s track that is loudest at the start: it can never pass music_fit (rise far below -1 dB)
const fading = path.join(root, 'fading.mp3');
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-f',
  'lavfi',
  '-i',
  'sine=f=330:d=40',
  '-af',
  "volume='max(0.01,1-t/20)':eval=frame",
  fading,
]);

function saveChoice(work: string, file: string, pass: boolean): void {
  writeFileSync(
    path.join(work, 'music.json'),
    JSON.stringify({
      source: 'lyria',
      title: 'saved choice',
      file,
      credit: null,
      fit: { start: 0, pass },
    }),
  );
}

await test('a saved choice that now fails music_fit is chosen again from the free chain, never bought again (#112)', async () => {
  const work = fresh();
  saveChoice(work, fading, true); // the file's old verdict is not trusted: it is measured again
  const bed = await pickMusic({ key: 'k', plan, dur: 30, payoff: 25, workDir: work });
  assert.deepEqual(models, [], 'no second Lyria purchase in one job');
  assert.equal(bed.usd, 0);
  if (bed.fit.pass) assert.notEqual(bed.file, fading);
  else
    assert.equal(
      bed.file,
      fading,
      'with nothing better, the failing real track is kept over the synth',
    );
});

await test('a saved choice shorter than the new film is chosen again (#112)', async () => {
  const work = fresh();
  saveChoice(work, tone, true); // 40 s track, 45 s film
  const bed = await pickMusic({ key: 'k', plan, dur: 45, payoff: 40, workDir: work });
  assert.deepEqual(models, [], 'no second Lyria purchase in one job');
  assert.equal(bed.usd, 0);
});

await test('a saved choice that passes and covers the film is reused with no call (#112)', async () => {
  const work = fresh();
  saveChoice(work, tone, false);
  const bed = await pickMusic({ key: 'k', plan, dur: 30, payoff: 25, workDir: work });
  assert.deepEqual(models, []);
  assert.equal(bed.file, tone);
  assert.equal(bed.fit.pass, true);
  assert.equal(bed.usd, 0);
});

await test('the synth bed states a failed music_fit with a reason, never an unknown (#112)', async () => {
  const bed = await pickMusic({ key: undefined, plan, dur: 12, payoff: 9, workDir: fresh() });
  assert.equal(bed.source, 'synth');
  assert.equal(bed.fit.pass, false);
  assert.match(String(bed.fit.reason), /not measured/);
});

await test('an unreachable CC BY library host is logged with the error (#112)', async (t) => {
  const work = fresh();
  status = 500;
  const cache = path.join(varDir, 'cache', 'incompetech_pieces.json');
  const old = new Date(Date.now() - 90 * 86400e3);
  utimesSync(cache, old, old); // stale, so the catalogue is fetched
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString();
    if (url.includes('incompetech.com'))
      return Promise.reject(new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }));
    return realFetch(input, init);
  });
  const lines: string[] = [];
  t.mock.method(console, 'log', (...a: unknown[]) => lines.push(a.join(' ')));
  t.after(() => {
    utimesSync(cache, new Date(), new Date());
  });
  await pickMusic({ key: 'k', plan, dur: 12, payoff: 9, workDir: work });
  t.mock.restoreAll();
  const line = lines.find((l) => l.includes('incompetech.com) search failed'));
  assert.ok(line, lines.join('\n'));
  assert.match(line, /fetch failed: ENOTFOUND/);
  utimesSync(cache, new Date(), new Date());
});

server.close();
