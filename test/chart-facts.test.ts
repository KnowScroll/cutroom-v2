import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyChartNote,
  chartClaims,
  chartKey,
  chartSentences,
  contradiction,
  directionOf,
  dotMove,
  drawnShape,
  falseShapeError,
  flippedSimple,
  simpleChart,
  simpleTexts,
  useTexts,
  judgeInput,
  judgedRight,
  keptChart,
  readVerdicts,
  sameShape,
  settleChart,
  swappedPlaces,
} from '../engine/chart_facts.mjs';
import { repairCharts } from '../engine/plan_repair.mjs';
import type { Chart } from '../engine/plan_checks.mjs';

// cutroom-v2 #155: the charts of two recorded runs (20261214-054551 DeepSeek, 20261214-060500 MiniMax) and what is said about them.
// The facts are the two sentences of the run's own sheet that decide the order of the places.
const FACTS = [
  'In the lungs, at the alveolar–capillary interface, the partial pressure of oxygen is typically high, and therefore the oxygen binds readily to hemoglobin that is present. As the blood circulates to other body tissues in which the partial pressure of oxygen is less, the hemoglobin releases the oxygen into the tissue.',
  'Hemoglobin affinity for oxygen increases as successive molecules of oxygen bind, so the curve of saturation against oxygen pressure has an S-shape.',
];
const LINES = ['In your lungs the oxygen pressure is high, so haemoglobin fills all four slots.'];
const src = { lines: LINES, facts: FACTS };

const axis = { name: 'OXYGEN PRESSURE', low: 'LOW', high: 'HIGH' };
const chart = (places: { name: string; at: number }[], shape = 's-curve'): Chart => ({
  x: { ...axis, places },
  y: { name: 'SATURATION', low: 'EMPTY', high: 'FULL' },
  lines: [{ name: '', shape, mid: 0.5 }],
  dot: 'the oxygen',
});
// DeepSeek cuts 1, 2 and 4, MiniMax cuts 1 to 4: the first stop on the left
const WRONG = chart([
  { name: 'LUNGS', at: 0.25 },
  { name: 'LEGS', at: 0.75 },
]);
// DeepSeek cut 3
const RIGHT = chart([
  { name: 'LUNGS', at: 0.75 },
  { name: 'LEGS', at: 0.25 },
]);

const judge = (
  c: Chart,
  verdicts: Record<number, 'true' | 'false'>,
  quote = 'the partial pressure of oxygen is typically high',
) =>
  readVerdicts(
    {
      checks: Object.entries(verdicts).map(([n, verdict]) => ({
        n: Number(n),
        verdict,
        quote,
        say: 'LUNGS has more',
      })),
    },
    chartClaims(c),
    src,
  );

await test('a chart is told in plain sentences: the places along the axis and the way the curve goes', () => {
  const s = chartSentences(WRONG);
  assert.match(s[0] ?? '', /^On the chart, LEGS is nearer HIGH than LUNGS is \(/);
  assert.match(s.join('\n'), /the line stands nearer EMPTY at LUNGS than at LEGS/);
  assert.match(s.join('\n'), /goes from EMPTY toward FULL as it goes from LOW toward HIGH/);
  assert.match(chartSentences(RIGHT)[0] ?? '', /^On the chart, LUNGS is nearer HIGH than LEGS is/);
  assert.match(
    chartSentences(chart([], 'fall')).join('\n'),
    /goes from FULL toward EMPTY as it goes from LOW toward HIGH/,
  );
  assert.match(
    chartSentences(chart([], 'hump')).join('\n'),
    /first goes up toward FULL and then comes down again/,
  );
  assert.deepEqual(chartSentences(undefined), []);
});

await test('sentences are true to the drawing: the axis ends as written, what holds at the places and between them, nothing for a curve that turns', () => {
  // an axis drawn the other way round (the left end is HIGH): "nearer LOW", never "has less", so it never contradicts itself
  const reversed = chart([
    { name: 'LUNGS', at: 0.25 },
    { name: 'LEGS', at: 0.75 },
  ]);
  reversed.x = { ...reversed.x, low: 'HIGH', high: 'LOW' };
  const r = chartSentences(reversed);
  assert.match(
    r[0] ?? '',
    /^On the chart, LEGS is nearer LOW than LUNGS is .*from HIGH at its left end to LOW at its right end/,
  );
  assert.doesNotMatch(r.join('\n'), /\bless\b|\bmore\b/);
  // a curve given as points: what holds at each place and over each stretch
  const pts = chart([
    { name: 'LEGS', at: 0.2 },
    { name: 'BLOOD', at: 0.5 },
    { name: 'LUNGS', at: 0.9 },
  ]);
  pts.lines = [
    {
      points: [
        [0, 0],
        [0.2, 0.1],
        [0.5, 0.5],
        [0.9, 0.9],
        [1, 1],
      ],
    },
  ];
  const p = chartSentences(pts).join('\n');
  assert.match(p, /the line stands nearer EMPTY at LEGS than at BLOOD/);
  assert.match(p, /between LEGS and BLOOD the line goes up toward FULL/);
  assert.match(p, /between BLOOD and LUNGS the line goes up toward FULL/);
  // the line turns (up, down, up): no "from EMPTY toward FULL" for the whole of it, and nothing for the stretch that turns
  const turns = chart([
    { name: 'LEGS', at: 0.2 },
    { name: 'LUNGS', at: 0.9 },
  ]);
  turns.lines = [
    {
      points: [
        [0, 0],
        [0.4, 0.8],
        [0.6, 0.2],
        [1, 1],
      ],
    },
  ];
  const t = chartSentences(turns).join('\n');
  assert.doesNotMatch(t, /goes from EMPTY toward FULL|goes up toward|goes down toward/);
  assert.match(t, /LUNGS is nearer HIGH than LEGS is/);
  assert.equal(directionOf(turns.lines[0]), null);
});

await test('the recorded wrong plans: the judge contradicts them, two places are swapped, and the swapped chart says the right thing', () => {
  const checks = judge(WRONG, { 1: 'false', 2: 'false', 3: 'true' });
  assert.equal(checks.filter((q) => q.verdict === 'false').length, 2);
  const r = settleChart(WRONG, checks);
  assert.equal(r.action, 'swap');
  assert.deepEqual(r.chart.x?.places, RIGHT.x?.places);
  assert.deepEqual(
    r.chart.x?.places?.map((q) => q.name),
    ['LUNGS', 'LEGS'],
  );
  assert.match(
    contradiction(9, WRONG, checks),
    /shot 9's chart.*LEGS is nearer HIGH than LUNGS is.*is false.*"LUNGS" at 0\.75 and "LEGS" at 0\.25 is the right order/s,
  );
});

await test('a swap is never offered for a declaration that was already called false', () => {
  const checks = judge(WRONG, { 1: 'false', 2: 'false', 3: 'true' });
  const swapped = swappedPlaces(WRONG) as Chart;
  assert.equal(settleChart(WRONG, checks, new Set()).action, 'swap');
  assert.equal(settleChart(WRONG, checks, new Set([JSON.stringify(swapped)])).action, 'drop');
});

await test('the recorded right plan (cut 3) is kept as it is', () => {
  const r = settleChart(RIGHT, judge(RIGHT, { 1: 'true', 2: 'true', 3: 'true' }));
  assert.equal(r.action, 'keep');
  assert.deepEqual(r.chart, RIGHT);
});

await test('a verdict needs a quote that is really in the lines or the facts: without one the chart is not moved', () => {
  const made = judge(WRONG, { 1: 'false', 2: 'false' }, 'a sentence nobody wrote anywhere');
  assert.deepEqual(
    made.map((q) => q.verdict),
    ['unknown', 'unknown', 'unknown', 'unknown'], // the places, the height, the curve and the dot
  );
  assert.equal(settleChart(WRONG, made).action, 'keep');
  assert.equal(judge(WRONG, { 1: 'false' }, 'high')[0]?.verdict, 'unknown'); // too short to be a quote
  assert.deepEqual(
    readVerdicts('nonsense', chartClaims(WRONG), src).map((q) => q.verdict),
    ['unknown', 'unknown', 'unknown', 'unknown'],
  );
});

await test('a verdict may be a boolean, in any case, with spaces; a quote may carry its line number', () => {
  const claims = chartClaims(WRONG);
  const q = 'the partial pressure of oxygen is typically high';
  const read = (verdict: unknown, quote: string) =>
    readVerdicts({ checks: [{ n: 1, verdict, quote }] }, claims.slice(0, 1), src)[0];
  assert.equal(read(true, q)?.verdict, 'true');
  assert.equal(read(false, q)?.verdict, 'false');
  assert.equal(read(' FALSE ', q)?.verdict, 'false');
  assert.equal(read('True', q)?.verdict, 'true');
  assert.equal(read('false', `Line 1: ${q}`)?.verdict, 'false');
  const quoted = read('false', `(line 1) ${LINES[0] ?? ''}`);
  assert.equal(quoted?.verdict, 'false');
  assert.equal(read('false', `Line 1: ${LINES[0] ?? ''}`)?.verdict, 'false');
  assert.equal(read('false', `line 12: "${q}"`)?.verdict, 'false');
  assert.equal(read('maybe', q)?.verdict, 'unknown');
});

await test('a wrong curve, three places or one place with a false sentence take the chart out; no places leaves only the curve', () => {
  const three = chart([
    { name: 'LUNGS', at: 0.2 },
    { name: 'BLOOD', at: 0.5 },
    { name: 'LEGS', at: 0.8 },
  ]);
  assert.equal(chartClaims(three).filter((q) => q.kind === 'x').length, 2);
  assert.equal(settleChart(three, judge(three, { 1: 'false', 2: 'false' })).action, 'drop');
  assert.equal(swappedPlaces(three), null);
  // the places are right but the curve goes the wrong way: nothing to swap
  assert.equal(settleChart(RIGHT, judge(RIGHT, { 1: 'true', 3: 'false' })).action, 'drop');
  // the places' order is wrong and so is the curve: the swap is tried (and judged by the caller), nothing is decided here
  assert.equal(settleChart(WRONG, judge(WRONG, { 1: 'false', 3: 'false' })).action, 'swap');
  const one = chart([{ name: 'LUNGS', at: 0.75 }]);
  assert.deepEqual(
    chartClaims(one).map((q) => q.kind),
    ['curve'],
  );
  assert.equal(settleChart(one, judge(one, { 1: 'false' })).action, 'drop');
  const none = chart([]);
  assert.deepEqual(
    chartClaims(none).map((q) => q.kind),
    ['curve'],
  );
  assert.equal(settleChart(none, judge(none, { 1: 'true' })).action, 'keep');
});

await test("a chart judged right is kept only while the shot's lines and the facts are the same", () => {
  const key = chartKey(LINES, FACTS);
  const saved = { shot: 0, key, chart: RIGHT };
  const shots = [{ lines: LINES.map((text) => ({ text })) }];
  assert.deepEqual(keptChart(saved, shots, FACTS), saved);
  assert.equal(keptChart(saved, [{ lines: [{ text: 'A different line.' }] }], FACTS), null);
  assert.equal(keptChart(saved, shots, [...FACTS, 'A new fact.']), null);
  assert.equal(keptChart(null, shots, FACTS), null);
  assert.equal(keptChart({ ...saved, shot: 4 }, shots, FACTS), null);
});

await test("a director's correction replaces the places, names and dot it names and nothing else", () => {
  const next = applyChartNote(WRONG, {
    x: {
      places: [
        { name: 'LUNGS', at: 0.75 },
        { name: 'LEGS', at: 0.25 },
      ],
    },
    dot: 'haemoglobin',
  });
  assert.deepEqual(next?.x?.places, RIGHT.x?.places);
  assert.equal(next?.x?.name, 'OXYGEN PRESSURE');
  assert.equal(next.dot, 'haemoglobin');
  assert.deepEqual(next.lines, WRONG.lines);
  assert.equal(applyChartNote(WRONG, 'nonsense'), null);
});

await test('the dot is named for the subject, not for what it carries', () => {
  const p = { subject: { name: 'haemoglobin' }, shots: [{ chart: structuredClone(WRONG) }, {}] };
  assert.match(
    repairCharts(p).join('\n'),
    /the dot's legend was "the oxygen", now the subject "haemoglobin"/,
  );
  assert.equal((p.shots[0]?.chart as Chart).dot, 'haemoglobin');
  assert.deepEqual(repairCharts(p), []);
  const long = {
    subject: { name: 'the whole of a kettle handle' },
    shots: [{ chart: structuredClone(WRONG) }, {}],
  };
  repairCharts(long);
  assert.equal((long.shots[0]?.chart as Chart).dot, 'the oxygen');
});

await test('a chart is judged right only when the order of its places was confirmed: the curve alone stays true when they are swapped', () => {
  const claims = chartClaims(WRONG);
  const right = (...verdicts: ('true' | 'false' | 'unknown')[]) =>
    judgedRight(claims.map((q, i) => ({ n: i + 1, kind: q.kind, sentence: q.text, verdict: verdicts[i] ?? 'unknown', quote: '', say: '' }))); // prettier-ignore
  assert.deepEqual(
    claims.map((q) => q.kind),
    ['x', 'y', 'curve', 'dot'],
  );
  assert.equal(right('unknown', 'unknown', 'true'), false);
  assert.equal(right('true', 'unknown', 'true'), true);
  assert.equal(right('true', 'false', 'true'), false);
  // without places the curve is all the chart says
  const curve = claims.filter((q) => q.kind === 'curve');
  assert.equal(judgedRight(curve.map((q) => ({ n: 1, kind: q.kind, sentence: q.text, verdict: 'true', quote: '', say: '' }))), true); // prettier-ignore
});

// cutroom-v2 #176: run 20261214-173809 shot 9. The shot says that more carbon dioxide makes haemoglobin let go of oxygen, and the dot
// climbed from EMPTY to FULL. The dot's move is put in words by code from the places, the line and the axis ends.
const SHOT9 = {
  x: {
    name: 'OXYGEN PRESSURE',
    low: 'NONE',
    high: 'FULL',
    places: [
      { name: 'NONE', at: 0.1 },
      { name: 'FULL', at: 0.9 },
    ],
  },
  y: { name: 'HOW FULL', low: 'EMPTY', high: 'FULL' },
  lines: [{ name: '', shape: 's-curve', mid: 0.5 }],
  dot: 'haemoglobin',
} satisfies Chart;
const SHOT9_LINES = [
  'This curve shows oxygen filling haemoglobin. More carbon dioxide makes it release oxygen more easily.',
];

await test("chart #176: the dot's move is told in words, from the places, the line and the axis ends", () => {
  assert.deepEqual(dotMove(SHOT9), {
    dot: 'haemoglobin',
    Y: 'HOW FULL',
    from: 'NONE',
    to: 'FULL',
    start: 'EMPTY',
    end: 'FULL',
  });
  const dot = chartClaims(SHOT9).find((q) => q.kind === 'dot');
  assert.match(
    dot?.text ?? '',
    /the dot \(haemoglobin\) starts at NONE, where HOW FULL is EMPTY, and ends at FULL, where HOW FULL is FULL\./,
  );
  // another chart tells its own values: a falling line over two places, and a middle height
  const fall = {
    ...SHOT9,
    y: { name: 'SPEED', low: 'SLOW', high: 'FAST' },
    lines: [{ shape: 'fall' }],
    dot: 'the car',
  };
  assert.match(
    chartClaims(fall).find((q) => q.kind === 'dot')?.text ?? '',
    /starts at NONE, where SPEED is FAST, and ends at FULL, where SPEED is SLOW\./,
  );
  // no dot, one place, two lines, or no change in height: nothing to say about a move
  assert.equal(dotMove({ ...SHOT9, dot: '' }), null);
  assert.equal(dotMove({ ...SHOT9, x: { ...SHOT9.x, places: [{ name: 'A', at: 0.5 }] } }), null);
  assert.equal(dotMove({ ...SHOT9, lines: [{ shape: 'rise' }, { shape: 'fall' }] }), null);
  assert.equal(
    dotMove({
      ...SHOT9,
      lines: [
        {
          points: [
            [0, 0.5],
            [1, 0.5],
          ],
        },
      ],
    }),
    null,
  );
});

await test("chart #176: the judge gets the shot's own lines, and a no about where the dot ends is a false verdict that drops the chart", () => {
  const { claims, user } = judgeInput(SHOT9, {
    lines: SHOT9_LINES,
    facts: FACTS,
    shot: SHOT9_LINES,
  });
  assert.match(
    user,
    /THIS SHOT'S OWN LINES[^\n]*\n- This curve shows oxygen filling haemoglobin\./,
  );
  assert.ok(claims.some((q) => q.kind === 'dot'));
  assert.doesNotMatch(judgeInput(SHOT9, { lines: SHOT9_LINES, facts: FACTS }).user, /OWN LINES/);
  const quote = 'More carbon dioxide makes it release oxygen more easily';
  const checks = readVerdicts(
    {
      checks: claims.map((q, i) => ({
        n: i + 1,
        verdict: q.kind === 'dot' ? 'false' : 'true',
        quote,
        say: 'it ends EMPTY',
      })),
    },
    claims,
    { lines: SHOT9_LINES, facts: FACTS },
  );
  assert.equal(judgedRight(checks), false);
  const settled = settleChart(SHOT9, checks);
  assert.equal(settled.action, 'drop'); // a false dot is no order of places to swap
  assert.match(
    contradiction(9, SHOT9, checks),
    /the dot \(haemoglobin\) starts at NONE.* is false: it ends EMPTY/,
  );
});

await test('chart #176: a judge answered twice in a form nobody can read drops the chart like a false one', () => {
  const none = Object.assign(readVerdicts({}, chartClaims(SHOT9), src), { unreadable: true });
  assert.equal(settleChart(SHOT9, none).action, 'drop');
  assert.match(contradiction(9, SHOT9, none), /could not be checked against the script/);
});

// #176: the simple form is made by code and read as plain English for the axes of every recorded chart; its one question is about the line
await test('chart #176: the simple chart has code-made marks and no sentence; the model words are only candidates, and only the ones judged true are used', async () => {
  const { readFile } = await import('node:fs/promises');
  const planned = JSON.parse(await readFile(new URL('./fixtures/chart-run/plan.json', import.meta.url), 'utf8')) as { shots: { chart?: Chart }[] }; // prettier-ignore
  const charts = [SHOT9, WRONG, RIGHT, ...planned.shots.flatMap((s) => (s.chart ? [s.chart] : []))];
  for (const c of charts) {
    const s = simpleChart(c, false) as unknown as {
      simple: { says: string; marks: { at: number; label: string }[] };
    };
    assert.ok(s, JSON.stringify(c.x));
    const { x } = c;
    // no "goes from ... to ..." sentence anywhere, and no sentence at all without the model's
    assert.equal(s.simple.says, '');
    // the marks use the axis's own end words with what the line reads there (the word once where both are the same)
    const [m0, m1] = s.simple.marks.map((m) => m.label);
    assert.ok(m0?.startsWith(String(x?.low).toUpperCase()), m0);
    assert.ok(m1?.startsWith(String(x?.high).toUpperCase()), m1);
    assert.ok(!/LITTLE|LOTS OF/.test(`${m0 ?? ''}${m1 ?? ''}`));
    assert.deepEqual(
      s.simple.marks.map((m) => m.at),
      [0.05, 0.95],
    );
    assert.ok(!JSON.stringify(s).includes(' GOES FROM '));
    // one question, about the line alone: no places, no dot, no second claim
    assert.deepEqual(
      chartClaims(s).map((q) => q.kind),
      ['curve'],
    );
    const turned = flippedSimple(s) as unknown as {
      simple: { marks: { label: string }[] };
    };
    assert.notDeepEqual(
      turned.simple.marks.map((m) => m.label),
      s.simple.marks.map((m) => m.label),
    );
  }
  // with the model's words: three more claims, told the way the line goes, and each used only when judged true
  const own = {
    ...RIGHT,
    means: 'the more oxygen around, the fuller it gets.',
    marks: ['LITTLE OXYGEN: NEARLY EMPTY', 'LOTS OF OXYGEN: NEARLY FULL'],
  } as Chart;
  const withWords = simpleChart(own) as unknown as {
    simple: { says: string; candidate?: unknown };
  };
  assert.ok(withWords.simple.candidate);
  assert.equal(withWords.simple.says, '');
  const claims = chartClaims(withWords);
  assert.deepEqual(claims.map((q) => q.kind), ['curve', 'means', 'mark', 'mark']); // prettier-ignore
  assert.match(claims[1]?.text ?? '', /the line goes (up toward|down toward) /);
  const v = (...k: ('true' | 'false')[]) => claims.map((q, n) => ({ ...q, verdict: k[n] ?? 'true' })) as never; // prettier-ignore
  const used = (k: ('true' | 'false')[]) => useTexts(withWords, v(...k)) as unknown as { chart: { simple: { says: string; marks: { label: string }[]; candidate?: unknown } }; means: boolean; marks: boolean }; // prettier-ignore
  const all = used(['true', 'true', 'true', 'true']);
  assert.equal(all.chart.simple.says, 'The more oxygen around, the fuller it gets.');
  assert.deepEqual(all.chart.simple.marks.map((m) => m.label), ['LITTLE OXYGEN: NEARLY EMPTY', 'LOTS OF OXYGEN: NEARLY FULL']); // prettier-ignore
  assert.equal(all.chart.simple.candidate, undefined);
  const noSentence = used(['true', 'false', 'true', 'true']);
  assert.equal(noSentence.chart.simple.says, '');
  assert.equal(noSentence.marks, true);
  const oneMark = used(['true', 'true', 'true', 'false']); // the marks only come together
  assert.equal(oneMark.chart.simple.says.length > 0, true);
  assert.match(oneMark.chart.simple.marks[0]?.label ?? '', /^[A-Z]+: [A-Z ]+$/);
  assert.equal(oneMark.marks, false);
  // too long, or not two: no candidate at all
  assert.equal(simpleTexts({ ...own, means: 'one two three four five six seven eight nine ten eleven twelve thirteen' }), null); // prettier-ignore
  assert.equal(simpleTexts({ ...own, marks: ['ONE'] }), null);
  // no one clear way: a hump, two lines, no line given as a shape: no simple chart
  assert.equal(simpleChart({ ...SHOT9, lines: [{ shape: 'hump' }] }), null);
  assert.equal(simpleChart({ ...SHOT9, lines: [{ shape: 'rise' }, { shape: 'fall' }] }), null);
});

// #176 review round: the code-made marks use the axis's own end words and only what the line really reads there
await test('chart #176: the marks are the axis ends with what the line reads at 0.05 and 0.95, never an end word that is not the axis', () => {
  const mk = (x: string[], y: string[], line: object) =>
    (
      simpleChart({
        x: { name: 'X', low: x[0], high: x[1] },
        y: { name: 'Y', low: y[0], high: y[1] },
        lines: [line],
      }) as unknown as { simple: { marks: { label: string }[] } }
    ).simple.marks.map((m) => m.label);
  assert.deepEqual(mk(['START', 'LATER'], ['COLD', 'HOT'], { shape: 'dies-away' }), ['START: HOT', 'LATER: COLD']); // prettier-ignore
  assert.deepEqual(mk(['NEAR', 'FAR'], ['DIM', 'BRIGHT'], { shape: 'fall' }), ['NEAR: BRIGHT', 'FAR: DIM']); // prettier-ignore
  assert.deepEqual(mk(['HIGH', 'LOW'], ['EMPTY', 'FULL'], { shape: 'fall' }), ['HIGH: FULL', 'LOW: EMPTY']); // prettier-ignore
  // a point part way up reads IN BETWEEN, not an end word
  assert.deepEqual(mk(['LOW', 'HIGH'], ['EMPTY', 'FULL'], { points: [[0, 0.6], [0.5, 0.75], [1, 0.95]] }), ['LOW: IN BETWEEN', 'HIGH: FULL']); // prettier-ignore
  // both words the same: printed once
  assert.deepEqual(mk(['NONE', 'FULL'], ['EMPTY', 'FULL'], { shape: 's-curve', mid: 0.5 }), ['NONE: EMPTY', 'FULL']); // prettier-ignore
});

await test('chart #176: the judge is told the same height words, and a shape note on a simple chart leaves no old marks or sentence', () => {
  const c = simpleChart({ ...RIGHT, means: 'The more oxygen, the fuller.', marks: ['LITTLE OXYGEN: EMPTY', 'LOTS OF OXYGEN: FULL'] }) as Chart; // prettier-ignore
  const marks = chartClaims(c).filter((q) => q.kind === 'mark');
  assert.equal(marks.length, 2);
  assert.match(marks[0]?.text ?? '', /where the line reads \S+ on /);
  const turned = applyChartNote(c, { lines: [{ shape: 'fall' }] }) as unknown as { simple: { says: string; marks: { label: string }[]; candidate?: unknown } }; // prettier-ignore
  assert.equal(turned.simple.says, '');
  assert.equal(turned.simple.candidate, undefined);
  assert.notDeepEqual(turned.simple.marks.map((m) => m.label), (c as unknown as { simple: { marks: { label: string }[] } }).simple.marks.map((m) => m.label)); // prettier-ignore
  assert.ok(turned.simple.marks.every((m) => !/LITTLE|LOTS OF/.test(m.label)));
});

await test('chart #176: the saved judgement key has a version, so an answer saved for the older questions does not count', () => {
  // the key as it was before the version word: a hash of the shot's lines and the facts
  let h = 5381;
  for (const ch of 'a line a fact') h = ((h << 5) + h + ch.charCodeAt(0)) | 0;
  const old = String(h >>> 0);
  assert.notEqual(chartKey(['a line'], ['a fact']), old);
});

// D32 (#193): the curve code drew settles what its shape is, and nothing else
await test('only a fact error that says nothing but "not S-shaped" about an S-shaped curve is false', () => {
  const S = { x: { name: 'OXYGEN PRESSURE', low: 'LOW', high: 'HIGH' }, y: { name: 'OXYGEN FULLNESS', low: 'LOW', high: 'FULL' }, lines: [{ shape: 's-curve', mid: 0.5 }] }; // prettier-ignore
  const shaped = (line: object) => drawnShape({ ...S, lines: [line] })?.shape;
  assert.equal(shaped({ shape: 's-curve', mid: 0.5 }), 's-curve');
  assert.equal(shaped({ points: [[0, 0], [0.2, 0.05], [0.5, 0.5], [0.8, 0.95], [1, 1]] }), 's-curve'); // prettier-ignore
  // an s-curve whose middle is far to one side does not level off (or start flat) on the card, whatever it is called
  for (const line of [
    { shape: 's-curve', mid: 0.9 },
    { shape: 'rise' },
    { shape: 'levels-off' },
    { shape: 'speeds-up' },
    { shape: 'hump' },
  ])
    // prettier-ignore
    assert.equal(shaped(line), undefined, JSON.stringify(line));

  // run 20261215-184642, cut 4: the one fact error that refused it
  const real =
    "shot 8, 2.58-11.87 s: the chart declares that the line runs from LOW to FULL as oxygen pressure rises from LOW to HIGH, but the drawn curve rises smoothly from the origin and lacks the reference's sigmoidal shape with a steep middle and flattening upper plateau; true: the oxygen-haemoglobin dissociation curve is sigmoidal, and the active-tissue condition is represented by a right-shifted curve with reduced affinity.";
  assert.equal(falseShapeError(real, S), true);
  assert.equal(falseShapeError(real, { ...S, lines: [{ shape: 'rise' }] }), false, 'it is right');
  assert.equal(falseShapeError(real, undefined), false, 'no chart was declared');
  for (const kept of [
    // cut 2 of the same run: the shape, and a label that reads wrongly
    "shot 8, 8.18-8.98 s: the plotted curve is a plain rising ramp that never shows the sigmoidal shape, and the 'LOW' label at the top-left sits beside the vertical axis where it reads as the high end; true: the curve must be sigmoidal",
    // cut 3: no second curve
    'shot 8, 8.18 s: the picture shows a single S-curve with no second curve shifted to the right; true: the tissue curve sits to the right of the lung curve',
    'shot 8, 3 s: the curve is not S-shaped and the unit is wrong; true: the curve is S-shaped, in mmHg',
    'shot 8, 3 s: the curve is S-shaped, not a plain rise; true: the curve of myoglobin is hyperbolic, not sigmoidal',
    'shot 8, 3 s: the S-shaped curve rises; true: the sigmoidal curve falls',
    'shot 8, 3 s: the curve is S-shaped; true: the curve is S-shaped',
    'shot 8, 3 s: the line says the curve is not S-shaped in the lungs; true: it is S-shaped',
    'shot 8: the curve lacks an S-shape',
    // true or mixed ones the first version of the rule dropped (the review of #194)
    'shot 8, 3 s: the S-shaped curve is missing from the chart; true: the curve is sigmoidal',
    'shot 8, 3 s: the chart shows no S-shaped curve; true: the curve is sigmoidal',
    'shot 8, 3 s: the chart shows only one S-shaped curve, not the expected form; true: two sigmoidal curves, one for the lungs and one for the muscles',
    'shot 8, 3 s: the S-shaped curve has OXYGEN FULLNESS at the bottom and not OXYGEN PRESSURE; true: the sigmoidal curve has oxygen pressure at the bottom',
    'shot 8, 3 s: the S-shaped curve falls from FULL to LOW instead of rising; true: the sigmoidal curve rises',
    'shot 8, 3 s: the curve is not S-shaped; true: the curve is sigmoidal, and the bottom axis is in kPa, not mmHg',
    'shot 8, 3 s: the curve is not S-shaped; true: the curve is sigmoidal. Also the dot ends at LUNGS; true: it ends at LEGS',
    ...['falling', 'second tissue', 'right-shifted tissue', 'other'].map((w) => `shot 8, 3 s: the curve is not S-shaped; true: the ${w} curve is sigmoidal`), // prettier-ignore
    'shot 8, 3 s, EMPTY label at the top of the axis: the curve is not S-shaped; true: the curve is sigmoidal',
    ...['8 and 2', '8, shot 2', '8, 3 s and shot 2, 4 s', '8, 2.5 s; shot 2, 1 s', '8 / 2', '8 to 2', '8 (and 2)', '8, 2'].map((n) => `shot ${n}: the curve is not S-shaped; true: the curve is sigmoidal`), // prettier-ignore
  ])
    assert.equal(falseShapeError(kept, S), false, kept);

  for (const dropped of [
    'shot 8, 3 s: the curve is not S-shaped; true: the curve is sigmoidal',
    'Shot 8, 2.6-9 s: the plotted line rises steadily and never shows the expected S-shape; true: the oxygen dissociation curve must be S-shaped with a flat start and a steep middle.',
  ])
    assert.equal(falseShapeError(dropped, S), true, dropped);

  const falling = { ...S, lines: [{ points: [[0, 1], [0.2, 0.95], [0.5, 0.5], [0.8, 0.05], [1, 0]] }] }; // prettier-ignore
  assert.equal(drawnShape(falling), null);
  assert.equal(sameShape([{ shape: 's-curve' }], falling), false, 'the named one rises');
  assert.equal(sameShape([{ shape: 's-curve' }], S), true);
  for (const other of [[{ shape: 'levels-off' }], [{ shape: 's-curve', mid: 0.2 }], [], undefined])
    assert.equal(sameShape(other, S), false, JSON.stringify(other));
});
