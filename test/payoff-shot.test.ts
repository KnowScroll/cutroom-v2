import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openStage, validateShot, type Stage } from './fixtures/stage.ts';

// cutroom-v2 #130 (job 6, mirror-parable payoff shot): the recorded shot failed three ways. The number and unit over column B set
// ctx.globalAlpha themselves and ignored the plate's fade, so the unit stayed under the big number's box; the unit came back in
// capitals under the big number and counted as a new, late label; the chip carried in from the shot before was drawn with entrance
// time 0 (scale 0.6). These are small stand-ins for that shot on the local stage: column A's labels and chip, column B's number and
// unit, the fade, then the big number with its unit.

interface Opts {
  fade: boolean; // column B's number and unit multiply the plate's fade alpha (false: they set their own alpha, as the recorded shot did)
  chipK: number; // entrance time of the carried chip (0: still popping in at the first frame)
  chip: boolean; // the carried chip is drawn at all
  unitBack: string; // the unit under the big number
  unitOverColumn: boolean; // the unit is drawn over column B on its word
  unitY: number; // the unit's y over column B
  fixedPause: boolean; // the fade starts a fixed 1.2 s after the last of B's texts, whatever the shot's length (the storyboard's "after 1.2 seconds")
  aY: number; // y of column A's carried number (its unit is 52 px below)
}
const base: Opts = {
  fade: true,
  chipK: 1,
  chip: true,
  unitBack: 'metres',
  unitOverColumn: true,
  unitY: 716,
  fixedPause: false,
  aY: 1042,
};

const shotCode = (o: Opts): string => `function draw(ctx, lt, sh, h, kit) {
  const tNum = h.cue('eleven point seven'), tUnit = h.cue('metres');
  const last = ${o.unitOverColumn ? 'Math.max(tNum, tUnit)' : 'tNum'}, fadeStart = ${o.fixedPause ? 'last + 1.2' : 'Math.min(last + 1.2, sh.dur - 1.4)'}, fadeDur = 0.4;
  const plate = lt > fadeStart ? Math.max(0, 1 - (lt - fadeStart) / fadeDur) : 1;
  kit.bg(ctx, lt);
  ctx.save(); ctx.globalAlpha = plate;
  kit.title(ctx, '1', 380, ${String(o.aY)}, { size: 56 }); kit.title(ctx, 'metre', 380, ${String(o.aY + 52)}, { size: 40 });
  if (${String(o.chip)}) {
    const k = ${String(o.chipK)}, s = k < 0.25 ? 0.6 + 0.4 * h.easeBack(Math.min(1, k / 0.25)) : 1;
    ctx.save(); ctx.translate(380, 1296); ctx.scale(s, s); kit.title(ctx, 'TYPICAL', 0, 0, { size: 38 }); ctx.restore();
  }
  if (lt >= tNum) { ctx.globalAlpha = ${o.fade ? 'plate * ' : ''}Math.min(1, (lt - tNum) / 0.15); kit.title(ctx, '11.7', 700, 664, { size: 56 }); }
  if (${String(o.unitOverColumn)} && lt >= tUnit) { ctx.globalAlpha = ${o.fade ? 'plate * ' : ''}Math.min(1, (lt - tUnit) / 0.15); kit.title(ctx, 'metres', 700, ${String(o.unitY)}, { size: 40 }); }
  ctx.restore();
  if (lt >= fadeStart + fadeDur) {
    ctx.font = kit.font(240, 700); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 4; ctx.strokeStyle = '#ffffff';
    ctx.strokeText('11.7', 540, 900);
    if (lt >= ${o.unitOverColumn ? '0' : '4.8'}) kit.title(ctx, '${o.unitBack}', 540, 1040, { size: 40 });
  }
}`;

const line = {
  who: 'narrator',
  text: "The Bay of Fundy's mean tidal range is eleven point seven metres.",
  start: 0.15,
  end: 3.86,
};
const lines = [line];
const ck = {
  hero: null,
  heroBox: null,
  carryIn: [{ label: 'TYPICAL', x: 380, y: 1296, alpha: 1 }],
  carryOut: [], // the payoff shot carries nothing into the reveal
};
// column A's number and unit as one carried label: its top is 1170 - 36 = 1134, the number 92 px above it, the pair's middle 82 px above
const aLabel = (y: number) => ({ label: '1 metre', x: 380, y, alpha: 1 });
const run = async (
  o: Partial<Opts>,
  dur = 6.6,
  extra: Record<string, unknown> = {},
  ls = lines,
): Promise<string[]> =>
  (
    await validateShot(stage, {
      code: shotCode({ ...base, ...o }),
      dur,
      start: 20,
      lines: ls,
      ck: { ...ck, ...extra },
    })
  ).errors;
// a one-line payoff whose number ends the line, as job 6's: the line ends at 3.86 s and the shot at 5.21 s; and a shorter one, about 4 s
const endsLine = (end: number) => [{ ...line, end }];

const stage: Stage = await openStage();

await test('a payoff shot whose column texts fade with the plate, with a chip carried in from lt 0 and one spelling of the unit, passes', async () => {
  assert.deepEqual(await run({}), []);
});

await test('the unit drawn again in capitals under the big number is not a late label', async () => {
  assert.deepEqual(await run({ unitBack: 'METRES' }), []);
});

await test('the recorded shot fails for the causes measured: ignored fade, chip entrance at 0', async () => {
  const errors = await run({ fade: false, chipK: 0, unitBack: 'METRES' });
  const over = errors.find((e) => /"metres" overlaps text "11.7"/.test(e));
  assert.ok(over, errors.join('\n'));
  assert.match(over, /belongs to what fades out here/);
  assert.match(over, /"1", "metre"(, "TYPICAL")? are drawn in this frame at opacity 0/);
  const carry = errors.find((e) => /"TYPICAL" is carried across the cut/.test(e));
  assert.ok(carry, errors.join('\n'));
  assert.match(carry, /"TYPICAL" is drawn at scale 0.60, opacity 1.00: an entrance still running/);
  assert.equal(
    errors.filter((e) => /appears at lt=/.test(e)).length,
    0,
    'the unit shown on time is not late in capitals',
  );
});

await test('a real overlap with nothing fading still fails, without the fade hint', async () => {
  const errors = await run({ unitY: 650 });
  const over = errors.find((e) => /overlaps text/.test(e));
  assert.ok(over, errors.join('\n'));
  assert.doesNotMatch(over, /fades out/);
});

await test('a label never shown on time is still late', async () => {
  const errors = await run({ unitOverColumn: false, unitBack: 'METRES' });
  assert.ok(
    errors.some((e) => /the label "METRES" appears at lt=4\.[89]s/.test(e)),
    errors.join('\n'),
  );
});

await test('a carried chip that is not drawn at all still fails', async () => {
  const errors = await run({ chip: false });
  assert.ok(
    errors.some(
      (e) =>
        /the label "TYPICAL" is carried across the cut/.test(e) &&
        /does not show it in full/.test(e),
    ),
    errors.join('\n'),
  );
});

await test('a payoff shot whose number ends the line passes at the real length of job 6 (5.21 s) and at about 4 s', async () => {
  assert.deepEqual(await run({}, 5.21), []);
  assert.deepEqual(await run({}, 4.0, {}, endsLine(3.0)), []);
});

console.log(
  JSON.stringify(
    [
      await run({ fixedPause: true }, 5.21),
      await run({ fixedPause: true }, 4.0, {}, endsLine(3.0)),
      await run(
        { fixedPause: true },
        4.0,
        { carryOut: [{ label: '11.7', x: 540, y: 900, alpha: 1 }] },
        endsLine(3.0),
      ),
    ],
    null,
    1,
  ),
);
await test('a fixed 1.2 s pause before the fade fails once the number is near the end of the shot', async () => {
  const real = await run({ fixedPause: true }, 5.21);
  assert.ok(
    real.some((e) => /the change timed to h\.cue\("metres"\)/.test(e)),
    real.join('\n'),
  );
  // a shot of about 4 s that hands the big number to the next shot: the big number is not yet drawn at the last frame
  const carryOut = { carryOut: [{ label: '11.7', x: 540, y: 900, alpha: 1 }] };
  const short = await run({ fixedPause: true }, 4.0, carryOut, endsLine(3.0));
  assert.ok(
    short.some((e) => /the label "11\.7" is carried across the cut/.test(e)),
    short.join('\n'),
  );
  assert.deepEqual(
    await run({}, 4.0, carryOut, endsLine(3.0)),
    [],
    'the clamped fade shows it in time',
  );
  assert.deepEqual(
    await run({ fixedPause: true }, 6.6),
    [],
    'the same pause is fine when the shot is long',
  );
});

await test('a carried number and unit placed by the template formula pass; the geometry the job 6 plan gave fails', async () => {
  assert.deepEqual(await run({}, 5.21, { carryIn: [...ck.carryIn, aLabel(1052)] }), []);
  const errors = await run({ aY: 1042 }, 5.21, { carryIn: [...ck.carryIn, aLabel(974)] });
  assert.ok(
    errors.some((e) => /the label "1 metre" is carried across the cut/.test(e)),
    errors.join('\n'),
  );
});

await test('a carry-out label drawn mid-entrance fails without advice about an entrance', async () => {
  const code = `function draw(ctx, lt, sh, h, kit) {
    kit.bg(ctx, lt);
    const s = lt > sh.dur - 0.5 ? 0.6 : 1;
    ctx.save(); ctx.translate(540, 900); ctx.scale(s, s); kit.title(ctx, '11.7', 0, 0, { size: 120 }); ctx.restore();
  }`;
  const { errors } = await validateShot(stage, {
    code,
    dur: 4,
    start: 20,
    lines,
    ck: { ...ck, carryIn: [], carryOut: [{ label: '11.7', x: 540, y: 900, alpha: 1 }] },
  });
  const out = errors.find((e) => /the label "11.7" is carried across the cut/.test(e));
  assert.ok(out, errors.join('\n'));
  assert.doesNotMatch(out, /entrance/);
});

await stage.close();
