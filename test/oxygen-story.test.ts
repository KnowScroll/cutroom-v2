// cutroom-v2 #188: the parts of a blood story the engine does itself, so a shot cannot get them wrong: the shape change shows, a moving
// line on a chart moves the right way, the oxygen is not drawn twice, and a molecule never stands beside its own cell at the same size
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { chartSentences } from '../engine/chart_facts.mjs';
import { repairCharts } from '../engine/plan_repair.mjs';
import { applyReady, library } from '../engine/ready.mjs';
import { openStage } from './fixtures/stage.ts';

const stage = await openStage();
after(() => stage.close());

const chart = () => ({
  x: {
    name: 'OXYGEN TENSION',
    low: 'LOW',
    high: 'HIGH',
    places: [
      { name: 'TISSUE', at: 0.25 },
      { name: 'LUNGS', at: 0.75 },
    ],
  },
  y: { name: 'OXYGEN HELD', low: 'LESS', high: 'MORE' },
  lines: [{ name: '', shape: 's-curve', mid: 0.5 }],
  dot: 'haemoglobin',
});
const shifted = (line: string) => {
  const plan = {
    shots: [{ chart: chart() as ReturnType<typeof chart> & { shift?: { way: string } } }, {}],
  };
  repairCharts(plan, [[{ text: line }], []]);
  return plan.shots[0]?.chart;
};

void test('a line the script moves is drawn before and after by the engine', () => {
  assert.equal(
    shifted('More carbon dioxide shifts the line right, so it gives up oxygen.')?.shift?.way,
    'right',
  );
  assert.equal(shifted('The curve moves to the left.')?.shift?.way, 'left');
  assert.equal(shifted('The line climbs as the oxygen rises.')?.shift, undefined);
  assert.equal(shifted('Blood moves right past the line of cells.')?.shift, undefined);
  const said = chartSentences(shifted('More carbon dioxide shifts the line right.')).join(' ');
  assert.match(said, /at TISSUE OXYGEN HELD goes down, toward LESS/);
  assert.doesNotMatch(said, /ends at LUNGS/);
});

const KIT =
  "function makeKit(h) { return { palette: { hero: '#3f46c8', hero2: '#5b7cf0', follow: '#ffc61a', ink: '#1d1a4a', paper: '#fffaf0', strong: '#c8321f' }, bg: (ctx) => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1080, 1920); } }; }";
const draw = (code: string, t: number, withChart: boolean) => {
  const lib = library() as unknown as {
    THINGS: Record<string, { w: number; h: number }>;
    assetCode: (id: string, a: string) => string;
  };
  const hb = lib.THINGS.haemoglobin;
  const line = {
    text: 'it shifts the line right',
    start: 0.2,
    end: 4,
    words: [
      { w: 'it', start: 0.2 },
      { w: 'shifts', start: 1 },
      { w: 'the', start: 2 },
      { w: 'line', start: 3 },
      { w: 'right', start: 3.5 },
    ],
  };
  const tl = {
    W: 1080,
    H: 1920,
    fps: 30,
    total: 9,
    ink: true,
    captions: 'none',
    ready: { places: {}, things: {}, look: 'ink' },
    kit: KIT,
    assets: [
      {
        id: 'haemoglobin',
        w: hb?.w,
        h: hb?.h,
        code: lib.assetCode('haemoglobin', 'haemoglobin'),
        poses: null,
      },
    ],
    shots: [
      {
        start: 0,
        dur: 9,
        background: 'x',
        lines: [line],
        code,
        ...(withChart ? { chart: { ...chart(), shift: { way: 'right', word: 'right' } } } : {}),
      },
    ],
  };
  return stage.page
    .evaluate(`(() => { window.setup(${JSON.stringify(tl)}); render(${String(t)}, {}); const d = ctx.getImageData(0, 0, 1080, 1920).data; let x0 = 1080, x1 = 0, y0 = 1920, y1 = 0, gold = 0, dot = null;
    for (let y = 900; y < 1920; y += 2) for (let x = 0; x < 1080; x += 2) { const i = (y * 1080 + x) * 4; if (d[i + 2] > 180 && d[i] < 110) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } if (d[i] > 240 && d[i + 1] > 180 && d[i + 2] < 60) gold++; }
    return { w: x1 - x0, h: y1 - y0, gold }; })()`) as Promise<{
    w: number;
    h: number;
    gold: number;
  }>;
};
const shot = (p: string) =>
  `function draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt, 'x'); h.asset('haemoglobin', 540, 1400, 1, ${p}); }`;

void test('haemoglobin opens as oxygen binds and tightens as it leaves, whatever else the shot passes (#191)', async () => {
  const at = async (p: string) => (await draw(shot(p), 1, false)).w;
  const widths: number[] = [];
  for (const n of [0, 1, 2, 3, 4]) widths.push(await at(`{ seats: ${String(n)} }`));
  const all = widths.join(', ');
  assert.ok(
    widths.every((w, i) => i === 0 || w >= (widths[i - 1] ?? 0)),
    `never narrower with more oxygen: ${all}`,
  );
  const [empty = 0, one = 0, , three = 0, full = 0] = widths;
  assert.ok(empty < full * 0.82, `the two shapes differ by a fifth: ${all}`);
  assert.ok(empty < one * 0.93 && three < full * 0.93, `one oxygen is enough to see it: ${all}`);
  // run 20261215-155748 shots 7 and 8: the oxygen left (4 to 3) while the shot opened the shape (loose 0.1 to 1)
  const before = await at('{ seats: 4, loose: 0.1 }'),
    after = await at('{ seats: 3, loose: 1 }');
  assert.ok(after < before * 0.93, `it tightens: ${String(before)} to ${String(after)}`);
});

void test('beside a chart whose line moves right the seats empty, whatever the shot passes', async () => {
  const code = `function draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt, 'x'); const c = h.chart(60, 200, 960, 560, lt - 0.1, { at: 0.75 }); h.asset('haemoglobin', 540, 1400, 1, { seats: 2 + 2 * c.moved, loose: 1 }); }`;
  const before = await draw(code, 3.2, true),
    later = await draw(code, 8, true);
  assert.ok(
    before.gold > 0 && later.gold < before.gold * 0.7,
    `${String(before.gold)} then ${String(later.gold)}`,
  );
});

void test('a molecule is never drawn beside its own cell or vessel, and the muscle the lines name is there', () => {
  const plan = {
    assets: [
      { id: 'haemoglobin', kind: 'prop', description: 'x', w: 700, h: 700 },
      { id: 'red_blood_cell', kind: 'prop', description: 'x', w: 700, h: 500 },
      { id: 'blood_vessel', kind: 'scenery', description: 'x', w: 800, h: 400 },
    ],
    shots: [
      {
        uses: ['haemoglobin', 'red_blood_cell'],
        idea: 'a',
        lines: [{ text: 'Your muscles need it.' }],
      },
      {
        uses: ['haemoglobin', 'blood_vessel'],
        idea: 'b',
        lines: [{ text: 'Oxygen enters your muscle cells.' }],
      },
    ],
    style: {
      backgrounds: [
        { name: 'circulation_counter', description: 'a laboratory counter beside a vessel' },
        { name: 'lung_capillaries', description: 'x' },
        { name: 'kitchen_counter', description: 'x' },
      ],
    },
  };
  const ready = applyReady(plan as never) as unknown as { places: Record<string, string> };
  assert.deepEqual(
    plan.shots.map((s) => s.uses),
    [['haemoglobin'], ['haemoglobin', 'muscle_cell']],
  );
  assert.deepEqual(
    plan.assets.map((a) => a.id),
    ['haemoglobin', 'muscle_cell'],
  );
  assert.deepEqual(ready.places, { circulation_counter: 'vessel', lung_capillaries: 'lungs' });
});

void test('a shot that draws its own oxygen on a filled seat is refused; an empty seat and a tag are fine', async () => {
  const run = async (extra: string) => {
    await draw(shot('{ seats: 0 }'), 1, false);
    const code = `function draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt, 'x'); const a = h.asset('haemoglobin', 540, 1000, 1, { seats: 3, loose: 1 }); ${extra} }`;
    const line = {
      text: 'the oxygen sits here',
      speaker: 'narrator',
      start: 0.2,
      end: 3,
      words: [],
    };
    const hb = library() as unknown as {
      THINGS: Record<string, { w: number; h: number }>;
      assetCode: (id: string, a: string) => string;
    };
    const tl = {
      W: 1080,
      H: 1920,
      fps: 30,
      ink: true,
      ready: { places: {}, things: {}, look: 'ink' },
      kit: KIT,
      assets: [
        {
          id: 'haemoglobin',
          w: hb.THINGS.haemoglobin?.w,
          h: hb.THINGS.haemoglobin?.h,
          code: hb.assetCode('haemoglobin', 'haemoglobin'),
          poses: null,
        },
      ],
    };
    return JSON.stringify(
      await stage.page.evaluate(
        (c, s, t) => window.validateShot(c, s, t, {}),
        code,
        { start: 0, dur: 4, background: 'x', lines: [line], uses: ['haemoglobin'] },
        tl,
      ),
    );
  };
  assert.match(await run('h.ball(a.seat1[0], a.seat1[1], 20, "#ffc61a");'), /oxygen is seen twice/);
  assert.doesNotMatch(
    await run(
      'h.ball(a.seat4[0], a.seat4[1], 20, "#ffc61a"); h.tag("OXYGEN", 540, 600, a.seat1, lt);',
    ),
    /seen twice/,
  );
});

void test('the shot that meets the hero may open the cell it lives in', () => {
  const plan = {
    assets: [
      { id: 'haemoglobin', kind: 'prop', description: 'x', w: 700, h: 700 },
      { id: 'red_blood_cell', kind: 'prop', description: 'x', w: 700, h: 500 },
    ],
    shots: [
      { beat: 'meet', uses: ['haemoglobin', 'red_blood_cell'], idea: 'a', lines: [] },
      { beat: 'why', uses: ['haemoglobin', 'red_blood_cell'], idea: 'b', lines: [] },
    ],
    style: { backgrounds: [] },
  };
  applyReady(plan as never);
  assert.deepEqual(
    plan.shots.map((s) => s.uses),
    [['haemoglobin', 'red_blood_cell'], ['haemoglobin']],
  );
  assert.equal(plan.assets.length, 2);
});
