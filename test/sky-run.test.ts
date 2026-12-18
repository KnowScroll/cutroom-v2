// cutroom-v2 #201: a sky story through the real engine (engine/asset_reel.mjs) from its saved plan, with a model that refuses every call: every picture
// is made without it, the scenes are in plan.json, where the harness reads them, and a changed line changes its scene.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseLog } from '../src/engine.ts';
import { startFakeMiniMax } from './fixtures/fake-minimax.ts';
import { STORY_B } from './fixtures/sky-stories.ts';

const repo = join(import.meta.dirname, '..');
const PAL = { hero: '#3f46c8', hero2: '#5b7cf0', follow: '#ffc61a', other: '#158a78', strong: '#c8321f', ink: '#1d1a4a', paper: '#fffaf0' }; // prettier-ignore
const dir = await mkdtemp(join(tmpdir(), 'cutroom-sky-'));
const work = join(dir, 'reel-work');
const voice = join(dir, 'var', 'cache', 'voice');
await mkdir(work);
await mkdir(voice, { recursive: true });
const plan = {
  title: 'Sky',
  template: 'breakdown-explainer',
  style: { name: 'Ink', description: 'Ink.', palette: PAL, font: 'Nunito', backgrounds: [{ name: 'day_sky', description: 'A blue sky.' }] }, // prettier-ignore
  cast: { narrator: { voice: 'narrator', asset: null } },
  assets: [{ id: 'light_beam', kind: 'prop', description: 'A beam of light.', w: 800, h: 800, states: [{}], params: [] }], // prettier-ignore
  shots: STORY_B.map((lines, i) => ({ background: 'day_sky', uses: ['light_beam'], idea: 'x', point: `Point ${String(i + 1)}: a kettle on the counter.`, lines: lines.map((text) => ({ who: 'narrator', text })) })), // prettier-ignore
};
await writeFile(join(work, 'plan.json'), JSON.stringify(plan));
await writeFile(join(work, 'reference.txt'), 'Light.');
await writeFile(join(dir, 'empty.env'), '');
const NEW_LINE = 'Up close, sunlight meets the air and leaves in every direction.';
const tone = join(dir, 'tone.mp3');
const ff = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=4', '-ac', '1', '-ar', '48000', tone]); // prettier-ignore
assert.equal(ff.status, 0, String(ff.stderr));
for (const t of [...STORY_B.flat(), NEW_LINE]) {
  const key = createHash('sha1').update(`kokoro-82m|mp3|bm_george|${t}`).digest('hex');
  await copyFile(tone, join(voice, `${key}.mp3`));
}

interface Saved {
  assets: { id: string }[];
  shots: {
    scene?: { id: string };
    simple?: { why: string };
    point?: string;
    lines: { text: string }[];
  }[];
}
async function engine(args: string[]): Promise<{ log: string; asked: number; plan: Saved }> {
  const fake = await startFakeMiniMax(() => ({ kind: 'http', status: 400, body: '{}' }));
  try {
    const child = spawn(
      process.execPath,
      [
        join(repo, 'engine', 'asset_reel.mjs'),
        ...['Why the sky is blue', '--template', 'breakdown-explainer', '--seconds', '75'],
        ...['--rounds', '0', '--out', join(dir, 'reel'), '--voice-model', 'kokoro'],
        ...['--music-source', 'synth', ...args],
      ],
      {
        env: {
          ...process.env,
          CUTROOM_VAR: join(dir, 'var'),
          CUTROOM_ENV_FILE: join(dir, 'empty.env'),
          CUTROOM_MINIMAX_URL: fake.url,
          CUTROOM_LLM_MODEL: '',
          CUTROOM_LLM_PROVIDER: '',
          MINIMAX_API_KEY: 'test-key',
          OPENROUTER_API_KEY: '',
          ELEVENLABS_API_KEY: '',
        },
      },
    );
    let log = '';
    child.stdout.on('data', (d: Buffer) => (log += d.toString()));
    child.stderr.on('data', (d: Buffer) => (log += d.toString()));
    const code = await new Promise<number | null>((resolve) => child.on('close', resolve));
    assert.equal(code, 0, log);
    const saved = JSON.parse(await readFile(join(work, 'plan.json'), 'utf8')) as Saved;
    return { log, asked: fake.requests.length, plan: saved };
  } finally {
    await fake.close();
  }
}
const scenes = (p: Saved) => p.shots.map((s) => s.scene?.id);

await test('every picture of a sky story is made without a model call, and nothing ships failing', async () => {
  const run = await engine(['--until', 'stills']);
  assert.equal(run.asked, 0, run.log);
  assert.deepEqual(parseLog(run.log).failingSteps, []);
  assert.deepEqual(scenes(run.plan), ['look', 'bounce', 'around', 'compare', 'around', 'way', 'away', 'red', 'look']); // prettier-ignore
  assert.ok(run.plan.shots.every((s) => s.simple));
  assert.deepEqual(run.plan.assets.map((a) => a.id), ['sky']); // prettier-ignore
  assert.equal((await readdir(join(dir, 'reel-stills'))).filter((f) => /^shot-/.test(f)).length, 9);
});

await test('a resume keeps the scenes; a new line gets the scene it speaks of, and its shot loses the point written for the old line', async () => {
  const notes = join(dir, 'notes-2.json');
  await writeFile(notes, JSON.stringify({ lines: { '3': [{ who: 'narrator', text: NEW_LINE }] } }));
  const run = await engine(['--apply-notes', notes, '--cut', '2']);
  assert.equal(run.asked, 0, run.log);
  assert.equal(run.plan.shots[2]?.lines[0]?.text, NEW_LINE);
  assert.deepEqual(scenes(run.plan), ['look', 'bounce', 'bounce', 'compare', 'around', 'way', 'away', 'red', 'look']); // prettier-ignore
  assert.deepEqual(parseLog(run.log).failingSteps, []);
  assert.match(await readFile(join(work, 'shot_3.js'), 'utf8'), /h\.sky\("bounce"/);
  // the saved plan and the cut's own plan, which its review reads
  const cut = JSON.parse(await readFile(join(dir, 'reel-v2', 'plan.json'), 'utf8')) as Saved;
  for (const p of [run.plan, cut]) {
    const points = p.shots.map((s) => s.point ?? null);
    assert.deepEqual(points.slice(2, 4), [null, 'Point 4: a kettle on the counter.']);
  }
});

await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
