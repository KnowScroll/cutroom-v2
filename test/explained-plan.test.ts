import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { z } from 'zod';
import { startFakeMiniMax, type Step } from './fixtures/fake-minimax.ts';
import { body, KIT } from './fixtures/stage.ts';
import { stepErrors, stepsFor } from '../engine/writer.mjs';
import type { Chart } from '../engine/plan_checks.mjs';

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
  means: 'The more oxygen, the more seats fill.',
  marks: ['LITTLE OXYGEN: EMPTY', 'LOTS OF OXYGEN: FULL'],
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

// a plan with a chart is followed by one call of the chart judge (engine/chart_facts.mjs): this answer judges nothing
const NOTHING = { checks: [] };

const Saved = z.object({
  journey: z.array(z.string()),
  shots: z.array(
    z.object({
      view: z.string(),
      stop: z.number().optional(),
      chart: z.unknown().optional(),
    }),
  ),
});

// the engine's plan step on this script, the stand-in model answering with these plans; its requests, log and plan.json
async function planStep(
  brief: string,
  script: object,
  replies: object[],
  seconds: number,
  assets: string[],
  seeded: Record<string, string> = {},
) {
  const fake = await startFakeMiniMax(
    replies.map((p): Step => ({
      kind: 'stream',
      chunks: [JSON.stringify(p)],
      usage: { input_tokens: 1, output_tokens: 1 },
    })),
  );
  const dir = await mkdtemp(join(tmpdir(), 'cutroom-explained-'));
  try {
    const work = join(dir, 'reel-work');
    await mkdir(work);
    const files: Record<string, string> = {
      'script.json': JSON.stringify(script),
      'reference.txt': 'Haemoglobin carries oxygen.',
      'kit.js': KIT,
      'sheet-review.json': '{"rounds":0}',
      ...seeded,
      ...Object.fromEntries(
        assets.map((id, i) => [`asset_${id}.js`, body(id, i ? '#c8321f' : '#3f46c8').code]),
      ),
    };
    for (const [name, text] of Object.entries(files)) await writeFile(join(work, name), text);
    await writeFile(join(dir, 'empty.env'), '');
    const args = [brief, '--template', 'breakdown-explainer'];
    const child = spawn(
      process.execPath,
      [
        join(repo, 'engine', 'asset_reel.mjs'),
        ...args,
        ...['--seconds', String(seconds), '--rounds', '0', '--out', join(dir, 'reel')],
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
    const saved = Saved.parse(JSON.parse(await readFile(join(work, 'plan.json'), 'utf8')));
    const ok = await readFile(join(work, 'chart-ok.json'), 'utf8').then(
      (t) => JSON.parse(t) as { shot: number; chart: unknown },
      () => null,
    );
    return { requests: fake.requests.map((r) => r.raw), log, saved, ok };
  } finally {
    await fake.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

await test('the plan step asks once for a missing axis name, drops a small carried hero itself, then keeps journey, stops and chart', async () => {
  const { requests, log, saved } = await planStep(
    'Where does haemoglobin drop oxygen',
    SCRIPT,
    [plan(undefined, 0.28), plan('SEATS FILLED', 1), NOTHING],
    45,
    ['haemoglobin', 'runner'],
  );
  assert.equal(requests.length, 3, log);
  assert.match(requests[2] ?? '', /SENTENCES ABOUT THE CHART/);
  assert.match(requests[0] ?? '', /THIS TEMPLATE ADDS/);
  assert.doesNotMatch(requests[0] ?? '', /h\.graph/);
  const second = requests[1] ?? '';
  assert.match(second, /shot 4's chart has no \\"y\\" \\"name\\"/);
  assert.match(log, /plan repaired: shot 2 carried "haemoglobin" only 224 px wide .*dropped/);
  assert.doesNotMatch(second, /224 px/);
  assert.deepEqual(saved.journey, ['LUNGS', 'BLOOD', 'MUSCLE']);
  assert.deepEqual(
    saved.shots.map((s) => s.stop),
    [0, 1, 2, 3, 0],
  );
  assert.equal(saved.shots[4]?.view, 'close');
  assert.deepEqual(saved.shots[3]?.chart, chart('SEATS FILLED'));
});

// a plan that does what the template says passes at the first try, at every length a Reel is asked for. Each shot: beat, what is said,
// background, stop, view. 45 s has room for one step, so there is nothing to draw a way through (the plan step used to refuse it)
type Row = [beat: string, text: string, background: string, stop: number, view: string];
const KETTLE: Row[] = [
  ['question', 'How does your kettle know when to stop? Nobody tells it.', 'kitchen', 0, 'wide'],
  ['puzzle', 'It has no clock and no brain. Yet it stops at the boil.', 'kitchen', 0, 'middle'],
  ['show', 'Steam rushes down a small channel. It hits a metal disc.', 'handle', 0, 'middle'],
  ['why', 'In the heat one side grows more. So the disc bends.', 'handle', 0, 'close'],
  ['so', 'Snap. It knocks the switch open.', 'handle', 0, 'middle'],
  ['answer', "So your kettle doesn't know. It feels its own steam.", 'kitchen', 0, 'wide'],
];
const BLOOD: Row[] = [
  ['question', 'How does your blood know where to drop its oxygen?', 'track', 0, 'wide'],
  ['puzzle', 'It must hold on in one place and let go in another.', 'both', 0, 'wide'],
  ['show', 'In your lungs, oxygen is everywhere.', 'lungs', 1, 'middle'],
  ['why', 'When it lands, the whole shape changes.', 'lungs', 1, 'close'],
  ['so', 'So the next three slip in.', 'lungs', 1, 'middle'],
  ['show', 'But in a working muscle, oxygen is scarce.', 'fibres', 2, 'wide'],
  ['why', 'Then the shape changes again.', 'fibres', 2, 'close'],
  ['so', 'So they go too.', 'fibres', 2, 'middle'],
  ['picture', 'Right is more oxygen around. Up is more seats filled.', 'plain', 0, 'wide'],
  ['answer', 'So it drops oxygen wherever it runs low.', 'track', 0, 'wide'],
];
const FAN: Row[] = [
  ['question', 'How does a fan make a breeze?', 'room', 0, 'wide'],
  ['puzzle', 'The wire only carries a current. Nothing in it blows.', 'room', 0, 'wide'],
  ['show', 'At the switch, two strips of metal touch.', 'switch', 1, 'middle'],
  ['so', 'So the current can run on.', 'switch', 1, 'middle'],
  ['show', 'In the motor, it makes the coils pull.', 'motor', 2, 'wide'],
  ['why', 'The pull goes round, so the shaft turns.', 'motor', 2, 'close'],
  ['show', 'So the blade turns with it.', 'blade', 3, 'middle'],
  ['why', 'It is tilted, so it pushes the air.', 'blade', 3, 'close'],
  ['so', 'Push after push, that is a stream.', 'blade', 3, 'middle'],
  ['answer', 'So a fan makes a breeze by pushing air.', 'room', 0, 'wide'],
];
// no step says why (spinewhy.txt allows it): the views are the ones the request settles, with the first "so" as the close one. The settled
// block had no close view before, and a model that copied it was refused four times
const NOWHY: Row[] = [
  ['question', 'How does your fan make a breeze?', 'room', 0, 'wide'],
  ['puzzle', 'The wire only carries a current. Nothing in it blows.', 'room', 0, 'wide'],
  ['show', 'At the switch, two strips of metal touch.', 'switch', 1, 'middle'],
  ['so', 'So the current can run on.', 'switch', 1, 'close'],
  ['show', 'In the motor, it makes the coils pull.', 'motor', 2, 'middle'],
  ['so', 'So the shaft turns the blade.', 'motor', 2, 'middle'],
  ['answer', 'So your fan makes a breeze by pushing air.', 'room', 0, 'wide'],
];
// seconds, shots, journey, the hero, the brief's subject
const LENGTHS: [number, Row[], string[], string, string][] = [
  [30, KETTLE, [], 'disc', 'kettle'],
  [45, KETTLE, [], 'disc', 'kettle'],
  [75, BLOOD, ['LUNGS', 'MUSCLE'], 'haemoglobin', 'haemoglobin'],
  [90, FAN, ['SWITCH', 'MOTOR', 'BLADE'], 'blade', 'fan'],
  [60, NOWHY, ['SWITCH', 'MOTOR'], 'blade', 'fan'],
];
for (const [seconds, rows, journey, hero, subject] of LENGTHS)
  await test(`a plan that follows the template passes at ${String(seconds)} s`, async () => {
    const picture = { ...chart('SEATS FILLED'), x: { name: 'OXYGEN AROUND', low: 'LOW', high: 'HIGH' } }; // prettier-ignore
    const story = {
      ...SCRIPT,
      question: rows[0]?.[1],
      answer: rows.at(-1)?.[1],
      payoff: rows.at(-1)?.[1],
      music: { ...SCRIPT.music, payoff_shot: rows.length },
      shots: rows.map(([beat, text]) => ({ ...shot(beat, text), cue: { word: 'it', show: 'x' } })),
    };
    const beats = rows.map(([beat], i) => ({ beat, link: i ? 'so: next' : 'hook', device: beat === 'picture' ? 'graph' : 'process' })); // prettier-ignore
    assert.deepEqual(stepErrors({ why: 'one reason', shots: beats }, stepsFor(seconds, 3)), []);
    const base = plan('SEATS FILLED', 1);
    const both = [hero, subject === hero ? 'runner' : subject];
    const good = {
      ...base,
      style: {
        ...base.style,
        backgrounds: [...new Set(rows.map((r) => r[2]))].map((name) => ({
          name,
          description: name,
        })),
      },
      // the hero is the disc inside the kettle: it stands for the brief's subject and comes first
      subject: { name: subject, asset: hero },
      journey,
      assets: both.map((id) => ({
        ...base.assets[0],
        id,
        description: `the ${id} of the ${subject}`,
      })),
      shots: rows.map(([beat, , background, stop, view]) => ({
        ...base.shots[0],
        background,
        view,
        carry: [],
        uses: beat === 'question' || beat === 'answer' ? [both[1]] : [hero],
        // with no journey there is nothing to count, so a plan may leave the stops out
        stop: journey.length ? stop : undefined,
        ...(beat === 'picture' ? { chart: picture } : {}),
      })),
    };
    const { requests, log, saved } = await planStep(
      `How does it work: ${subject}`,
      story,
      [good, NOTHING],
      seconds,
      both,
    );
    // a chart is judged once; a Reel with none sends the plan request alone
    assert.equal(requests.length, rows === BLOOD ? 2 : 1, log);
    assert.deepEqual(saved.journey, journey);
    assert.ok(saved.shots.some((s) => s.view === 'close'));
    if (rows === NOWHY)
      rows.forEach(([, , , , view], i) => {
        assert.match(
          requests[0] ?? '',
          new RegExp(`shot ${String(i + 1)}: [^;]{0,20}\\\\"view\\\\": \\\\"${view}\\\\"`),
        );
      });
  });

// the paid run that died here (20261213-180619): its recorded script through the real plan step, with the storyboards its log describes
const RUN = new URL('./fixtures/textbook-run/script.json', import.meta.url);
const runPlan = (change: (p: ReturnType<typeof board>) => void) => {
  const p = board();
  change(p);
  return p;
};
function board() {
  const base = plan('OXYGEN BOUND', 1);
  const at = [0, 0, 1, 1, 1, 2, 2, 2, 2, 0];
  const views = ['wide', 'middle', 'middle', 'close', 'middle', 'wide', 'close', 'middle', 'wide', 'middle']; // prettier-ignore
  return {
    ...base,
    style: {
      ...base.style,
      backgrounds: ['lung_capillary', 'active_tissue'].map((name) => ({ name, description: name })),
    },
    journey: ['LUNGS', 'TISSUE'],
    shots: at.map((stop, i) => ({
      ...base.shots[0],
      background: stop === 2 ? 'active_tissue' : 'lung_capillary',
      stop,
      view: views[i] ?? 'wide',
      carry: [] as object[],
      ...(i === 8 ? { chart: chart('OXYGEN BOUND') } : {}),
    })),
  };
}
const CARRIED = [{ thing: 'haemoglobin', x: 540, y: 980, scale: 1 }];
const replay = async (...replies: object[]) =>
  planStep(
    'How haemoglobin catches oxygen and lets it go.',
    JSON.parse(await readFile(RUN, 'utf8')) as object,
    replies,
    75,
    ['haemoglobin', 'runner'],
  );

await test('replay: the storyboards that ended the paid run are repaired and go on after one request', async () => {
  const tries: [string, ReturnType<typeof board>][] = [
    [
      'try 1',
      runPlan((p) => {
        Object.assign(p.shots[8] ?? {}, { stop: 0, background: 'lung_capillary' });
        Object.assign(p.shots[7] ?? {}, { background: 'lung_capillary' });
        for (const i of [0, 2]) Object.assign(p.shots[i] ?? {}, { carry: CARRIED });
      }),
    ],
    [
      'try 2',
      runPlan((p) => {
        Object.assign(p.shots[8] ?? {}, { stop: 0 });
        Object.assign(p.shots[9] ?? {}, { background: 'active_tissue' });
      }),
    ],
    [
      'tries 3 and 4',
      runPlan((p) => Object.assign(p.shots[8] ?? {}, { background: 'lung_capillary' })),
    ],
  ];
  for (const [name, p] of tries) {
    const { requests, log, saved } = await replay(p, NOTHING);
    assert.equal(requests.length, 2, `${name}\n${log}`); // the plan, then the chart judge
    assert.match(log, /plan repaired: /, name);
    assert.deepEqual(saved.journey, ['LUNGS', 'TISSUE'], name);
    assert.doesNotMatch(log, /plan rejected|FAILED/, name);
  }
});

await test('replay: a way that code cannot repair is asked for once, then the Reel goes on without its strip', async () => {
  const one = runPlan((p) => {
    p.style.backgrounds.pop();
    for (const s of p.shots) s.background = 'lung_capillary';
  });
  const { requests, log, saved } = await replay(one, one, NOTHING);
  assert.equal(requests.length, 3, log); // two plans, then the chart judge
  assert.match(requests[1] ?? '', /change \\"background\\" in shots 6, 7, 8, 9 to one that shows/);
  assert.match(log, /plan settled: the way does not hold .*so this Reel has no strip/);
  assert.deepEqual(saved.journey, []);
});

// the free check of the new example: a model that fills in what it sees and ignores the pages after it. First the storyboard of run
// 20261213-183155 (no "stop", no "view", half a palette), twice, as it answered; then one that copied the settled fields
const EMPTY = async (f: string): Promise<unknown> =>
  JSON.parse(await readFile(new URL(`./fixtures/empty-fields-run/${f}.json`, import.meta.url), 'utf8')); // prettier-ignore
const REQUEST = 'How haemoglobin catches oxygen and lets it go';

await test('replay: a storyboard without its stops and views is asked for them once, and keeps its strip even when they never come', async () => {
  const p = (await EMPTY('plan')) as object;
  const { requests, log, saved } = await planStep(
    REQUEST,
    (await EMPTY('script')) as object,
    [p, p],
    75,
    ['haemoglobin_molecule', 'red_blood_cell', 'oxygen_molecule', 'carbon_dioxide_molecule'],
  );
  assert.equal(requests.length, 2, log);
  assert.match(requests[0] ?? '', /ALREADY SETTLED BY THE SCRIPT.*\\"view\\": \\"close\\"/);
  assert.match(requests[1] ?? '', /no shot has a \\"stop\\".*shot 6: \\"stop\\": 2/);
  assert.deepEqual(saved.journey, ['LUNGS', 'MUSCLE']);
  assert.deepEqual(
    saved.shots.map((s) => s.stop),
    [0, 0, 1, 1, 1, 2, 2, 2, 0],
  );
});

await test('replay: the same storyboard with the fields copied from the request passes at once', async () => {
  const p = (await EMPTY('plan')) as { style: { palette: object }; shots: object[] };
  Object.assign(p.style.palette, { hero: '#8c2f93', hero2: '#b667c4' });
  const view = ['wide', 'wide', 'middle', 'close', 'middle', 'middle', 'close', 'middle', 'wide'];
  p.shots.forEach((s, i) => Object.assign(s, { stop: [0, 0, 1, 1, 1, 2, 2, 2, 0][i], view: view[i], chart: null })); // prettier-ignore
  const { requests, log, saved } = await planStep(
    REQUEST,
    (await EMPTY('script')) as object,
    [p],
    75,
    ['haemoglobin_molecule', 'red_blood_cell', 'oxygen_molecule', 'carbon_dioxide_molecule'],
  );
  assert.equal(requests.length, 1, log);
  assert.equal(saved.journey.length, 2);
});

// #155: the recorded run 20261214-054551 (DeepSeek): its script and plan through the real plan step, the chart declared the way cuts 1, 2 and 4 had
// it (the places at the wrong end of the axis) and the way cut 3 had it (right). The judge is the stand-in model: it answers with a verdict and a
// quote, as chartjudge.txt asks, and the engine decides what the verdict does
const CHART_RUN = JSON.parse(
  await readFile(new URL('./fixtures/chart-run/script.json', import.meta.url), 'utf8'),
) as {
  facts: { text: string }[];
  shots: { lines: { text: string }[] }[];
};
const CHART_PLAN = JSON.parse(await readFile(new URL('./fixtures/chart-run/plan.json', import.meta.url), 'utf8')) as { shots: { chart?: Chart }[] }; // prettier-ignore
const CHART_ASSETS = ['haemoglobin', 'red_cell', 'lungs_place', 'leg_muscle_place'];
const withChart = (chart: Chart | undefined) => ({
  ...CHART_PLAN,
  shots: CHART_PLAN.shots.map((s, i) => ({ ...s, chart: i === 8 ? chart : undefined })),
});
const places = (a: number, b: number): Chart => {
  const c = structuredClone(CHART_PLAN.shots[8]?.chart as Chart); // cut 4: LUNGS 0.25, LEGS 0.75
  c.x = { ...c.x, places: [{ name: 'LUNGS', at: a }, { name: 'LEGS', at: b }] }; // prettier-ignore
  return c;
};
const WRONG = places(0.25, 0.75);
const RIGHT = places(0.75, 0.25);
const QUOTE =
  'In the lungs, at the alveolar–capillary interface , the partial pressure of oxygen is typically high';
const verdicts = (...v: ('true' | 'false')[]) => ({
  checks: v.map((verdict, i) => ({
    n: i + 1,
    verdict,
    quote: QUOTE,
    say: 'the lungs have the high pressure',
  })),
});
const chartRun = (replies: object[], seeded: Record<string, string> = {}) =>
  planStep(
    'How haemoglobin catches oxygen and lets it go',
    CHART_RUN,
    replies,
    75,
    CHART_ASSETS,
    seeded,
  );
const chartOf = (s: { shots: { chart?: unknown }[] }) => s.shots[8]?.chart as Chart | undefined;

await test('chart: a chart with its places the wrong way round is sent back once with the right order, and the right one is kept and remembered', async () => {
  const { requests, log, saved, ok } = await chartRun([
    withChart(WRONG),
    verdicts('false', 'false', 'true'),
    withChart(RIGHT),
    verdicts('true', 'true', 'true'),
  ]);
  assert.equal(requests.length, 4, log); // plan, judge, plan again, judge
  assert.match(
    requests[1] ?? '',
    /SENTENCES ABOUT THE CHART\\n1\. On the chart, LEGS is nearer HIGH than LUNGS is/,
  );
  assert.match(requests[1] ?? '', /partial pressure of oxygen is typically high/); // the facts
  assert.match(
    requests[2] ?? '',
    /places are the wrong way round: \\"LUNGS\\" at 0\.75 and \\"LEGS\\" at 0\.25/,
  );
  assert.deepEqual(chartOf(saved)?.x?.places, RIGHT.x?.places);
  assert.equal(ok?.shot, 8);
  assert.deepEqual((ok.chart as Chart).x?.places, RIGHT.x?.places);
});

await test('chart: the right chart (cut 3) passes with one judge call', async () => {
  const right = await chartRun([withChart(RIGHT), verdicts('true', 'true', 'true')]);
  assert.equal(right.requests.length, 2, right.log);
  assert.deepEqual(chartOf(right.saved)?.x?.places, RIGHT.x?.places);
  assert.doesNotMatch(right.log, /settled/);
  assert.deepEqual((right.ok?.chart as Chart).x?.places, RIGHT.x?.places);
});

await test('chart: a wrong chart that stays wrong is swapped, and the swapped chart is judged: kept only on a real true', async () => {
  // the same wrong declaration twice (the second is not judged again), then the swap is judged true: kept and saved
  const stays = await chartRun([
    withChart(WRONG),
    verdicts('false', 'false', 'true'),
    withChart(WRONG),
    verdicts('true', 'true', 'true'),
  ]);
  assert.equal(stays.requests.length, 4, stays.log); // plan, judge, plan, judge of the swapped chart
  assert.match(stays.requests[3] ?? '', /1\. On the chart, LUNGS is nearer HIGH than LEGS is/);
  assert.match(
    stays.log,
    /shot 9's chart had its places the wrong way round, swapped and judged right: LUNGS 0\.75, LEGS 0\.25/,
  );
  assert.deepEqual(chartOf(stays.saved)?.x?.places, RIGHT.x?.places);
  assert.deepEqual((stays.ok?.chart as Chart).x?.places, RIGHT.x?.places);
  // the swapped chart is called false: the chart is taken out, nothing is saved
  const no = await chartRun([withChart(WRONG), verdicts('false', 'false', 'true'), withChart(WRONG), verdicts('false', 'true', 'true')]); // prettier-ignore
  assert.equal(no.requests.length, 6, no.log); // + the simple chart, judged false, turned over, judged false: no graph
  assert.equal(chartOf(no.saved), undefined, no.log);
  assert.equal(no.ok, null);
  // the judge says nothing real about the swapped chart: unknown is not true, so the chart goes
  const unknown = {
    checks: [{ n: 1, verdict: 'true', quote: 'a line that is nowhere in the script', say: 'x' }],
  };
  const nothing = await chartRun([
    withChart(WRONG),
    verdicts('false', 'false', 'true'),
    withChart(WRONG),
    unknown,
  ]);
  assert.equal(chartOf(nothing.saved), undefined, nothing.log);
  assert.equal(nothing.ok, null);
  // a declaration called false is never returned to: the model sends the right order back, it is called false too, and the swap of it
  // would be the first declaration again, so the chart goes without another call
  const back = await chartRun([withChart(WRONG), verdicts('false', 'false', 'true'), withChart(RIGHT), verdicts('false', 'false', 'true')]); // prettier-ignore
  assert.equal(back.requests.length, 6, back.log); // + the simple chart and its turned-over line, both called false
  assert.equal(chartOf(back.saved), undefined, back.log);
  assert.equal(back.ok, null);
});

// the simple chart: the same axes and line, still, no dot, two marks and one sentence made by code
const assertSimple = (c: Chart | undefined, words?: { marks: string[]; says: string }) => {
  const s = c as unknown as {
    simple?: { marks: { label: string }[]; says: string };
    dot?: string;
    x?: { places?: unknown[] };
  };
  assert.ok(s.simple, 'a simple chart');
  assert.equal(s.dot, undefined);
  assert.equal(s.x?.places, undefined);
  assert.deepEqual(
    s.simple.marks.map((m) => m.label),
    words?.marks ?? ['LITTLE OXYGEN PRESSURE: EMPTY', 'LOTS OF OXYGEN PRESSURE: FULL'],
  );
  assert.equal(s.simple.says, words?.says ?? ''); // never a "goes from ... to ..." sentence
  assert.equal((s.simple as { candidate?: unknown }).candidate, undefined);
};

await test('chart #176: a dot that ends the wrong way (run 20261214-173809, shot 9) makes the chart its simple form, and the line is judged by itself', async () => {
  const r = await chartRun([
    withChart(RIGHT),
    verdicts('true', 'true', 'true', 'false'),
    withChart(RIGHT),
    verdicts('true'),
  ]);
  assert.equal(r.requests.length, 4, r.log); // plan, judge, plan sent back, the simple chart's line
  assert.match(r.requests[1] ?? '', /THIS SHOT'S OWN LINES/);
  assert.match(
    r.requests[1] ?? '',
    /the dot \(haemoglobin\) starts at LUNGS, where SATURATION is FULL, and ends at LEGS, where SATURATION is EMPTY/,
  );
  assert.match(
    r.requests[3] ?? '',
    /SENTENCES ABOUT THE CHART\\n1\. On the chart, the line goes from EMPTY toward FULL as it goes from LOW toward HIGH/,
  );
  assertSimple(chartOf(r.saved));
  assert.match(
    r.log,
    /plan settled: shot 9's chart was refused .*so a simple chart is shown instead: the line was judged right/,
  );
  // the line is false: it is turned over and asked again once; right the second time
  const turned = await chartRun([
    withChart(RIGHT),
    verdicts('true', 'true', 'true', 'false'),
    withChart(RIGHT),
    verdicts('false'),
    verdicts('true'),
  ]);
  const c = chartOf(turned.saved) as unknown as {
    simple: { says: string; marks: { label: string }[] };
    lines: { shape: string }[];
  };
  assert.deepEqual(
    c.simple.marks.map((m) => m.label),
    ['LITTLE OXYGEN PRESSURE: FULL', 'LOTS OF OXYGEN PRESSURE: EMPTY'], // turned over: the model's words were about the other way
    turned.log,
  );
  assert.equal(c.simple.says, '');
  assert.match(
    turned.log,
    /its line was judged false and turned the other way, which was judged right/,
  );
  // false both ways: no graph, because a wrong simple graph would still teach something false
  const none = await chartRun([
    withChart(RIGHT),
    verdicts('true', 'true', 'true', 'false'),
    withChart(RIGHT),
    verdicts('false'),
    verdicts('false'),
  ]);
  assert.equal(chartOf(none.saved), undefined, none.log);
  assert.match(none.log, /could not be confirmed either way, so the thing itself is shown/);
});

await test("chart #176: the simple chart shows the model's sentence and marks only when the judge calls each right; a false one never costs the chart", async () => {
  const MARKS = ['LITTLE OXYGEN: NEARLY EMPTY', 'LOTS OF OXYGEN: NEARLY FULL'];
  const run = (...v: ('true' | 'false')[]) =>
    chartRun([
      withChart(RIGHT),
      verdicts('true', 'true', 'true', 'false'),
      withChart(RIGHT),
      verdicts(...v),
    ]);
  const all = await run('true', 'true', 'true', 'true');
  assertSimple(chartOf(all.saved), {
    marks: MARKS,
    says: 'The more oxygen around, the fuller the haemoglobin gets.',
  });
  const asked = all.requests[3] ?? '';
  assert.match(asked, /the line goes up toward FULL/); // the judge is told which way the line goes
  assert.match(asked, /The sentence \\"The more oxygen around/);
  assert.match(asked, /the label \\"LITTLE OXYGEN: NEARLY EMPTY\\" is put at the low end/);
  assert.match(
    all.log,
    /sentence was judged right and is used.*marks were judged right and are used/,
  );
  // a false sentence: the marks stay, the sentence goes, the chart is still shown
  assertSimple(chartOf((await run('true', 'false', 'true', 'true')).saved), {
    marks: MARKS,
    says: '',
  });
  // a false mark: both marks are the plain ones, the sentence stays
  assertSimple(chartOf((await run('true', 'true', 'true', 'false')).saved), {
    marks: ['LITTLE OXYGEN PRESSURE: EMPTY', 'LOTS OF OXYGEN PRESSURE: FULL'],
    says: 'The more oxygen around, the fuller the haemoglobin gets.',
  });
  // nothing said about them: the plain form
  assertSimple(chartOf((await run('true')).saved));
});

await test('chart #176: an answer nobody can read is asked for once more; unreadable twice, the chart goes like a false one', async () => {
  // run 20261214-173809: chart-judge#1 answered with broken JSON and the chart was kept unjudged
  const unreadable = { note: 'no checks here' };
  const again = await chartRun([withChart(RIGHT), unreadable, verdicts('true', 'true', 'true')]);
  assert.equal(again.requests.length, 3, again.log); // plan, judge, the same judge asked once more
  assert.match(again.log, /the answer could not be read.*asking once more/);
  assert.deepEqual(chartOf(again.saved)?.x?.places, RIGHT.x?.places);
  assert.deepEqual((again.ok?.chart as Chart).x?.places, RIGHT.x?.places);
  // unreadable twice: the plan is sent back once, then the chart becomes its simple form, whose line alone is judged (right here)
  const never = await chartRun([
    withChart(RIGHT),
    unreadable,
    unreadable,
    withChart(RIGHT),
    verdicts('true'),
  ]);
  assert.equal(never.requests.length, 5, never.log); // plan, judge, judge again, plan sent back once, the simple chart's line
  assert.match(never.requests[3] ?? '', /could not be checked against the script and the facts/);
  assert.match(
    never.log,
    /plan settled: shot 9's chart was refused .* so a simple chart is shown instead: the line was judged right/,
  );
  assertSimple(chartOf(never.saved));
  // and when the line cannot be confirmed either way (nothing real quoted) there is no graph at all
  const nothing = await chartRun([
    withChart(RIGHT),
    unreadable,
    unreadable,
    withChart(RIGHT),
    { checks: [] },
  ]);
  assert.equal(chartOf(nothing.saved), undefined, nothing.log);
  assert.match(
    nothing.log,
    /facts say nothing about which way its line goes, so the thing itself is shown/,
  );
});

await test('chart: a reviewer who found a chart wrong is heard by the next plan, whatever else it keeps', async () => {
  const seeded = {
    'chart-wrong.json': JSON.stringify({
      '9': 'On the chart, LEGS is nearer HIGH than LUNGS is, and it is not',
    }),
  };
  const r = await chartRun([withChart(RIGHT), verdicts('true', 'true', 'true')], seeded);
  assert.match(
    r.requests[0] ?? '',
    /A REVIEWER FOUND A CHART WRONG: shot 9: On the chart, LEGS is nearer HIGH than LUNGS is, and it is not Declare that chart again/,
  );
});

await test('chart: a contradiction that swapping cannot mend, three places, or a verdict with no real quote', async () => {
  const three: Chart = { ...WRONG, x: { ...WRONG.x, places: [{ name: 'LUNGS', at: 0.2 }, { name: 'LEGS', at: 0.5 }, { name: 'HILL', at: 0.8 }] } }; // prettier-ignore
  const dropped = await chartRun([
    withChart(three),
    verdicts('false', 'false', 'true', 'true'),
    withChart(three),
  ]);
  assert.match(
    dropped.log,
    /plan settled: shot 9's chart was refused \(On the chart, LEGS is nearer HIGH than LUNGS.*so the thing itself is shown/,
  );
  assert.equal(chartOf(dropped.saved), undefined);
  assert.equal(dropped.ok, null);
  // the curve is the wrong way (the places are right): nothing to swap
  const curve = await chartRun([
    withChart(RIGHT),
    verdicts('true', 'true', 'false'),
    withChart(RIGHT),
  ]);
  assert.equal(chartOf(curve.saved), undefined, curve.log);
  // a judge that quotes a line nobody wrote moves nothing
  const bad = {
    checks: [{ n: 1, verdict: 'false', quote: 'a line that is nowhere in the script', say: 'x' }],
  };
  const kept = await chartRun([withChart(WRONG), bad]);
  assert.deepEqual(chartOf(kept.saved)?.x?.places, WRONG.x?.places);
  assert.equal(kept.ok, null);
});

await test('chart: a chart with no places, and one place, are judged by their curve alone', async () => {
  const none = { ...WRONG, x: { ...WRONG.x, places: [] } };
  const a = await chartRun([withChart(none), verdicts('true')]);
  assert.match(
    a.requests[1] ?? '',
    /SENTENCES ABOUT THE CHART\\n1\. On the chart, the line goes from EMPTY toward FULL as it goes from LOW toward HIGH \(SATURATION against OXYGEN PRESSURE\)\.\\n\\nReturn/,
  );
  assert.deepEqual(chartOf(a.saved)?.x?.places, []);
  const one = { ...WRONG, x: { ...WRONG.x, places: [{ name: 'LUNGS', at: 0.75 }] } };
  const b = await chartRun([withChart(one), verdicts('false'), withChart(one)]);
  assert.equal(chartOf(b.saved), undefined, b.log);
});

await test('chart: a template round plans from nothing and keeps the chart that was judged right, while the lines and facts are the same', async () => {
  const { chartKey } = await import('../engine/chart_facts.mjs');
  const key = chartKey(
    CHART_RUN.shots[8]?.lines.map((l) => l.text) ?? [],
    CHART_RUN.facts.map((f) => f.text),
  );
  const seeded = { 'chart-ok.json': JSON.stringify({ shot: 8, key, chart: RIGHT }) };
  const kept = await chartRun([withChart(WRONG)], seeded);
  assert.equal(kept.requests.length, 1, kept.log); // no judge: it was judged
  assert.match(
    kept.requests[0] ?? '',
    /ALREADY JUDGED RIGHT against the facts: shot 9's \\"chart\\" is exactly/,
  );
  assert.deepEqual(chartOf(kept.saved)?.x?.places, RIGHT.x?.places);
  // another script: the saved chart no longer belongs to it
  const stale = await chartRun([withChart(WRONG), verdicts('false', 'false', 'true'), withChart(RIGHT), verdicts('true', 'true', 'true')], { 'chart-ok.json': JSON.stringify({ shot: 8, key: 'other', chart: RIGHT }) }); // prettier-ignore
  assert.equal(stale.requests.length, 4, stale.log);
});
