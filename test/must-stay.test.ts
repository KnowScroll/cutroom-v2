// cutroom-v2 #143: the must-stay list of the "draw it simpler" request comes from the shot's own data and never invites dropping what a
// check demands. The carry and the hero ranges are the recorded ones of the haemoglobin run (fixtures/centre-vs-carry/shot4.json).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { carried, centreFirstNote, mustStay, shotChecks } from '../engine/plan_checks.mjs';

const rec = JSON.parse(
  fs.readFileSync(
    path.join(import.meta.dirname, 'fixtures', 'centre-vs-carry', 'shot4.json'),
    'utf8',
  ),
) as { dur: number; carry: { thing: string }[] };
const hero = 'haemoglobin_molecule';
const ck = { 'hero width': '0.5 - 0.8', 'hero centre y': '850 - 1000', 'acting beat': '2' };
const carryNote = `. ${centreFirstNote(rec.dur, 0, [850, 1000]).text}`;
const shot = {
  cue: { word: 'S', show: 'The curve draws itself.' },
  uses: [hero],
  carry: rec.carry,
  demo: { start: 'an empty axis', end: 'the finished S curve' },
};
const prev = {
  carry: [{ label: 'O2', x: 540, y: 250 }],
};
const base = { s: shot, i: 3, prev, hero, ck, carryNote, carried, speakers: ['narrator'] };
const lines = (o: object = {}): string[] => mustStay({ ...base, ...o }) ?? [];

await test('the hero line carries its ranges, and centre first, carry last, when the carry is outside the band', () => {
  const out = lines();
  const h = out.find((l) => l.startsWith(`the hero "${hero}"`)) ?? '';
  assert.ok(h.includes('width 0.5 - 0.8 of the frame, centre y 850 - 1000 px'), h);
  assert.ok(h.includes('centre it first, carry it last'), h);
  const last = out.find((l) => l.startsWith('in the LAST frame')) ?? '';
  assert.ok(
    last.includes('centred in the band first') &&
      last.includes('move it to the carried place last'),
    last,
  );
  assert.ok(last.includes("'haemoglobin_molecule', 850, 500, 0.28"), last);
  const first = out.find((l) => l.startsWith('in the FIRST frame')) ?? '';
  assert.ok(first.includes('the label "O2" centred at x 540, y 250'), first);
  const demo = out.find((l) => l.startsWith('the demonstration')) ?? '';
  assert.ok(demo.includes('the carried places win'), demo);
  assert.ok(out.some((l) => l.startsWith("the hero's acting")));
  assert.ok(!out.some((l) => l.includes('still shot')), 'no invented check');
  assert.ok(!out.some((l) => l.includes('as any error above says')));
});

await test('no hero line when the storyboard does not use the hero; no acting line for a scenery hero', () => {
  const none = lines({ s: { ...shot, uses: ['other'] } });
  assert.ok(!none.some((l) => l.startsWith('the hero')));
  assert.ok(!none.some((l) => l.startsWith("the hero's acting")));
  const scenery = lines({ scenery: [hero] });
  assert.ok(scenery.some((l) => l.startsWith(`the hero "${hero}"`)));
  assert.ok(!scenery.some((l) => l.startsWith("the hero's acting")));
});

await test('a template without hero ranges gets the plain size line; the opening, a redraw and a documentary pin add theirs', () => {
  const plain = lines({ ck: {}, carryNote: '' });
  assert.ok(
    plain.some(
      (l) => l.includes('span at least a quarter of the frame width') && l.startsWith('the hero'),
    ),
  );
  assert.ok(!plain.some((l) => l.includes('centre it first')));
  const open = lines({ i: 0, notes: 'make it bigger', mine: [['photo', 'p1']] });
  assert.ok(open.some((l) => l.startsWith('the subject on screen from the first words')));
  assert.ok(open.some((l) => l.startsWith("what the director's note")));
  assert.ok(open.some((l) => l.includes('photo "p1" drawn with h.photo')));
  assert.ok(!lines().some((l) => l.startsWith('the subject on screen from the first words')));
});

// cutroom-v2 #141: a template with declared charts, boards and the engine's journey strip
const explained = {
  'hero width': '0.5 - 0.85',
  'hero centre y': '900 - 1060',
  'chart hero width': '0.35 - 0.6',
  'chart hero centre y': '1080 - 1200',
  'close hero width': '0.9 - 1.9',
  journey: 'strip',
  charts: 'explained',
};
const still = { cue: shot.cue, uses: [hero], demo: shot.demo };
const asked = (
  more: { beat?: string; chart?: object; view?: string },
  o: object = {},
): string[] => {
  const s = { ...still, ...more };
  return lines({ s, prev: undefined, carryNote: '', ck: shotChecks(explained, s), ...o });
};

await test('the hero of a chart shot and of a close view is asked for at the size that shot is judged at', () => {
  const size = (more: Parameters<typeof asked>[0]) =>
    asked(more).find((l) => l.startsWith(`the hero "${hero}"`)) ?? '';
  assert.match(size({ view: 'wide' }), /width 0.5 - 0.85 of the frame, centre y 900 - 1060 px/);
  const chart = { x: {}, y: {}, lines: [] };
  assert.match(size({ chart }), /width 0.35 - 0.6 of the frame, centre y 1080 - 1200 px/);
  assert.match(size({ view: 'close' }), /width 0.9 - 1.9 of the frame\)/);
});

await test('a declared chart stays whole with its call and its order', () => {
  const chart = asked({ chart: { x: {}, y: {}, lines: [] } }).filter((l) => l.includes('h.chart'));
  assert.equal(chart.length, 1);
  assert.match(String(chart[0]), /the declared chart whole.*one axis.*the other axis.*the curve.*dot moves once.*nothing drawn on the card/); // prettier-ignore
  assert.ok(!asked({}).some((l) => l.includes('h.chart')));
});

await test('the top stays free only while the strip is on', () => {
  const free = /nothing but the background above y 320/;
  assert.ok(asked({}, { strip: true }).some((l) => free.test(l)));
  assert.ok(!asked({}).some((l) => free.test(l)));
});

await test('the question and the answer stay on their board, in no other beat and no other template', () => {
  const board = (beat: string, o: object = {}) =>
    asked({ beat }, o).filter((l) => l.includes('h.board'));
  assert.match(board('question').join(), /^the question on h.board, from the first frame$/);
  assert.match(board('answer').join(), /^the answer on h.board/);
  assert.deepEqual(board('show'), []);
  assert.deepEqual(board('question', { ck }), []);
});

await test('3D and low-poly reels keep a short list: the cue word and the director note', () => {
  assert.deepEqual(mustStay({ ...base, d3: true }), [
    `the change on the cue word "S" (h.cue("S")): The curve draws itself, settled at least 0.8 s before the shot ends`,
  ]);
  assert.equal(mustStay({ ...base, s: { uses: [hero] }, d3: true }), null);
});

await test('#176: a simple chart is asked for as a still picture, never as a moving dot', () => {
  const ex = { ...ck, charts: 'explained' };
  const moving = lines({
    ck: ex,
    s: { ...shot, chart: { x: {}, y: {}, lines: [], dot: 'the disc' } },
  }).join('\n');
  assert.match(moving, /the declared chart whole/);
  const still = lines({
    ck: ex,
    s: { ...shot, chart: { x: {}, y: {}, lines: [], simple: { marks: [], says: '' } } },
  }).join('\n');
  assert.match(still, /the simple chart, a still picture/);
  assert.doesNotMatch(still, /the dot moves once/);
});
