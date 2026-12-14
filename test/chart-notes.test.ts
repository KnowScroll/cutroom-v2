import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { startFakeMiniMax, type Step } from './fixtures/fake-minimax.ts';
import { body, KIT } from './fixtures/stage.ts';
import type { Chart } from '../engine/plan_checks.mjs';

// cutroom-v2 #155: a director's correction of a chart (notes.charts) through the real engine path (--apply-notes), the model a stand-in.
// First the plan step makes plan.json with the chart a test wants (the recorded DeepSeek script and plan); then the notes are applied with
// --until notes: the chart, the shot's redraw and the checkpoints are all that is looked at, nothing is mixed or rendered.

const repo = join(import.meta.dirname, '..');
const read = async (u: string) => readFile(new URL(u, import.meta.url), 'utf8');
const SCRIPT = await read('./fixtures/chart-run/script.json');
const PLAN = JSON.parse(await read('./fixtures/chart-run/plan.json')) as {
  shots: { chart?: Chart }[];
};
const ASSETS = ['haemoglobin', 'red_cell', 'lungs_place', 'leg_muscle_place'];
const usage = { input_tokens: 1, output_tokens: 1 };
const reply = (text: string): Step => ({ kind: 'stream', chunks: [text], usage });
const json = (o: object) => reply(JSON.stringify(o));

const places = (a: number, b: number): Chart => {
  const c = structuredClone(PLAN.shots[8]?.chart as Chart); // cut 4: LUNGS 0.25, LEGS 0.75
  c.x = { ...c.x, places: [{ name: 'LUNGS', at: a }, { name: 'LEGS', at: b }] }; // prettier-ignore
  return c;
};
const WRONG = places(0.25, 0.75);
const RIGHT = places(0.75, 0.25);
const planWith = (chart: Chart | undefined) => ({
  ...PLAN,
  shots: PLAN.shots.map((s, i) => ({ ...s, chart: i === 8 ? chart : undefined })),
});
const QUOTE =
  'In the lungs, at the alveolar–capillary interface , the partial pressure of oxygen is typically high';
const judged = (...verdict: ('true' | 'false')[]) =>
  json({
    checks: verdict.map((v, i) => ({
      n: i + 1,
      verdict: v,
      quote: QUOTE,
      say: 'the lungs have the high pressure',
    })),
  });
const SHOT =
  "```js\nfunction draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt); h.chart(60, 330, 960, 560, lt - 0.1); h.asset('haemoglobin', 540, 1150, 0.7); }\n```";
const OLD_SHOT = 'function draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt); }';

interface Run {
  code: number | null;
  log: string;
  requests: string[];
}
async function engine(dir: string, replies: Step[], args: string[], until: string): Promise<Run> {
  const fake = await startFakeMiniMax(replies);
  try {
    const child = spawn(
      process.execPath,
      [
        join(repo, 'engine', 'asset_reel.mjs'),
        ...['Where does haemoglobin drop oxygen', '--template', 'breakdown-explainer'],
        ...['--seconds', '75', '--rounds', '0', '--out', join(dir, 'reel')],
        ...['--voice-model', 'local', '--music-source', 'synth', '--until', until],
        ...args,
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
    return { code, log, requests: fake.requests.map((r) => r.raw) };
  } finally {
    await fake.close();
  }
}

// a work folder whose plan step ran with `chart` in shot 9, shot code for every shot, and then the notes round with `notes`
async function scene(chart: Chart | undefined, check: (w: Scene) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'cutroom-chartnotes-'));
  try {
    const work = join(dir, 'reel-work');
    await mkdir(work);
    const seed: Record<string, string> = {
      'script.json': SCRIPT,
      'reference.txt': 'Haemoglobin carries oxygen.',
      'kit.js': KIT,
      'sheet-review.json': '{"rounds":0}',
      ...Object.fromEntries(
        ASSETS.map((id, i) => [`asset_${id}.js`, body(id, i ? '#c8321f' : '#3f46c8').code]),
      ),
    };
    for (const [name, text] of Object.entries(seed)) await writeFile(join(work, name), text);
    await writeFile(join(dir, 'empty.env'), '');
    const first = await engine(dir, [json(planWith(chart)), json({ checks: [] })], [], 'assets');
    assert.equal(first.code, 0, first.log);
    for (let i = 1; i <= 10; i++) await writeFile(join(work, `shot_${String(i)}.js`), OLD_SHOT);
    await check({
      dir,
      work,
      notes: async (notes: object, replies: Step[]) => {
        await writeFile(join(dir, 'notes-2.json'), JSON.stringify(notes));
        return engine(
          dir,
          replies,
          ['--apply-notes', join(dir, 'notes-2.json'), '--cut', '2'],
          'notes',
        );
      },
      saved: async () => {
        const p = JSON.parse(await readFile(join(work, 'plan.json'), 'utf8')) as {
          shots: { chart?: Chart }[];
        };
        return {
          chart: p.shots[8]?.chart,
          shot9: await readFile(join(work, 'shot_9.js'), 'utf8'),
          ok: await readFile(join(work, 'chart-ok.json'), 'utf8').then(
            (t) => (JSON.parse(t) as { chart: Chart }).chart,
            () => null,
          ),
        };
      },
    });
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
interface Scene {
  dir: string;
  work: string;
  notes: (notes: object, replies: Step[]) => Promise<Run>;
  saved: () => Promise<{ chart: Chart | undefined; shot9: string; ok: Chart | null }>;
}
const fixPlaces = { charts: { '9': { x: { places: [{ name: 'LUNGS', at: 0.75 }, { name: 'LEGS', at: 0.25 }] } } } }; // prettier-ignore

await test('a review note that corrects the places of a wrong chart updates the plan, redraws the shot and is remembered; the same notes again do nothing', async () => {
  await scene(WRONG, async (s) => {
    const was = await s.saved();
    assert.deepEqual(was.chart?.x?.places, WRONG.x?.places);
    assert.equal(was.ok, null);
    const run = await s.notes(fixPlaces, [judged('true', 'true', 'true'), reply(SHOT)]);
    assert.equal(run.code, 0, run.log);
    assert.match(
      run.log,
      /director corrected the chart of shot 9: On the chart, LEGS has less OXYGEN PRESSURE than LUNGS/,
    );
    assert.ok(run.requests.length >= 2, run.log);
    assert.match(run.requests[0] ?? '', /SENTENCES ABOUT THE CHART/); // the judge
    assert.match(run.requests[1] ?? '', /The chart's declaration was corrected by the director/); // the redraw
    const now = await s.saved();
    assert.deepEqual(now.chart?.x?.places, RIGHT.x?.places);
    assert.deepEqual(now.ok?.x?.places, RIGHT.x?.places);
    assert.match(now.shot9, /h\.chart\(60, 330, 960, 560, lt - 0\.1\)/);
    // the run stopped and continued with the same notes: the chart is already so, nothing is judged or redrawn
    const again = await s.notes(fixPlaces, [json({ checks: [] })]);
    assert.equal(again.code, 0, again.log);
    assert.equal(again.requests.length, 0, again.log);
    assert.match(again.log, /the chart is already so/);
    assert.equal((await s.saved()).shot9, now.shot9);
  });
});

await test('a note that would make a right chart wrong is refused and the old chart stays', async () => {
  await scene(RIGHT, async (s) => {
    const before = await s.saved();
    const swap = { charts: { '9': { x: { places: [{ name: 'LUNGS', at: 0.25 }, { name: 'LEGS', at: 0.75 }] } } } }; // prettier-ignore
    const run = await s.notes(swap, [judged('false', 'false', 'true'), reply(SHOT)]);
    assert.equal(run.code, 0, run.log);
    assert.match(
      run.log,
      /director chart note for shot 9 ignored: the facts contradict it .*the old chart stays/,
    );
    assert.equal(run.requests.length, 1, run.log); // the judge, no redraw
    assert.deepEqual(await s.saved(), before);
  });
});

await test('a note for a shot without a chart, or a malformed one, changes nothing and the run goes on', async () => {
  await scene(RIGHT, async (s) => {
    const before = await s.saved();
    const bad = {
      charts: {
        '2': { dot: 'haemoglobin' },
        '9': { x: { places: [{ name: 5, at: 'left' }] } },
        '3': 'nonsense',
      },
    };
    const run = await s.notes(bad, [judged('true'), reply(SHOT)]);
    assert.equal(run.code, 0, run.log);
    assert.match(run.log, /director chart note for shot 2 ignored: the shot has no chart/);
    assert.match(run.log, /director chart note for shot 9 ignored: not a chart/);
    assert.match(run.log, /director chart note for shot 3 ignored: the shot has no chart/);
    assert.equal(run.requests.length, 0, run.log);
    assert.deepEqual(await s.saved(), before);
    // charts that are no object at all
    const odd = await s.notes({ charts: 'nonsense' }, [judged('true')]);
    assert.equal(odd.code, 0, odd.log);
    assert.equal(odd.requests.length, 0, odd.log);
  });
});
