// Text drawn inside an asset is checked on the asset (engine/stage_asset.html validateAsset), not blamed on every shot (#111).
// The files in fixtures/star-run are the saved code of the "reading a star by colour and brightness" run (job 3,
// lowpoly-chain-explainer): its H-R diagram asset drew "MORE LUMINOUS" over "FAINTER", and every shot that placed it failed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { z } from 'zod';
import {
  openStage,
  validateAsset,
  validateShot,
  type Asset,
  type Stage,
} from './fixtures/stage.ts';

const dir = path.join(import.meta.dirname, 'fixtures', 'star-run');
const read = (f: string) => fs.readFileSync(path.join(dir, f), 'utf8');
const Saved = z.object({
  assets: z.array(
    z.object({
      id: z.string(),
      w: z.number(),
      h: z.number(),
      states: z.array(z.record(z.string(), z.unknown())),
    }),
  ),
  shots: z.array(
    z.object({
      start: z.number(),
      dur: z.number(),
      lines: z.array(
        z.object({ who: z.string(), text: z.string(), start: z.number(), end: z.number() }),
      ),
    }),
  ),
});
const saved = Saved.parse(JSON.parse(read('shots.json')));
const withCode = (id: string, file: string) => {
  const a = saved.assets.find((x) => x.id === id);
  assert.ok(a, id);
  return { ...a, code: read(file) };
};
const diagram = withCode('h_r_diagram', 'asset_h_r_diagram.js');
const star = withCode('worked_star', 'asset_worked_star.js');
const kit = read('kit.js');
const has = (errors: string[], re: RegExp) => errors.some((e) => re.test(e));

const stage: Stage = await openStage();

await test('the saved H-R diagram is rejected at the asset for its overlapping axis words', async () => {
  const r = await validateAsset(stage, diagram, kit);
  assert.equal(r.ok, false);
  assert.ok(
    has(r.errors, /its text "MORE LUMINOUS" .* overlaps its text "FAINTER"/),
    r.errors.join(' | '),
  );
  const small = await validateAsset(stage, star, kit);
  // its box is a little small (the harness refits that); it draws no text
  assert.ok(!has(small.errors, /text/), small.errors.join(' | '));
});

await test('an asset that places its words apart, or inside a panel that holds them, passes', async () => {
  const apart: Asset = {
    id: 'a',
    w: 800,
    h: 800,
    code: `function drawAsset(ctx, p, h, kit) {
      kit.body(ctx, 0, 0, 272, {}); ctx.font = kit.font(40); ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
      ctx.fillText('TOP', 0, -100); ctx.fillText('BOTTOM', 0, 100);
    }`,
  };
  const r = await validateAsset(stage, apart);
  assert.deepEqual(r.errors, []);
  const spill: Asset = {
    ...apart,
    code: `function drawAsset(ctx, p, h, kit) {
      kit.body(ctx, 0, 0, 272, {}); kit.panel(ctx, -150, -40, 300, 80); ctx.font = kit.font(60); ctx.textAlign = 'center';
      ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; ctx.fillText('A VERY LONG LABEL TEXT', 0, 0);
    }`,
  };
  const s = await validateAsset(stage, spill);
  assert.ok(
    has(s.errors, /its text "A VERY LONG LABEL TEXT" .* spills out of its panel/),
    s.errors.join(' | '),
  );
});

await test('"asset text: none" rejects any text drawn inside an asset, and only then', async () => {
  const withNone = await validateAsset(stage, diagram, kit, { assetText: 'none' });
  assert.equal(withNone.ok, false);
  assert.ok(
    has(
      withNone.errors,
      /draws the text ".*" and \d+ more: this template keeps all text out of assets/,
    ),
  );
  assert.ok(!has(withNone.errors, /overlaps its text/), 'one message, not the overlap list');
  const textless = await validateAsset(stage, star, kit, { assetText: 'none' });
  assert.ok(!has(textless.errors, /text/), textless.errors.join(' | '));
});

await test('the shot validator no longer blames a shot for text the asset drew, but still checks the shot against it', async () => {
  const assets = [diagram, star];
  const shot = (i: number) => {
    const s = saved.shots[i];
    assert.ok(s);
    return {
      code: read(`shot_${String(i + 2)}.js`),
      assets,
      kit,
      start: s.start,
      dur: s.dur,
      lines: s.lines,
    };
  };
  // shot 3: only the asset's own words overlapped
  const three = await validateShot(stage, shot(1));
  assert.ok(
    !has(three.errors, /text "MORE LUMINOUS" overlaps text "FAINTER"/),
    three.errors.join(' | '),
  );
  assert.ok(!has(three.errors, /spills out of/), three.errors.join(' | '));
  // shot 2 also puts "20 M SUN" on the asset's "SUPERGIANTS": that one is the shot's own fault and stays
  const two = await validateShot(stage, shot(0));
  assert.ok(
    !has(two.errors, /text "MORE LUMINOUS" overlaps text "FAINTER"/),
    two.errors.join(' | '),
  );
  assert.ok(has(two.errors, /text "SUPERGIANTS" overlaps text "20 M SUN"/), two.errors.join(' | '));
});

await stage.close();
