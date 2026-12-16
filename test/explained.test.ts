import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  carriedHeroErrors,
  chartErrors,
  journeyErrors,
  roleErrors,
  shotChecks,
  viewErrors,
  withoutGraph,
  type Chart,
} from '../engine/plan_checks.mjs';
import { simpleChart } from '../engine/chart_facts.mjs';
import { body, KIT, openStage, validateShot, type Shot, type Stage } from './fixtures/stage.ts';

// cutroom-v2 #141 (the rejected oxygen Reel, run 20261213-160012): its curve had "%" and "S" for axis names, because every real name
// was refused by "labels: from narration", it ran through the molecule, and its two lines had no legend. A template that asks for
// "charts: explained" declares the chart in the plan and the stage draws all its words; "journey: strip" draws where we are.

declare global {
  interface Window {
    setup: (tl: unknown) => Promise<boolean>;
    frame: (t: number) => string;
  }
}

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

await test('plan: a place named like an end of the bottom axis says nothing and is refused (#176)', () => {
  const echo: Chart = {
    ...CHART,
    x: { name: 'OXYGEN AROUND', low: 'LOW', high: 'HIGH', places: [{ name: 'low', at: 0.2 }, { name: 'LUNGS', at: 0.77 }] }, // prettier-ignore
  };
  assert.match(
    plan(echo).join('\n'),
    /the place "low" only repeats the low end of the bottom axis/,
  );
  assert.deepEqual(plan(CHART), []);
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

await test('plan: only an idea that asks for a chart needs one; the word alone is innocent', () => {
  const asks = [
    'a line graph of saturation',
    'draw a chart beside the kettle',
    'the bar chart shows three fuels',
    'heat climbs along the x axis',
  ];
  for (const idea of asks) assert.match(plan(undefined, idea).join('\n'), /declares none/, idea);
  const innocent = [
    'the change is seen on the disc rather than appearing as a chart',
    'the disc bends, with no axes and no line graph',
    'both tilted axes of the propeller turn',
    'the two axes of the gearbox meet',
    'the wheels turn on their axes',
    'a sailor unrolls a sea chart on the table',
    'never draw a graph here: the steam does it',
  ];
  for (const idea of innocent) assert.deepEqual(plan(undefined, idea), [], idea);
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
  // the shots before the first stop stand outside the journey too, and the answer is given where the question was asked
  const puzzle = shots([0, 'track'], [0, 'both'], [1, 'a'], [2, 'b'], [3, 'c'], [0, 'track']);
  assert.deepEqual(journeyErrors({ journey, shots: puzzle }, SAID), []);
  const away = shots([0, 'track'], [1, 'a'], [2, 'b'], [3, 'c'], [0, 'both']);
  assert.match(journeyErrors({ journey, shots: away }, SAID).join('\n'), /in the place where it/);
  const out = shots([0, 'track'], [1, 'a'], [0, 'both'], [2, 'b'], [3, 'c'], [0, 'track']);
  assert.match(journeyErrors({ journey, shots: out }, SAID).join('\n'), /in the middle of the jou/);
  const same = shots([0, 'track'], [1, 'lungs'], [2, 'lungs'], [3, 'fibres'], [0, 'track']);
  assert.match(
    journeyErrors({ journey, shots: same }, SAID).join('\n'),
    /"LUNGS" and "BLOOD" are both on the background "lungs"/,
  );
  const back = shots([0, 'track'], [1, 'a'], [2, 'b'], [1, 'a'], [3, 'c']);
  assert.match(
    journeyErrors({ journey, shots: back }, SAID).join('\n'),
    /shot 4 has "stop": 1 .* after a shot at stop 2.*so give it 2 or 3/,
  );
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
  assert.match(journeyErrors({ shots: ok }, SAID).join('\n'), /"journey" must be a list of 2 to 4/);
});

await test('plan: one step or no real places needs no journey; a chart may follow the last stop on its own ground', () => {
  const still = [{ background: 'kitchen' }, { background: 'handle' }, { background: 'kitchen' }];
  assert.deepEqual(journeyErrors({ journey: [], shots: still }, SAID), []);
  const one = shots([0, 'track'], [1, 'lungs'], [1, 'lungs'], [0, 'track']);
  assert.deepEqual(journeyErrors({ journey: ['LUNGS'], shots: one }, SAID), []);
  // three places walked through and none named: the viewer would be lost
  const lost = [...['a', 'b', 'c', 'd'].map((background) => ({ background })), { background: 'a' }];
  assert.match(
    journeyErrors({ journey: [], shots: lost }, SAID).join('\n'),
    /goes to 3 places \("b", "c", "d"\) but "journey" has none/,
  );
  const way = (...s: [number, string][]) => {
    const list = shots(...s);
    return list.map((q) => (q.background === 'plain' ? { ...q, chart: CHART } : q));
  };
  const two = ['LUNGS', 'MUSCLE'];
  const after = way([0, 'track'], [1, 'a'], [2, 'b'], [0, 'plain'], [0, 'track']);
  assert.deepEqual(journeyErrors({ journey: two, shots: after }, SAID), []);
  const between = way([0, 'track'], [1, 'a'], [0, 'plain'], [2, 'b'], [0, 'track']);
  assert.match(
    journeyErrors({ journey: two, shots: between }, SAID).join('\n'),
    /shot 3 has "stop": 0 in the middle of the journey/,
  );
});

await test('plan: the view changes: never three alike in a row, one close, nothing carried over a change', () => {
  const views = (v: (string | undefined)[], more: Record<number, object> = {}) =>
    viewErrors({
      assets: [{ id: 'hero' }],
      shots: v.map((view, i) => ({ view, uses: ['hero'], ...more[i] })),
    }).join('\n');
  const good = ['wide', 'wide', 'close', 'middle', 'wide'];
  assert.equal(views(good), '');
  assert.match(views(['wide', 'wide', 'wide', 'close']), /shots 1 to 3 show the hero "wide"/);
  // the opening shows the runner, not the hero: it does not count
  assert.equal(views(['wide', 'wide', 'wide', 'close'], { 0: { uses: ['runner'] } }), '');
  assert.match(views(['wide', undefined]), /shot 2 needs "view"/);
  assert.match(views(['wide', 'middle', 'wide', 'middle', 'wide']), /no shot is "close"/);
  assert.match(views(good, { 1: { carry: [{ thing: 'hero' }] } }), /nothing over a change of view/);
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
  const palette = {
    ink: '#1d1a4a',
    paper: '#fffaf0',
    hero: '#3f46c8',
    follow: '#ffc61a',
    other: '#158a78',
    strong: '#c8321f',
  };
  assert.deepEqual(roleErrors(palette), []);
  assert.match(
    roleErrors({ ...palette, hero: '#ffb020' }).join('\n'),
    /"hero" \(#ffb020\) and "follow" \(#ffc61a\) are too alike/,
  );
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
const DRAW = `h.chart(60, 330, 960, 560, lt - 0.1, { axes: [lt - 0.1, lt - 1.2], lines: [lt - 2, lt - 2], at: 0.5 });`;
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
        // a shot that passes its own progress keeps control of all of it: here no `at`, so no dot
        shot(
          `h.chart(60, 330, 960, 560, lt - 0.1, { axes: [lt - 0.1, lt - 1.2], lines: [lt - 2] }); ${BELOW}`,
          {
            chart: { ...CHART, dot: 'HERO' },
          },
        ),
      ),
      /moving dot \("HERO"\) that is never drawn/,
    );
    assert.match(
      await errors(shot(`${DRAW} ${BELOW} kit.title(ctx, 'FAST', 700, 600);`)),
      /text "FAST" is drawn on the chart/,
    );
  });
});

await test('stage: the chart is built one part at a time: one axis, the other (0.7 s later whatever the shot passes), then the curve', async () => {
  await withStage(async (stage) => {
    const errors = async (o: string) =>
      (
        await validateShot(
          stage,
          shot(`h.chart(60, 330, 960, 560, lt - 0.1, { at: 0.5, ${o} }); ${BELOW}`),
        )
      ).errors.join('\n');
    // #176: axes passed together (the voice names both within 0.6 s) are kept 0.7 s apart by h.chart itself, so no shot is refused for it
    assert.equal(await errors('axes: [lt - 0.1, lt - 0.1], lines: [lt - 2.4]'), '');
    assert.equal(await errors('lines: [lt - 2.4]'), '');
    assert.equal(await errors('axes: [lt - 0.1, lt - 1.5], lines: [lt - 1.2]'), ''); // the curve is kept 0.4 s behind the second axis too
    assert.equal(await errors('axes: [lt - 0.1, lt - 1.5], lines: [lt - 2.2]'), '');
  });
});

await test('stage: h.chart keeps the second axis 0.7 s behind the first, and the curve and the dot after it, whatever the shot passes (#176)', async () => {
  await withStage(async (stage) => {
    // the voice names both axes within 0.1 s (run 20261214-173809, shot 9): the upright axis' name must not be on the card before 0.8 s
    const probe = (o: string, extra: string) =>
      shot(
        `const c = h.chart(60, 330, 960, 560, lt - 0.1, { ${o} }); ${BELOW}
        const d = ctx.getImageData(110, 350, 500, 50).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 100) n++;
        if (lt < 0.7 && n > 0) throw new Error('the upright axis is already named at lt=' + lt);
        if (lt > 1.5 && n === 0) throw new Error('the upright axis is never named'); ${extra}`,
      );
    const run = async (o: string, extra = '') =>
      (await validateShot(stage, probe(o, extra))).errors.join('\n');
    assert.equal(await run('axes: [lt - 0.1, lt - 0.1], lines: [lt - 2.4]'), '');
    // the dot stays out until the curve is drawn (the curve starts 1.2 s in here, 1.1 s to draw): c.u is null before 2.3 s
    assert.equal(
      await run(
        'axes: [lt - 0.1, lt - 0.1], lines: [lt - 0.2], at: 0.5',
        "if (c.u !== null && lt < 2.2) throw new Error('the dot is on the card at lt=' + lt + ' before the curve is drawn');",
      ),
      '',
    );
  });
});

await test("stage: a simple chart is a still picture: the shot's own timing, line and dot are ignored, and nothing it asks for is refused (#176)", async () => {
  await withStage(async (stage) => {
    const simple = simpleChart({ ...CHART, dot: 'HERO' });
    assert.ok(simple);
    // a shot that moves a dot, passes its own axes one by one and reads c.moved: all ignored, no error
    const wild = `const c = h.chart(60, 330, 960, 560, lt - 0.1, { axes: [lt - 0.1, lt - 0.1], lines: [lt - 3], at: Math.min(1, lt / 4), moved: 1 }); h.asset('hero', 540, 1150, 0.7 + 0.1 * c.moved); if (c.u !== null || c.moved !== 0) throw new Error('the simple chart has a dot or moves: ' + c.u + ' ' + c.moved);`;
    assert.deepEqual((await validateShot(stage, shot(wild, { chart: simple }))).errors, []);
    // it is all there from the start: the curve is drawn on the first frame the card is up (the check that a line is drawn passes at once)
    assert.deepEqual(
      (await validateShot(stage, shot(`${DRAW} ${BELOW}`, { chart: simple, dur: 3 }))).errors,
      [],
    );
    // the words are the chart's: the axis names, the ends, two marks and the sentence
    const probe = `h.chart(60, 330, 960, 560, lt - 0.1); const d = ctx.getImageData(0, 0, 1080, 1920).data; if (!d.length) throw new Error('no frame'); ${BELOW}`;
    assert.deepEqual((await validateShot(stage, shot(probe, { chart: simple }))).errors, []);
    // the card grows for the sentence under the axis name: one line 76 px, each further line 52 px more, and the box the shot reads says so
    const grown = (says: string, y1: number) =>
      validateShot(stage, shot(`const c = h.chart(60, 330, 960, 560, lt - 0.1); if (Math.abs(c.box.y1 - ${String(y1)}) > 1) throw new Error('the card ends at ' + c.box.y1 + ', not ${String(y1)}'); h.asset('hero', 540, 1500, 0.7);`, { chart: { ...simple, simple: { ...simple.simple, says } } })); // prettier-ignore
    assert.deepEqual((await grown('', 330 + 560 + 60)).errors, []);
    assert.deepEqual((await grown('The more oxygen, the fuller.', 330 + 560 + 60 + 76)).errors, []);
    const long =
      'The more oxygen there is around the haemoglobin, the fuller it gets, up to a point, and then it stops.';
    assert.deepEqual((await grown(long, 330 + 748)).errors, []);
    // the sentence and marks come from the chart's own fields: without them nothing else is drawn on the card
    const bare = { ...simple, simple: { marks: [], says: '' } };
    assert.deepEqual((await validateShot(stage, shot(probe, { chart: bare }))).errors, []);
  });
});

await test('stage: the marks of a simple chart keep every word, lie clear of the line and of each other, and a long axis name gets its own rows (#176)', async () => {
  await withStage(async (stage) => {
    const chartOf = (x: string[], y: string[], line: object, marks: string[], x0 = 'X', y0 = 'Y') =>
      ({ x: { name: x0, low: x[0], high: x[1] }, y: { name: y0, low: y[0], high: y[1] }, lines: [line], simple: { marks: [{ at: 0.05, label: marks[0] }, { at: 0.95, label: marks[1] }], says: '' } }) as unknown as Chart; // prettier-ignore
    const probe = `const c = h.chart(60, 330, 960, 560, lt - 0.1); const pts = Array.from({ length: 161 }, (_, i) => c.at(i / 160));
      const bs = c.marks; if (!bs || bs.length !== 2) throw new Error('no marks');
      for (const b of bs) for (const [px, py] of pts) if (px > b.lx - 6 && px < b.lx + b.bw + 6 && py > b.ly - 6 && py < b.ly + b.bh + 6) throw new Error('a mark label lies on the line');
      if (bs[0].lx < bs[1].lx + bs[1].bw && bs[1].lx < bs[0].lx + bs[0].bw && bs[0].ly < bs[1].ly + bs[1].bh && bs[1].ly < bs[0].ly + bs[0].bh) throw new Error('the marks touch');
      const said = bs.map((b) => b.lines.join(' ')).join(' ').split(' ').sort().join(' '); if (said !== window.WANT) throw new Error('words lost: ' + said + ' / ' + window.WANT);
      h.asset('hero', 540, 1500, 0.7);`;
    const cases: [Chart, string][] = [
      [
        chartOf(['START', 'LATER'], ['COLD', 'HOT'], { shape: 'dies-away' }, [
          'START: HOT',
          'LATER: COLD',
        ]),
        'COLD HOT LATER START',
      ],
      [
        chartOf(['RIGHT AWAY', 'MUCH LATER'], ['ALL EMPTY', 'ALL FILLED'], { shape: 'fall' }, [
          'JUST CAUGHT: STILL COMPLETELY FILLED',
          'MUCH LATER: ALMOST COMPLETELY EMPTY',
        ]),
        'ALMOST CAUGHT COMPLETELY COMPLETELY EMPTY FILLED JUST LATER MUCH STILL',
      ],
      [
        chartOf(['LOW', 'HIGH'], ['EMPTY', 'FULL'], { shape: 's-curve', mid: 0.5 }, [
          'LITTLE OXYGEN: NEARLY EMPTY',
          'LOTS OF OXYGEN: NEARLY FULL',
        ]),
        'EMPTY FULL LITTLE LOTS NEARLY NEARLY OF OXYGEN OXYGEN',
      ],
    ];
    for (const [chart, want] of cases) {
      const r = await validateShot(
        stage,
        shot(probe.replace('window.WANT', JSON.stringify(want)), { chart, dur: 3 }),
      );
      assert.deepEqual(r.errors, [], want);
    }
    // a bottom axis name too long for the row between its end words goes on its own row, and the card grows by it
    const long = chartOf(
      ['VERY LITTLE', 'VERY MUCH'],
      ['EMPTY', 'FULL'],
      { shape: 'rise' },
      ['A', 'B'],
      'OXYGEN AROUND THE CELL IN THE MUSCLE',
    );
    const grown = `const c = h.chart(60, 330, 960, 560, lt - 0.1); if (c.box.y1 < 330 + 560 + 60 + 50) throw new Error('the card did not grow: ' + c.box.y1); h.asset('hero', 540, 1500, 0.7);`;
    assert.deepEqual((await validateShot(stage, shot(grown, { chart: long, dur: 3 }))).errors, []);
  });
});

// shot 8 of runs 20261215-184642 and 20261216-094820: "LOW / EMPTY" stood at the top of the plot, beside the upright axis's "FULL"
await test('stage: each end label of a simple chart stands by its own dot, not at the other end of the upright axis (#195)', async () => {
  await withStage(async (stage) => {
    const lines = [
      ...['rise', 'fall', 'levels-off', 'speeds-up', 'dies-away'].map((shape) => ({ shape })),
      ...[0.2, 0.5, 0.8].map((mid) => ({ shape: 's-curve', mid })),
      // steep ones: the line once ran through a label (the review of #196)
      { points: [[0, 0], [0.14, 0.04], [0.26, 0.96], [1, 1]] }, // prettier-ignore
      { points: [[0, 1], [0.74, 0.96], [0.8, 0.04], [1, 0]] }, // prettier-ignore
    ];
    const probe = `const c = h.chart(60, 330, 960, 560, lt - 0.1), mid = (c.at(0)[1] + c.at(1)[1]) / 2;
      [0.05, 0.95].forEach((u, i) => { const b = c.marks[i], y = b.ly + b.bh / 2; if ((c.at(u)[1] < mid) !== (y < mid)) throw new Error(b.lines.join(' ') + ' stands at the wrong end'); });
      for (const b of c.marks) for (let i = 0; i < 60; i++) for (let j = 0; j < 20; j++) { const p = c.at(i / 60), q = c.at((i + 1) / 60), x = h.lerp(p[0], q[0], j / 20), y = h.lerp(p[1], q[1], j / 20); if (x > b.lx - 6 && x < b.lx + b.bw + 6 && y > b.ly - 6 && y < b.ly + b.bh + 6) throw new Error(b.lines.join(' ') + ' lies on the line'); }
      h.asset('hero', 540, 1500, 0.7);`;
    for (const line of lines) {
      const chart = simpleChart({ x: { name: 'OXYGEN PRESSURE', low: 'LOW', high: 'HIGH' }, y: { name: 'OXYGEN SATURATION', low: 'EMPTY', high: 'FULL' }, lines: [line] }); // prettier-ignore
      assert.ok(chart);
      const r = await validateShot(stage, shot(probe, { chart, dur: 3 }));
      assert.deepEqual(r.errors, [], JSON.stringify(line));
    }
  });
});

await test('stage: a chart with no dot and no places never draws a moving dot, whatever the shot passes; small mark labels keep to 34 px (#176)', async () => {
  await withStage(async (stage) => {
    const flat: Chart = { ...CHART, x: { ...CHART.x, places: [] } };
    const probe = `const c = h.chart(60, 330, 960, 560, lt - 0.1, { axes: [lt - 0.1, lt - 0.1], lines: [lt - 3], at: 0.5, moved: 1 }); if (c.u !== null || c.moved !== 0) throw new Error('a dot is drawn: ' + c.u + ' ' + c.moved); h.asset('hero', 540, 1400, 0.7);`;
    assert.deepEqual((await validateShot(stage, shot(probe, { chart: flat, dur: 12 }))).errors, []);
    const small = `const c = h.chart(60, 330, 960, 560, lt - 0.1); for (const b of c.marks) if (b.sz < 34) throw new Error('a mark label is ' + b.sz + ' px'); h.asset('hero', 540, 1400, 0.7);`;
    const long = simpleChart({ x: { name: 'MINUTES SINCE CATCHING', low: 'RIGHT AWAY', high: 'MUCH LATER' }, y: { name: 'OXYGEN ON BOARD', low: 'ALL EMPTY', high: 'ALL FILLED' }, lines: [{ shape: 'fall' }], means: 'It empties.', marks: ['JUST CAUGHT: STILL COMPLETELY FILLED', 'MUCH LATER: ALMOST COMPLETELY EMPTY'] }); // prettier-ignore
    assert.ok(long);
    assert.deepEqual((await validateShot(stage, shot(small, { chart: long, dur: 3 }))).errors, []);
  });
});

await test('stage: a chart with no timing is drawn completely by the engine: axes, curve, then the dot and its one move', async () => {
  await withStage(async (stage) => {
    const auto = `h.chart(60, 330, 960, 560, lt - 0.1); ${BELOW}`;
    const place = (name: string, at: number) => ({ name, at });
    const at = (...p: [string, number][]): Chart => ({
      ...CHART,
      dot: 'HERO',
      x: { ...CHART.x, places: p.map(([n, a]) => place(n, a)) },
    });
    const charts: [string, Chart][] = [
      ['two places', at(['LUNGS', 0.75], ['MUSCLE', 0.25])],
      ['one place', at(['LUNGS', 0.75])],
      ['three places', at(['LUNGS', 0.8], ['BLOOD', 0.5], ['MUSCLE', 0.2])],
      ['no places', at()],
      ['no dot and no places', { ...CHART, x: { ...CHART.x, places: [] } }],
      ['places, no dot named', CHART],
    ];
    for (const [what, chart] of charts) {
      const r = await validateShot(stage, shot(auto, { chart }));
      assert.deepEqual(r.errors, [], what);
    }
    // the dot goes along the curve in one move from the first place to the second, and the thing below can follow it
    const probe = `const c = h.chart(60, 330, 960, 560, lt - 0.1); h.asset('hero', 540, 1150, 0.7 + 0.1 * c.moved); if (lt > 8.5 && (c.moved !== 1 || c.u !== 0.25)) throw new Error('the dot stands at ' + c.u + ', moved ' + c.moved);`;
    assert.deepEqual(
      (await validateShot(stage, shot(probe, { chart: charts[0]?.[1] ?? CHART }))).errors,
      [],
    );
    // with three places the one move goes from the first to the last: the journey ends there
    const last = probe.replace('c.u !== 0.25', 'Math.abs(c.u - 0.2) > 1e-9');
    assert.deepEqual(
      (await validateShot(stage, shot(last, { chart: charts[2]?.[1] ?? CHART }))).errors,
      [],
    );
  });
});

await test('stage: an answer board may land with the second saying of a word, a tag may not', async () => {
  await withStage(async (stage) => {
    const twice = [
      { who: 'narrator', text: 'So where does it drop oxygen?', start: 0.2, end: 2.4 },
      { who: 'narrator', text: 'It drops where oxygen runs low.', start: 4.5, end: 7 },
    ];
    const errors = async (draw: string) =>
      (
        await validateShot(
          stage,
          shot(`h.asset('hero', 540, 1000, 0.8); ${draw}`, { chart: undefined, lines: twice }),
        )
      ).errors.join('\n');
    assert.equal(await errors("h.board('It drops where oxygen runs low.', lt - 4.5);"), '');
    assert.match(
      await errors("h.tag('OXYGEN', 540, 470, null, lt - 5.5);"),
      /label "OXYGEN" appears/,
    );
    // a board later than the second saying too is late
    assert.match(
      await errors("h.board('It drops where oxygen runs low.', lt - 7.6);"),
      /appears at/,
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

await test('stage: the strip comes in with the first stop, and a caption plate only where it is asked for', async () => {
  await withStage(async (stage) => {
    const tl = (stops: number[], extra: Record<string, unknown>) => ({
      total: stops.length * 4,
      captions: 'phrases',
      kit: KIT,
      assets: [],
      shots: stops.map((stop, i) => ({
        start: i * 4,
        dur: 4,
        stop,
        lines: [{ who: 'narrator', text: 'Where does it go now?', start: 0.2, end: 3.6 }],
        code: 'function draw(ctx, lt, sh, h, kit) { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, 1080, 1920); }',
      })),
      ...extra,
    });
    // how many of the pixels in a row band are dark, at time t
    const dark = async (t: number, y: number, timeline: unknown) =>
      stage.page.evaluate(
        async (at, top, data) => {
          await window.setup(data);
          const im = new Image();
          im.src = window.frame(at);
          await im.decode();
          const c = document.createElement('canvas');
          c.width = 1080;
          c.height = 1920;
          const g = c.getContext('2d');
          if (!g) throw new Error('no 2d context');
          g.drawImage(im, 0, 0);
          const d = g.getImageData(0, top, 1080, 4).data;
          let n = 0;
          for (let i = 0; i < d.length; i += 4) if ((d[i] ?? 0) < 110) n++;
          return n / (d.length / 4);
        },
        t,
        y,
        timeline,
      );
    const on = tl([0, 1, 2, 3, 0], { journey }); // rows 198 to 201: above the stops' own pills
    assert.equal(await dark(2, 198, on), 0, 'the opening has no strip');
    for (const t of [6, 10, 14, 18])
      assert.ok((await dark(t, 198, on)) > 0.8, `a strip at ${String(t)} s`);
    assert.equal(await dark(6, 198, tl([0, 1, 2, 3, 0], {})), 0, 'no journey, no strip');
    const chartLast = tl([0, 1, 2, 0, 0], { journey: ['LUNGS', 'MUSCLE'] });
    for (const t of [14, 18])
      assert.ok((await dark(t, 198, chartLast)) > 0.8, `the strip stays at ${String(t)} s`);
    for (const alone of [[], ['LUNGS']])
      assert.equal(await dark(6, 198, tl([0, 1, 1, 1, 0], { journey: alone })), 0, 'one place');
    const bare = await dark(2, 1464, on);
    const plated = await dark(2, 1464, tl([0, 1, 2, 3, 0], { journey, plate: true }));
    assert.ok(plated > bare + 0.2, `plate ${String(plated)} against ${String(bare)}`);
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
    // the drawing speed of a busy machine is not what this test is about
    assert.deepEqual(
      r.errors.filter((e) => !e.startsWith('too slow')),
      [],
    );
  });
});

const TEMPLATE = new URL('../templates/breakdown-explainer.md', import.meta.url);

await test('breakdown-explainer: every palette it writes down passes the palette check, with jobs that look apart', () => {
  const look = readFileSync(TEMPLATE, 'utf8').split('## look')[1]?.split('\n## ')[0] ?? '';
  const colours = (text: string) =>
    Object.fromEntries(
      [...text.matchAll(/\b([a-z]+2?) (#[0-9a-f]{6})\b/g)].map((m) => [m[1] ?? '', m[2] ?? '']),
    );
  const swaps = look.split(/\r?\n/).filter((l) => l.includes('swap:'));
  const roles = /\b(?:hero2?|follow|other|strong|ink|paper) #/;
  const base = colours(
    look
      .split(/\r?\n/)
      .filter((l) => roles.test(l) && !l.includes('swap:'))
      .join('\n'),
  );
  assert.ok(swaps.length >= 1);
  const hue = (c = '') => {
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    return (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI;
  };
  for (const p of [base, ...swaps.map((l) => ({ ...base, ...colours(l) }))]) {
    const palette: Record<string, string> = p;
    assert.deepEqual(roleErrors(palette), [], JSON.stringify(palette));
    for (const job of ['strong', 'follow', 'other']) {
      const d = Math.abs(hue(palette['hero']) - hue(palette[job])) % 360;
      assert.ok(Math.min(d, 360 - d) >= 40, `hero and ${job} in ${JSON.stringify(palette)}`);
    }
  }
});

await test('breakdown-explainer: nothing in its shot prompt asks for the bare line graph its check refuses', () => {
  const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  for (const f of ['templates/_base.md', 'engine/prompts/shot.txt']) {
    const all = read(f);
    assert.match(all, /h\.graph/, f);
    const out = withoutGraph(all);
    assert.doesNotMatch(out, /h\.graph/, f);
    assert.match(out, /h\.route/, f);
    assert.ok(out.length > all.length * 0.9, f);
  }
  const md = read('templates/breakdown-explainer.md');
  assert.doesNotMatch(md, /h\.graph/);
  // it is drawn flat, so it must win over the glow and shading every other template starts from
  for (const s of ['look', 'assets', 'shots'])
    assert.match(
      md,
      new RegExp(`## ${s}\\r?\\nWhere this differs from the rules above, this wins`),
    );
});

await test('one shot’s own hero size: a chart, a close view and a puzzle each have their own', () => {
  const all = {
    'hero width': '0.5 - 0.85',
    'hero centre y': '900 - 1060',
    'chart hero width': '0.35 - 0.6',
    'chart hero centre y': '1080 - 1200',
    'close hero width': '0.9 - 1.9',
    'puzzle hero width': '0.33 - 0.42',
  };
  const of = (s: object, c: Record<string, string> = all) => {
    const k = shotChecks(c, s);
    return [k['hero width'], k['hero centre y']];
  };
  assert.deepEqual(of({ beat: 'show', view: 'wide' }), ['0.5 - 0.85', '900 - 1060']);
  assert.deepEqual(of({ chart: CHART, view: 'wide' }), ['0.35 - 0.6', '1080 - 1200']);
  // #176: a simple chart's card is taller (it ends at y 950 to 1078), so the hero stands lower: 1200 to 1310
  assert.deepEqual(of({ chart: { ...CHART, simple: { marks: [], says: '' } }, view: 'wide' }), ['0.35 - 0.6', '1200 - 1310']); // prettier-ignore
  assert.deepEqual(of({ view: 'close' }), ['0.9 - 1.9', undefined]);
  assert.deepEqual(of({ beat: 'puzzle', view: 'wide' }), ['0.33 - 0.42', '900 - 1060']);
  const plain = { 'hero width': '0.5 - 0.8', 'hero centre y': '850 - 1000' };
  for (const s of [{ chart: CHART }, { view: 'close' }, { beat: 'puzzle' }])
    assert.deepEqual(of(s, plain), ['0.5 - 0.8', '850 - 1000']);
});

await test('breakdown-explainer: its checks, recipes and words fit each other', () => {
  const md = readFileSync(TEMPLATE, 'utf8');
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
  const [, half = 0] = (checks.get('puzzle hero width') ?? '').split(' - ').map(Number);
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
      // the puzzle's hero fits whole inside either half of the picture, clear of the line at x 540
      if (name === 'left' || name === 'right') {
        assert.ok(half > 0 && (x1 - x0) / 1080 >= half, r);
        assert.ok(name === 'left' ? x1 < 540 : x0 > 540, r);
      }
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

await test('stage: a chart the engine draws itself fits a short shot (3 to 4.5 s): every step is shortened and the dot has moved before the end', async () => {
  await withStage(async (stage) => {
    const chart: Chart = {
      ...CHART,
      dot: 'HERO',
      x: {
        ...CHART.x,
        places: [
          { name: 'LUNGS', at: 0.75 },
          { name: 'MUSCLE', at: 0.25 },
        ],
      },
    };
    // the last frame the shot draws has the dot at the second place; nothing the engine draws itself is refused
    const probe = `const c = h.chart(60, 330, 960, 560, lt - 0.1); h.asset('hero', 540, 1150, 0.7 + 0.1 * c.moved); if (lt > sh.dur - 0.25 && (c.moved !== 1 || c.u !== 0.25)) throw new Error('the dot stands at ' + c.u + ', moved ' + c.moved + ' at ' + lt);`;
    for (const dur of [3, 3.5, 4, 4.5]) {
      const lines = [{ who: 'narrator', text: LINES[0] ?? '', start: 0.2, end: dur - 0.3 }];
      const r = await validateShot(stage, shot(probe, { chart, dur, lines }));
      assert.deepEqual(r.errors, [], `${String(dur)} s`);
    }
  });
});

await test('stage: o.at passed alone draws the axes and the curve on their own timing, the dot where o.at says', async () => {
  await withStage(async (stage) => {
    const chart: Chart = { ...CHART, dot: 'HERO', x: { ...CHART.x, places: [{ name: 'LUNGS', at: 0.75 }, { name: 'MUSCLE', at: 0.25 }] } }; // prettier-ignore
    const alone = `const c = h.chart(60, 330, 960, 560, lt - 0.1, { at: 0.5 }); h.asset('hero', 540, 1150, 0.7); if (lt > 7 && c.u !== 0.5) throw new Error('the dot stands at ' + c.u);`;
    assert.deepEqual((await validateShot(stage, shot(alone, { chart }))).errors, []);
  });
});
