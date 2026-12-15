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
  opts: { keep?: boolean; prev?: string } = {},
) {
  const asked: string[][] = [];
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
    prompt: () => 'simpler prompt',
    simplerRequest: () => 'START AGAIN, SIMPLER',
  });
  const wrapped = askStillOnce((c) => Promise.resolve(verdict(c)), 8);
  const run = () =>
    make(
      'shot1',
      'system',
      'first',
      wrapped.validate,
      null,
      opts.prev ?? null,
      opts.keep ? {} : null,
    );
  return { run, calls: () => calls, asked };
}

await test('a code that passes but stands still is asked once; a redraw that fails does not replace it, and it costs one call', async () => {
  const v = (c: string): Verdict => (c === 'GOOD' ? passes({ still }) : fails());
  const s = setup(['GOOD', 'BROKEN', 'BROKEN', 'BROKEN'], v);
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

await test('the remark never goes with "start again, simpler"', async () => {
  const v = (c: string): Verdict => (c === 'GOOD' ? passes({ still }) : fails());
  const s = setup(['BROKEN', 'GOOD', 'BROKEN'], v, { keep: true });
  const r = await s.run();
  assert.equal(r.code, 'GOOD');
  const second = s.asked[2]?.join(' ') ?? '';
  assert.match(second, /stands still/);
  assert.doesNotMatch(second, /START AGAIN, SIMPLER/);
});

await test('a redraw whose old code passes but stands still keeps the old code, not a failing redraw', async () => {
  const v = (c: string): Verdict => (c === 'OLD' ? passes({ still }) : fails());
  const s = setup(['BROKEN', 'BROKEN', 'BROKEN'], v, { prev: 'OLD' });
  const r = await s.run();
  assert.equal(r.code, 'OLD');
  assert.equal(r.errors, undefined);
});
