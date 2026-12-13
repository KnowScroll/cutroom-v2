// cutroom-v2 #143: the must-stay list of the "draw it simpler" request comes from the shot's own data and never invites dropping what a
// check demands. The carry and the hero ranges are the recorded ones of the haemoglobin run (fixtures/centre-vs-carry/shot4.json).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { carried, centreFirstNote, mustStay } from '../engine/plan_checks.mjs';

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

await test('3D and low-poly reels keep the plain retry text', () => {
  assert.equal(mustStay({ ...base, d3: true }), null);
});
