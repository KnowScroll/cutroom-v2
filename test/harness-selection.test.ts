// Job 5 of KnowScroll#906, replayed from its recorded files (fixtures/job5, no media; cutroom-v2#122): the cut chosen,
// the shots a fix round must note, the line notes that repeat the current lines, and the fact error that restates itself.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { addBlockingShots, bestCut, checkNotes } from '../src/job.ts';
import { restatingFactErrors } from '../src/review.ts';
import { CutRecord } from '../src/record.ts';
import { z } from 'zod';

const dir = path.join(import.meta.dirname, 'fixtures', 'job5');
const cuts = z
  .array(CutRecord)
  .parse(JSON.parse(await readFile(path.join(dir, 'cuts.json'), 'utf8')));
const plan = JSON.parse(await readFile(path.join(dir, 'plan-v4.json'), 'utf8')) as Parameters<
  typeof checkNotes
>[1];
const cut = (n: number): CutRecord => {
  const c = cuts.find((x) => x.n === n);
  assert.ok(c !== undefined, `cut ${String(n)}`);
  return c;
};
const review = (n: number): NonNullable<CutRecord['review']> => {
  const r = cut(n).review;
  assert.ok(r !== null);
  return r;
};

await test('the cut with the fewest fact errors is chosen, not the later one that tied on yes or no', () => {
  assert.deepEqual(
    cuts.map((c) => c.review?.fact_errors?.length),
    [6, 1, 2, 3],
  );
  assert.equal(bestCut(cuts)?.n, 2);
});

await test('with equal fact errors and blocking FAILs, fewer must-fix notes win before the score', () => {
  const a = structuredClone(cut(2));
  const b = structuredClone(cut(4));
  b.review = { ...review(4), fact_errors: review(2).fact_errors ?? [] };
  // same fact errors, same blocking gates: cut 4 has more must-fix notes, so cut 2 stays ahead even with a higher score
  b.review.scores = { hook: 5, clarity: 5, visual: 5, pacing: 5, audio: 5, fit: 5 };
  assert.equal(bestCut([a, b])?.n, 2);
  assert.equal(bestCut([b, a])?.n, 2);
});

await test('review 2 left shots 3 and 8 without a note; the round now notes both and keeps its own note on 7', () => {
  const out = addBlockingShots(review(2).notes, cut(2), plan);
  assert.deepEqual(out.added.sort(), ['3', '8']);
  assert.equal(out.notes.shots?.['7'], review(2).notes.shots?.['7']);
  assert.match(out.notes.shots?.['3'] ?? '', /SMALL CASE/);
  assert.match(out.notes.shots?.['8'] ?? '', /overlaps/);
  assert.deepEqual(Object.keys(out.notes.shots ?? {}).sort(), ['3', '7', '8']);
});

await test('no shot note is added when the gate does not fail', () => {
  const ok = { ...cut(2), gates: cut(2).gates.filter((g) => g.name !== 'shipped_failing') };
  assert.deepEqual(addBlockingShots(review(2).notes, ok, plan).added, []);
});

await test('line notes that repeat the current lines are dropped', () => {
  const out = checkNotes(review(3).notes, plan);
  assert.equal(out.notes.lines?.['8'], undefined);
  assert.equal(out.notes.lines?.['7'], undefined);
  assert.ok(out.ignored.some((t) => /lines of shot 8: .*repeat/.test(t)));
  const changed = checkNotes(
    { lines: { '8': [{ who: 'narrator', text: 'A different line.' }] } },
    plan,
  );
  assert.ok(changed.notes.lines?.['8'] !== undefined);
});

await test('only a fact error whose true part restates its claim is flagged (review 4, error 2); real ones never are', () => {
  assert.deepEqual(restatingFactErrors(review(4).fact_errors ?? []).length, 1);
  assert.match(
    restatingFactErrors(review(4).fact_errors ?? [])[0] ?? '',
    /while the reference gives/,
  );
  assert.deepEqual(restatingFactErrors(review(3).fact_errors ?? []), []);
  assert.deepEqual(restatingFactErrors(review(2).fact_errors ?? []), []);
  // the true value differs in one character, sign or unit digit: a real error
  for (const e of [
    'shot 2, 0.1 s: the frame shows 1.17 m; true: 11.7 m',
    'shot 2, 0.1 s: the frame shows -5 °C; true: 5 °C',
    'shot 3, 1.5-2.5 s: the tag says 91.4 million miles; true: 94.5 million miles',
    'shot 3, 1.5-2.5 s: the card reads 3.5; true: 3.5-4',
    'shot 4, 0.1-8.7 s: the frame shows 8.7 s; true: shot 4',
    'a hundred Earths; true: 109',
  ]) {
    assert.deepEqual(restatingFactErrors([e]), [], e);
  }
  // restated: same text, case, spacing, quotes
  assert.equal(
    restatingFactErrors(['shot 2, 1 s: The tag says "FARTHEST"; true: farthest']).length,
    1,
  );
});

await test('more fact errors lose to fewer when everything else ties, even against a later cut', () => {
  const few = structuredClone(cut(2));
  const many = { ...structuredClone(few), n: 5 };
  assert.ok(many.review !== null && few.review !== null);
  many.review = {
    ...few.review,
    fact_errors: [...(few.review.fact_errors ?? []), 'x; true: y', 'z; true: w'],
  };
  assert.equal(bestCut([few, many])?.n, 2);
});

await test('chart notes (#155) go to the engine for a shot the plan has, and an empty or foreign one is dropped', () => {
  const out = checkNotes(
    {
      charts: {
        '9': { x: { places: [{ name: 'LUNGS', at: 0.75 }, { name: 'LEGS', at: 0.25 }] } }, // prettier-ignore
        '2': {},
        '99': { dot: 'haemoglobin' },
      },
    },
    plan,
  );
  assert.deepEqual(Object.keys(out.notes.charts ?? {}), ['9']);
  assert.ok(out.ignored.some((t) => /chart of shot 2: empty note/.test(t)));
  assert.ok(out.ignored.some((t) => /chart of shot 99: not in the work plan/.test(t)));
});
