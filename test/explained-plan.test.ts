import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { z } from 'zod';
import { startFakeMiniMax, type Step } from './fixtures/fake-minimax.ts';
import { body, KIT } from './fixtures/stage.ts';

// cutroom-v2 #141: the engine's own plan step on breakdown-explainer, with a local stand-in for the model. The script, kit and
// assets are checkpoints, so the plan is the only call; --until assets stops before the voice and the shots are needed.

const repo = join(import.meta.dirname, '..');
const line = (text: string) => [{ who: 'narrator', text, tone: 'calm' }];
const shot = (beat: string, text: string) => ({
  beat,
  point: text,
  device: 'process',
  lines: line(text),
  cue: { word: 'oxygen', show: 'it moves' },
  see: 'it moves',
});
const SCRIPT = {
  title: 'Where oxygen goes',
  question: 'Where does oxygen go?',
  answer: 'Where it runs low.',
  payoff: 'runs low',
  facts: [{ id: 'f1', text: 'Haemoglobin carries oxygen from the lungs to the muscle.' }],
  music: { feel: 'Bright', bpm: 100, payoff_shot: 5 },
  cast: { narrator: {} },
  shots: [
    shot('question', 'Where does your blood drop its oxygen?'),
    shot('show', 'In the lungs, haemoglobin takes oxygen in its seats.'),
    shot('why', 'The blood carries that oxygen along.'),
    shot('show', 'In the muscle the oxygen is low, so seats are filled no more.'),
    shot('answer', 'So oxygen goes where it runs low.'),
  ],
};
const chart = (yName: string | undefined) => ({
  x: { name: 'OXYGEN', low: 'LOW', high: 'HIGH' },
  y: { ...(yName === undefined ? {} : { name: yName }), low: 'NONE', high: 'ALL' },
  lines: [{ shape: 's-curve', mid: 0.2 }],
});
const PLACES = ['track', 'lungs', 'blood', 'fibres', 'track'];
const plan = (yName: string | undefined, carryScale: number) => ({
  style: {
    name: 'ink cutaway',
    description: 'Light and flat.',
    palette: {
      ink: '#1d1a4a',
      paper: '#fffaf0',
      hero: '#3f46c8',
      follow: '#ffc61a',
      other: '#158a78',
      strong: '#c8321f',
    },
    font: 'Nunito',
    backgrounds: ['track', 'lungs', 'blood', 'fibres'].map((name) => ({ name, description: name })),
  },
  subject: { name: 'haemoglobin', asset: 'haemoglobin' },
  cast: {},
  journey: ['LUNGS', 'BLOOD', 'MUSCLE'],
  assets: ['haemoglobin', 'runner'].map((id) => ({
    id,
    kind: 'prop',
    description: `the ${id}`,
    w: 800,
    h: 800,
    params: [],
    states: [{}],
  })),
  shots: PLACES.map((background, i) => ({
    idea: 'the hero stands in its place and changes',
    background,
    uses: ['haemoglobin'],
    stop: [0, 1, 2, 3, 0][i],
    view: ['wide', 'middle', 'middle', 'wide', 'close'][i],
    demo: { how: 'it moves', start: 'before', end: 'after' },
    carry: i === 1 ? [{ thing: 'haemoglobin', x: 540, y: 980, scale: carryScale }] : [],
    sfx: [],
    ...(i === 3 ? { chart: chart(yName) } : {}),
  })),
});

const Saved = z.object({
  journey: z.array(z.string()),
  shots: z.array(z.object({ view: z.string(), stop: z.number(), chart: z.unknown().optional() })),
});

await test('the plan step refuses a chart without an axis name and a small carried hero, then keeps journey, stops and chart', async () => {
  const reply = (p: unknown): Step => ({
    kind: 'stream',
    chunks: [JSON.stringify(p)],
    usage: { input_tokens: 1, output_tokens: 1 },
  });
  const fake = await startFakeMiniMax([
    reply(plan(undefined, 0.28)),
    reply(plan('SEATS FILLED', 1)),
  ]);
  const dir = await mkdtemp(join(tmpdir(), 'cutroom-explained-'));
  try {
    const work = join(dir, 'reel-work');
    await mkdir(work);
    const files: Record<string, string> = {
      'script.json': JSON.stringify(SCRIPT),
      'reference.txt': 'Haemoglobin carries oxygen.',
      'kit.js': KIT,
      'sheet-review.json': '{"rounds":0}',
      'asset_haemoglobin.js': body('haemoglobin', '#3f46c8').code,
      'asset_runner.js': body('runner', '#c8321f').code,
    };
    for (const [name, text] of Object.entries(files)) await writeFile(join(work, name), text);
    await writeFile(join(dir, 'empty.env'), '');
    const args = ['Where does haemoglobin drop oxygen', '--template', 'breakdown-explainer'];
    const child = spawn(
      process.execPath,
      [
        join(repo, 'engine', 'asset_reel.mjs'),
        ...args,
        ...['--seconds', '45', '--rounds', '0', '--out', join(dir, 'reel')],
        ...['--voice-model', 'local', '--music-source', 'synth', '--until', 'assets'],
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
    assert.equal(fake.requests.length, 2, log);
    assert.match(fake.requests[0]?.raw ?? '', /THIS TEMPLATE ADDS/);
    const second = fake.requests[1]?.raw ?? '';
    assert.match(second, /shot 4's chart has no \\"y\\" \\"name\\"/);
    assert.match(second, /only 224 px wide: the hero is never shown small for context/);
    const saved = Saved.parse(JSON.parse(await readFile(join(work, 'plan.json'), 'utf8')));
    assert.deepEqual(saved.journey, ['LUNGS', 'BLOOD', 'MUSCLE']);
    assert.deepEqual(
      saved.shots.map((s) => s.stop),
      [0, 1, 2, 3, 0],
    );
    assert.equal(saved.shots[4]?.view, 'close');
    assert.deepEqual(saved.shots[3]?.chart, chart('SEATS FILLED'));
  } finally {
    await fake.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
