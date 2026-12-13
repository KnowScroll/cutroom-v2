import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  carriedHeroErrors,
  chartErrors,
  journeyErrors,
  roleErrors,
  type Chart,
} from '../engine/plan_checks.mjs';
import { body, openStage, validateShot, type Shot, type Stage } from './fixtures/stage.ts';

// cutroom-v2 #141 (the rejected oxygen Reel, run 20261213-160012): its curve had "%" and "S" for axis names, because every real name
// was refused by "labels: from narration", it ran through the molecule, and its two lines had no legend. A template that asks for
// "charts: explained" declares the chart in the plan and the stage draws all its words; "journey: strip" draws where we are.

const LINES = [
  'Picture it. Right is more oxygen around, up is more seats filled.',
  'In the lungs, full. In the muscle, a small drop empties seats fast.',
];
const CHART: Chart = {
  x: {
    name: 'OXYGEN AROUND',
    low: 'LOW',
    high: 'HIGH',
    places: [
      { name: 'MUSCLE', at: 0.2 },
      { name: 'LUNGS', at: 0.77 },
    ],
  },
  y: { name: 'SEATS FILLED', low: 'NONE', high: 'ALL' },
  lines: [{ shape: 's-curve', mid: 0.2 }],
};
const plan = (chart: Chart | undefined, idea = 'the hero empties') =>
  chartErrors([{ idea, ...(chart ? { chart } : {}) }], { lines: LINES, max: 1 });

await test('plan: a whole chart in the words of the script passes', () => {
  assert.deepEqual(plan(CHART), []);
  assert.deepEqual(plan(undefined), []);
});

await test('plan: an axis without a name or an end, lines without names and a chart nobody declared are refused', () => {
  assert.match(
    plan({ ...CHART, y: { low: 'NONE', high: 'ALL' } }).join('\n'),
    /no "y" "name": say in plain words what going up means/,
  );
  assert.match(
    plan({ ...CHART, x: { name: 'OXYGEN AROUND', low: 'LOW' } }).join('\n'),
    /no "high" end on "x"/,
  );
  assert.match(
    plan({ ...CHART, lines: [{ shape: 's-curve' }, { shape: 'rise' }] }).join('\n'),
    /has 2 lines and line 1 has no "name".*legend/,
  );
  assert.match(plan({ ...CHART, lines: [{ shape: 'wiggle' }] }).join('\n'), /needs a "shape"/);
  assert.match(
    plan(undefined, 'a line graph of saturation').join('\n'),
    /declares none.*show the thing itself/,
  );
  const two = chartErrors([{ chart: CHART }, { chart: CHART }], { lines: LINES, max: 1 });
  assert.match(two.join('\n'), /2 shots have a chart, at most 1/);
});

await test('plan: chart text is no way round the narration: unsaid words and unstated numbers are refused, facts count as said', () => {
  const jargon: Chart = { ...CHART, x: { name: 'PARTIAL PRESSURE', low: 'LOW', high: 'HIGH' } };
  assert.match(plan(jargon).join('\n'), /uses the words "partial", "pressure", which the Reel/);
  assert.deepEqual(
    chartErrors([{ chart: jargon }], {
      lines: LINES,
      facts: ['The x axis is the partial pressure.'],
    }),
    [],
  );
  const num: Chart = { ...CHART, x: { name: 'OXYGEN AROUND', low: '0', high: '100' } };
  assert.match(plan(num).join('\n'), /the number 100, which neither the script nor the facts/);
  const long: Chart = {
    ...CHART,
    y: { name: 'HOW MANY OF THE SEATS ARE FILLED', low: 'NONE', high: 'ALL' },
  };
  assert.match(plan(long).join('\n'), /too long: at most 4 words and 22 characters/);
  const near: Chart = {
    ...CHART,
    x: {
      name: 'OXYGEN AROUND',
      low: 'LOW',
      high: 'HIGH',
      places: [
        { name: 'MUSCLE', at: 0.3 },
        { name: 'LUNGS', at: 0.45 },
      ],
    },
  };
  assert.match(plan(near).join('\n'), /"MUSCLE" and "LUNGS" are too close/);
});

const shots = (...s: [number, string][]) => s.map(([stop, background]) => ({ stop, background }));
const SAID = ['Start in your lungs. The blood carries it to a working muscle.'];
const journey = ['LUNGS', 'BLOOD', 'MUSCLE'];

await test('plan: the journey goes forward through every stop, each on its own background', () => {
  const ok = shots(
    [0, 'track'],
    [1, 'lungs'],
    [1, 'lungs'],
    [2, 'blood'],
    [3, 'fibres'],
    [0, 'track'],
  );
  assert.deepEqual(journeyErrors({ journey, shots: ok }, SAID), []);
  const same = shots([0, 'track'], [1, 'lungs'], [2, 'lungs'], [3, 'fibres'], [0, 'track']);
  assert.match(
    journeyErrors({ journey, shots: same }, SAID).join('\n'),
    /"LUNGS" and "BLOOD" are both on the background "lungs"/,
  );
  const back = shots([0, 'track'], [1, 'a'], [2, 'b'], [1, 'a'], [3, 'c']);
  assert.match(journeyErrors({ journey, shots: back }, SAID).join('\n'), /goes back from stop 2/);
  const skips = shots([0, 'track'], [1, 'a'], [3, 'c']);
  assert.match(journeyErrors({ journey, shots: skips }, SAID).join('\n'), /jumps from stop 1 to/);
  const short = shots([0, 'track'], [1, 'a'], [2, 'b']);
  assert.match(
    journeyErrors({ journey, shots: short }, SAID).join('\n'),
    /no shot happens at the stop "MUSCLE"/,
  );
  assert.match(
    journeyErrors({ journey: ['LUNGS', 'PLASMA', 'MUSCLE'], shots: ok }, SAID).join('\n'),
    /the word "plasma", which the Reel never says/,
  );
  assert.match(journeyErrors({ shots: ok }, SAID).join('\n'), /"journey" must be a list of 3 or 4/);
});

await test('plan: the hero is never carried small "for context", and the palette names its jobs', () => {
  const assets = [{ id: 'hero', w: 900, h: 900 }];
  const carry = (scale: number) => ({
    assets,
    shots: [{ carry: [{ thing: 'hero', scale }] }, {}],
  });
  assert.match(
    carriedHeroErrors(carry(0.28), [0.5, 0.85]).join('\n'),
    /only 252 px wide: the hero is never shown small for context/,
  );
  assert.deepEqual(carriedHeroErrors(carry(0.8), [0.5, 0.85]), []);
  assert.deepEqual(carriedHeroErrors(carry(0.28), null), []);
  assert.match(roleErrors({ ink: '#111111', hero: 'orange' }).join('\n'), /"paper", "hero"/);
});

// the stage: one browser for the checks below
async function withStage(fn: (stage: Stage) => Promise<void>): Promise<void> {
  const stage = await openStage();
  try {
    await fn(stage);
  } finally {
    await stage.close();
  }
}
const HERO = body('hero', '#ffb020');
const ck = {
  hero: 'hero',
  uses: ['hero'],
  labels: 'from narration',
  charts: true,
  journey: true,
};
const lines = [
  { who: 'narrator', text: LINES[0] ?? '', start: 0.2, end: 4 },
  { who: 'narrator', text: LINES[1] ?? '', start: 4.2, end: 8 },
];
const shot = (inner: string, more: Partial<Shot> = {}): Shot => ({
  code: `function draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt); ${inner} }`,
  dur: 9,
  lines,
  assets: [HERO],
  ck,
  chart: CHART,
  journey,
  stop: 3,
  ...more,
});
const DRAW = `h.chart(60, 330, 960, 560, lt - 0.1, { at: 0.5 });`;
const BELOW = `h.asset('hero', 540, 1150, 0.7);`;

await test('stage: the declared chart draws its names, ends, places and legend though the shot says none of them', async () => {
  await withStage(async (stage) => {
    const quiet = [{ who: 'narrator', text: 'Watch what happens here.', start: 0.2, end: 4 }];
    const two: Chart = {
      ...CHART,
      lines: [
        { name: 'RESTING', shape: 's-curve', mid: 0.2 },
        { name: 'WORKING', shape: 's-curve', mid: 0.38 },
      ],
      dot: 'HERO',
    };
    for (const chart of [CHART, two]) {
      const r = await validateShot(stage, shot(DRAW + BELOW, { chart, lines: quiet }));
      assert.deepEqual(r.errors, []);
    }
    // the same words written by the shot itself are still refused, with or without the new checks
    for (const checks of [ck, { ...ck, charts: false, journey: false }]) {
      const own = shot(`${BELOW} kit.title(ctx, 'OXYGEN AROUND', 540, 600);`, {
        lines: quiet,
        ck: checks,
        chart: undefined,
        journey: undefined,
      });
      assert.match((await validateShot(stage, own)).errors.join('\n'), /"OXYGEN AROUND"/);
    }
  });
});

await test('stage: a chart without names or legend, too small, on the subject, never drawn or undeclared is refused', async () => {
  await withStage(async (stage) => {
    const errors = async (s: Shot) => (await validateShot(stage, s)).errors.join('\n');
    const noY: Chart = { ...CHART, y: { low: 'NONE', high: 'ALL' } };
    assert.match(await errors(shot(DRAW + BELOW, { chart: noY })), /no name on its upright axis/);
    assert.match(
      await errors(
        shot(DRAW + BELOW, { chart: { ...CHART, lines: [{ shape: 'rise' }, { shape: 'fall' }] } }),
      ),
      /more than one line and a line has no name, so there is no legend/,
    );
    assert.match(
      await errors(shot(`${DRAW} h.asset('hero', 540, 900, 1);`)),
      /the chart .* and "hero".* overlap/,
    );
    assert.match(
      await errors(
        shot(
          `ctx.save(); ctx.scale(0.6, 0.6); ctx.translate(300, 300); ${DRAW} ctx.restore(); ${BELOW}`,
        ),
      ),
      /the chart's words are only 23 px on screen/,
    );
    assert.match(
      await errors(shot(`h.chart(60, 330, 600, 400, lt); ${BELOW}`)),
      /600 by 400 px on screen, too small/,
    );
    assert.match(
      await errors(shot(BELOW)),
      /declares a chart for this shot, but it is never drawn/,
    );
    assert.match(
      await errors(shot(DRAW + BELOW, { chart: undefined })),
      /declares no chart for this shot/,
    );
    assert.match(
      await errors(
        shot(`h.graph(80, 400, 900, 400, [1, 5, 9], lt); ${BELOW}`, { chart: undefined }),
      ),
      /h\.graph draws a line with no axis names/,
    );
    assert.match(
      await errors(
        shot(`h.chart(60, 330, 960, 560, lt); ${BELOW}`, { chart: { ...CHART, dot: 'HERO' } }),
      ),
      /moving dot \("HERO"\) that is never drawn/,
    );
    assert.match(
      await errors(shot(`${DRAW} ${BELOW} kit.title(ctx, 'FAST', 700, 600);`)),
      /text "FAST" is drawn on the chart/,
    );
  });
});

await test('stage: the strip band is the host’s; without the opt-in h.graph and the top of the frame stay free', async () => {
  await withStage(async (stage) => {
    const top = `${BELOW} if (lt > 3) kit.title(ctx, 'SEATS', 540, 240);`;
    const on = await validateShot(stage, shot(top, { chart: undefined }));
    assert.match(on.errors.join('\n'), /"SEATS" is at y \d+ to \d+, on the journey strip/);
    const off = {
      chart: undefined,
      journey: undefined,
      ck: { ...ck, charts: false, journey: false },
    };
    const plain = await validateShot(
      stage,
      shot(`${BELOW} h.graph(80, 400, 900, 400, [1, 5, 9], lt);`, off),
    );
    assert.deepEqual(plain.errors, []);
    const free = await validateShot(stage, shot(top, off));
    assert.doesNotMatch(free.errors.join('\n'), /journey strip/);
  });
});

await test('stage: h.tag and h.board keep their words inside the frame wherever the shot puts them', async () => {
  await withStage(async (stage) => {
    const r = await validateShot(
      stage,
      shot(
        `h.asset('hero', 540, 1000, 1);
         if (lt > 2) h.tag('MORE SEATS FILLED', 1060, 470, [700, 800], lt - h.cue('more seats'));`,
        { chart: undefined },
      ),
    );
    assert.deepEqual(r.errors, []);
  });
});

await test('breakdown-explainer: its checks, recipes and words fit each other', () => {
  const md = readFileSync(new URL('../templates/breakdown-explainer.md', import.meta.url), 'utf8');
  const checks = new Map(
    [...(md.split('## checks')[1]?.split('\n## ')[0] ?? '').matchAll(/^([a-z ]+): (.+)$/gm)].map(
      (m) => [m[1] ?? '', m[2] ?? ''],
    ),
  );
  assert.equal(checks.get('journey'), 'strip');
  assert.equal(checks.get('charts'), 'explained');
  const [lo = 0, hi = 0] = (checks.get('hero width') ?? '').split(' - ').map(Number);
  const [top = 0, bottom = 0] = (checks.get('hero centre y') ?? '').split(' - ').map(Number);
  // every recipe has the same four lines, and its boxes lie in the frame, apart from each other, at the size the checks ask for
  const recipes = md.split(/^### recipe: /m).slice(1);
  assert.ok(recipes.length >= 5);
  for (const r of recipes) {
    for (const key of ['use for', 'boxes', 'beats', 'traps'])
      assert.match(r, new RegExp(`^${key}: .+`, 'm'), r);
    const boxes = [
      ...(/^boxes: (.+)$/m.exec(r)?.[1] ?? '').matchAll(/([a-z]+) (\d+) (\d+) (\d+) (\d+)/g),
    ].map((m) => ({ name: m[1] ?? '', b: m.slice(2).map(Number) }));
    assert.ok(boxes.length >= 2, r);
    const tagOnSubject = new Set(['tag', 'subject', 'travellers', 'hero']);
    for (const { name, b } of boxes) {
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = b;
      assert.ok(x0 >= 60 && x1 <= 1020 && y0 >= 330 && y1 <= 1440 && x0 < x1 && y0 < y1, name + r);
      if (name === 'hero' && !/^chart/.test(r)) {
        assert.ok((x1 - x0) / 1080 >= lo && (x1 - x0) / 1080 <= hi, r);
        assert.ok((y0 + y1) / 2 >= top && (y0 + y1) / 2 <= bottom, r);
      }
      for (const o of boxes) {
        if (o.name === name || (tagOnSubject.has(o.name) && tagOnSubject.has(name))) continue;
        const [a0 = 0, b0 = 0, a1 = 0, b1 = 0] = o.b;
        assert.ok(
          x1 <= a0 || a1 <= x0 || y1 <= b0 || b1 <= y0,
          `${name} and ${o.name} touch: ${r}`,
        );
      }
    }
  }
});
