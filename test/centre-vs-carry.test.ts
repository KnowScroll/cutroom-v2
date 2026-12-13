import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { openStage, validateShot, type Asset, type Stage } from './fixtures/stage.ts';

// cutroom-v2 #140 (DeepSeek haemoglobin run 20261213-160012, cut 4 shots 4 and 6): the plan carries the hero OUT of the shot at
// x 850, y 500, scale 0.28, so the carry check wants it there in the last frame, while the template's hero centre check
// (breakdown-explainer: y 850 to 1000) measured that same frame. The centre is now judged on the payoff frames before the move
// when the carried place is outside the band: centred first, carried last. The plan, lines and box are the recorded ones
// (fixtures/centre-vs-carry/shot4.json); the hero is a stand-in disc in the same 900 x 760 box.

const rec = JSON.parse(
  fs.readFileSync(
    path.join(import.meta.dirname, 'fixtures', 'centre-vs-carry', 'shot4.json'),
    'utf8',
  ),
) as {
  start: number;
  dur: number;
  lines: { who: string; text: string; start: number; end: number }[];
  hero: { id: string; w: number; h: number };
  heroBox: { fx: number; fy: number; ox: number; oy: number };
  carry: { thing: string; x: number; y: number; scale: number }[];
  checks: { heroWidth: number[]; heroCentreY: number[] };
};
const hero: Asset = {
  id: rec.hero.id,
  w: rec.hero.w,
  h: rec.hero.h,
  code: `function drawAsset(ctx, p, h, kit) { kit.body(ctx, 0, 0, 272, { base: '#c8102e' }); }`,
};
const look: string = '{ focus: "all_pockets", pose: "relaxed", slots: 4, stage: "full" }';
const at = (x: number, y: number, s: number): string =>
  `h.asset('${hero.id}', ${String(x)}, ${String(y)}, ${String(s)}, ${look});`;

// the hero is drawn at (540, 900) at 0.72 (54% of the width) until tMove, then travels to the carried place by tDone
const shotCode = (body: string): string => `function draw(ctx, lt, sh, h, kit) {
  kit.bg(ctx, lt);
  const tMove = Math.min(h.cue('fills'), sh.dur * 0.6), tDone = Math.min(tMove + 0.8, sh.dur - 0.9);
  const k = Math.min(1, Math.max(0, (lt - tMove) / (tDone - tMove))), e = k * k * (3 - 2 * k), mix = (a, b) => a + (b - a) * e;
  ${body}
}`;
const movesLast = shotCode(
  `h.asset('${hero.id}', mix(540, 850), mix(900, 500), mix(0.72, 0.28), ${look});`,
);
const neverCentred = shotCode(at(850, 500, 0.28));
const highAt540 = shotCode(at(540, 500, 0.72));
const centredAtCarry = shotCode(at(540, 900, 0.72));

const run = async (
  code: string,
  extra: Record<string, unknown> = {},
  dur = rec.dur,
): Promise<string[]> =>
  (
    await validateShot(stage, {
      code,
      dur,
      start: rec.start,
      lines: rec.lines,
      assets: [hero],
      ck: {
        hero: hero.id,
        heroBox: rec.heroBox,
        heroWidth: rec.checks.heroWidth,
        heroCentreY: rec.checks.heroCentreY,
        uses: [hero.id],
        carryOut: rec.carry,
        ...extra,
      },
    })
  ).errors;

const stage: Stage = await openStage();

await test('shot 4 with its recorded carry passes when the hero is centred first and moved last', async () => {
  assert.deepEqual(await run(movesLast), []);
});

await test('the same shot passes at 3 s: centred at 55% of the shot, moved in time for the 0.8 s rule', async () => {
  assert.deepEqual(await run(movesLast, {}, 3), []);
});

await test('a hero that is never centred (drawn at the carried place all shot) still fails, and the error says centre first', async () => {
  const errors = await run(neverCentred);
  const e = errors.find((x) => /carried out of this shot at y 500/.test(x));
  assert.ok(e, errors.join('\n'));
  assert.match(e, /payoff band \(centre y 850 to 1000\)/);
  assert.match(e, /centre first, carry last/);
  assert.match(e, /arriving by 4\.6 s/);
});

await test('a hero left high with no carry out still fails with the plain centre error', async () => {
  const errors = await run(highAt540, { carryOut: [] });
  assert.ok(
    errors.some((e) =>
      /is centred at y 5\d\d at the end of the shot; centre it at y 850 to 1000/.test(e),
    ),
    errors.join('\n'),
  );
});

await test('a hero centred all shot fails the carry check, not the centre check', async () => {
  const errors = await run(centredAtCarry);
  assert.ok(
    errors.some((e) => /"haemoglobin_molecule" is carried across the cut at x 850, y 500/.test(e)),
    errors.join('\n'),
  );
  assert.ok(!errors.some((e) => /centred at y/.test(e)), errors.join('\n'));
});

await test('a carry out inside the band keeps the old rule: the last frame is judged', async () => {
  const carry = [{ ...rec.carry[0], x: 540, y: 900, scale: 0.72 }];
  assert.deepEqual(await run(centredAtCarry, { carryOut: carry }), []);
  const errors = await run(movesLast, { carryOut: carry });
  assert.ok(
    errors.some((e) => /is centred at y 5\d\d at the end of the shot/.test(e)),
    errors.join('\n'),
  );
});

await stage.close();
