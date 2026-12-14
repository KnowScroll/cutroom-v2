import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyChartNote,
  chartClaims,
  chartKey,
  chartSentences,
  contradiction,
  keptChart,
  readVerdicts,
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
  assert.match(s[0] ?? '', /^On the chart, LUNGS has less OXYGEN PRESSURE than LEGS \(/);
  assert.match(s.join('\n'), /LUNGS shows less SATURATION than LEGS/);
  assert.match(s.join('\n'), /more OXYGEN PRESSURE goes with more SATURATION/);
  assert.match(
    chartSentences(RIGHT)[0] ?? '',
    /^On the chart, LEGS has less OXYGEN PRESSURE than LUNGS/,
  );
  assert.match(
    chartSentences(chart([], 'fall')).join('\n'),
    /more OXYGEN PRESSURE goes with less SATURATION/,
  );
  assert.match(
    chartSentences(chart([], 'hump')).join('\n'),
    /SATURATION first rises and then falls as OXYGEN PRESSURE grows/,
  );
  assert.deepEqual(chartSentences(undefined), []);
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
    /shot 9's chart.*LUNGS has less OXYGEN PRESSURE than LEGS.*is false.*"LUNGS" at 0\.75 and "LEGS" at 0\.25 is the right order/s,
  );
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
    ['unknown', 'unknown', 'unknown'],
  );
  assert.equal(settleChart(WRONG, made).action, 'keep');
  assert.equal(judge(WRONG, { 1: 'false' }, 'high')[0]?.verdict, 'unknown'); // too short to be a quote
  assert.deepEqual(
    readVerdicts('nonsense', chartClaims(WRONG), src).map((q) => q.verdict),
    ['unknown', 'unknown', 'unknown'],
  );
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
  // the places' order is wrong and so is the curve
  assert.equal(settleChart(WRONG, judge(WRONG, { 1: 'false', 3: 'false' })).action, 'drop');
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
