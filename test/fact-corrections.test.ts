// Fix rounds pass the review's fact errors to the shots (#113). The files in fixtures/fact-run are job 3's recorded
// review-2.json and the work plan.json of the "reading a star by colour and brightness" run: its fact error named shot 7
// and the true values, but notes-3 held only layout notes, so shot 7 was coded with invented values again.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { previousShotShows } from '../engine/plan_checks.mjs';
import { addFactErrors } from '../src/job.ts';
import { Review } from '../src/record.ts';

const dir = path.join(import.meta.dirname, 'fixtures', 'fact-run');
const review = Review.parse(JSON.parse(await readFile(path.join(dir, 'review-2.json'), 'utf8')));
const plan = JSON.parse(await readFile(path.join(dir, 'plan.json'), 'utf8')) as Parameters<
  typeof addFactErrors
>[2] & { shots: { idea: string; demo: { end: string } }[] };

await test("the next round's notes for shot 7 carry the true values of the fact error", () => {
  const out = addFactErrors(review.notes, review.fact_errors ?? [], plan);
  const note = out.notes.shots?.['7'] ?? '';
  assert.match(note, /SUPERGIANT 30,000 K, 100,000 L SUN, 20 M SUN/);
  assert.match(note, /RED GIANT 4,000 K, 100 L SUN, 1\.5 M SUN/);
  assert.match(note, /WHITE DWARF 25,000 K, 0\.01 L SUN, 0\.6 M SUN/);
  // the layout note of the same review is still there, and the other shots' notes are untouched
  assert.ok(note.startsWith(review.notes.shots?.['7'] ?? 'missing'));
  assert.equal(out.notes.shots?.['6'], review.notes.shots?.['6']);
  assert.deepEqual(out.unrouted, []);
  // the notes file keeps its shape (design 4.1): the same three keys, shots still a map of strings
  assert.deepEqual(Object.keys(out.notes).sort(), ['assets', 'lines', 'shots']);
});

await test('a fact error naming no shot goes to the shots that mention its subject', () => {
  const out = addFactErrors(
    {},
    ['the SUPERGIANT is shown at 5,000 K; true: a supergiant is 30,000 K'],
    plan,
  );
  const keys = Object.keys(out.notes.shots ?? {});
  assert.ok(keys.includes('6'), `shot 6 names the supergiant box: ${keys.join(',')}`);
  assert.ok(!keys.includes('1'), 'the opening chart shot never says supergiant');
  for (const k of keys) assert.match(out.notes.shots?.[k] ?? '', /30,000 K/);
});

await test('a fact error naming no shot and matching none is reported, not dropped in silence', () => {
  const out = addFactErrors({}, ['penguins swim; true: penguins fly'], plan);
  assert.deepEqual(out.notes.shots, {});
  assert.deepEqual(out.unrouted, ['penguins swim; true: penguins fly']);
});

await test('an error naming several shots, or a shot that does not exist', () => {
  const out = addFactErrors(
    {},
    ['shots 2 and 4: wrong; true: right', 'shot 99: wrong; true: right'],
    plan,
  );
  assert.deepEqual(Object.keys(out.notes.shots ?? {}).sort(), ['2', '4']);
});

await test('shot 7 is told what shot 6 shows at the cut, with its real values', () => {
  const text = previousShotShows(plan.shots[5]);
  assert.match(
    text,
    /SUPERGIANT shows TEMPERATURE 30,000 K, LUMINOSITY 100,000 L SUN, MASS 20 M SUN/,
  );
  assert.match(text, /WHITE DWARF shows TEMPERATURE 25,000 K/);
  assert.match(text, /Three fully populated boxes/);
  assert.equal(previousShotShows(undefined), '');
  assert.equal(previousShotShows({}), '');
});
