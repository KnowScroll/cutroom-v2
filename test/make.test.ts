// make() (engine/make.mjs) with a stand-in model and the still-picture remark (cutroom-v2 #180): the remark costs at most one more call, and a
// code that passes but stands still is never replaced by one that fails.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMake } from '../engine/make.mjs';
import { askStillOnce } from '../engine/plan_checks.mjs';

type Verdict = {
  ok: boolean;
  errors: string[];
  still?: { from: number; to: number; gap: number } | null;
};
const still = { from: 1, to: 6, gap: 5 };
const passes = (extra: Partial<Verdict> = {}): Verdict => ({ ok: true, errors: [], ...extra });
const fails = (): Verdict => ({ ok: false, errors: ['a check failed'] });

// the model answers with the given codes in turn; every call and what it was shown is kept
function setup(
  codes: string[],
  verdict: (code: string) => Verdict,
  opts: { simple?: string | null; must?: boolean; prev?: string } = {},
) {
  const asked: string[][] = [];
  const whys: string[] = [];
  let calls = 0;
  const make = createMake({
    LOOK_IMAGES: [],
    LOOK_NOTE: '',
    bannedIn: () => null,
    cannotRun: () => false,
    ckSave: () => undefined,
    drawsNothing: () => false,
    extractCode: (t) => t,
    img: (u) => u,
    log: () => undefined,
    m3: (_step, _system, messages) => {
      asked.push(messages.map((m) => JSON.stringify((m as { content: unknown }).content)));
      return Promise.resolve(codes[calls++] ?? 'LAST');
    },
    orderErrors: (e) => e,
  });
  const wrapped = askStillOnce((c) => Promise.resolve(verdict(c)), 8);
  const run = () =>
    make('shot1', 'system', 'first', wrapped.validate, null, opts.prev ?? null, {
      simple: (why) => {
        whys.push(why);
        return Promise.resolve(opts.simple ? { code: opts.simple } : null);
      },
      must: opts.must ?? false,
    });
  return { run, calls: () => calls, asked, whys };
}

await test('a code that passes but stands still is asked once; a redraw that fails does not replace it, and it costs one call', async () => {
  const v = (c: string): Verdict => (c === 'GOOD' ? passes({ still }) : fails());
  const s = setup(['GOOD', 'BROKEN', 'BROKEN'], v);
  const r = await s.run();
  assert.equal(r.code, 'GOOD');
  assert.equal(r.errors, undefined);
  assert.equal(s.calls(), 2, 'the remark costs one more call, not three');
});

await test('a redraw that passes after the remark is taken, with no third call', async () => {
  const v = (c: string): Verdict => (c === 'GOOD' ? passes({ still }) : passes());
  const s = setup(['GOOD', 'LIVELY'], v);
  const r = await s.run();
  assert.equal(r.code, 'LIVELY');
  assert.equal(s.calls(), 2);
});

await test('a redraw whose old code passes but stands still keeps the old code, not a failing redraw', async () => {
  const v = (c: string): Verdict => (c === 'OLD' ? passes({ still }) : fails());
  const s = setup(['BROKEN', 'BROKEN', 'BROKEN'], v, { prev: 'OLD' });
  const r = await s.run();
  assert.equal(r.code, 'OLD');
  assert.equal(r.errors, undefined);
});

await test('one try and one retry, then the simple version, told why (#191)', async () => {
  const v = (c: string): Verdict => (c === 'GOOD' ? passes() : fails());
  const s = setup(['BROKEN', 'BROKEN', 'GOOD'], v, { simple: 'SIMPLE' });
  const r = await s.run();
  assert.equal(r.code, 'SIMPLE');
  assert.equal(r.simple, true);
  assert.equal(r.errors, undefined);
  assert.equal(s.calls(), 2, 'the third try is never bought');
  assert.deepEqual(s.whys, ['a check failed']);
  const second = setup(['BROKEN', 'GOOD'], v, { simple: 'SIMPLE' });
  assert.equal(
    (await second.run()).code,
    'GOOD',
    'a retry that passes is kept, nothing is simplified',
  );
  assert.deepEqual(second.whys, []);
});

await test('no simple version passes: the best try ships with its errors, so the gate can count it (#191)', async () => {
  const s = setup(['BROKEN', 'BROKEN'], fails);
  const r = await s.run();
  assert.equal(r.code, 'BROKEN');
  assert.deepEqual(r.errors, ['a check failed']);
});

await test('a refused redraw: a must-fix note makes it simple, another note keeps the old code that passes (#191)', async () => {
  const v = (c: string): Verdict => (c === 'OLD' ? passes() : fails());
  const must = setup(['BROKEN', 'BROKEN'], v, { prev: 'OLD', simple: 'SIMPLE', must: true });
  assert.equal((await must.run()).code, 'SIMPLE');
  const small = setup(['BROKEN', 'BROKEN'], v, { prev: 'OLD', simple: 'SIMPLE' });
  assert.equal((await small.run()).code, 'OLD');
  const stale = setup(['BROKEN', 'BROKEN'], fails, { prev: 'OLD', simple: 'SIMPLE' });
  assert.equal((await stale.run()).code, 'SIMPLE', 'old code that fails now is not kept');
});
