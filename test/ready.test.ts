// cutroom-v2 #183: ready-made drawings of common things and places (engine/ready.js, engine/ready.mjs): names are matched in code (and
// "when in doubt, no match"), a match costs no model call and tells the shots only the library's params, a matched place replaces only that
// place of the kit, every thing draws in every state inside its box, and a template without the switch is untouched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { applyReady, library, type ReadyPlan } from '../engine/ready.mjs';
import { openStage } from './fixtures/stage.ts';

const lib = library();
const thing = (id: string, description = '', kind = 'prop') =>
  lib.matchThing({ id, description, kind });

await test('names match in code: the id first, the description only for a generic id and only when it names one thing', () => {
  for (const [id, want] of [
    ['lung_tissue', 'lungs'],
    ['red_cell', 'red_blood_cell'],
    ['red_blood_cell', 'red_blood_cell'],
    ['haemoglobin_molecule', 'haemoglobin'],
    ['hemoglobin', 'haemoglobin'],
    ['heart', 'heart'],
    ['muscle_fibre', 'muscle_cell'],
    ['carbon_dioxide', 'carbon_dioxide'],
    ['water_molecule', 'water'],
  ] as const)
    assert.equal(thing(id), want, id);
  for (const id of [
    'heart_shaped_box',
    'lung_cancer_chart',
    'muscle_car',
    'haemoglobin_curve',
    'water',
    'blood_cell',
  ])
    assert.equal(thing(id), null, id);
  assert.equal(thing('hero', 'A haemoglobin molecule with four seats'), 'haemoglobin');
  assert.equal(thing('hero', 'A box shaped like a heart'), null);
  assert.equal(
    thing('carrier', 'A red blood cell carrying haemoglobin'),
    null,
    'two things named: no match',
  );
  assert.equal(thing('runner', 'a runner with a heart', 'character'), null);
  assert.equal(lib.matchPlace({ name: 'lungs' }), 'lungs');
  assert.equal(lib.matchPlace({ name: 'inside_the_lungs' }), 'lungs');
  assert.equal(lib.matchPlace({ name: 'blood_vessel' }), 'vessel');
  for (const name of ['tissue', 'tissues', 'body_tissue', 'active_tissue', 'body_cells'])
    assert.equal(lib.matchPlace({ name }), 'tissue', name);
  for (const name of ['muscle', 'muscle_tissue', 'active_muscle', 'leg_muscle'])
    assert.equal(lib.matchPlace({ name }), 'muscle', name);
  for (const name of ['blood_cell_interior', 'chart_field', 'brick_wall', 'tissue_paper'])
    assert.equal(lib.matchPlace({ name }), null, name);
  assert.equal(lib.matchPlace({ name: 'lungs', plain: true }), null);
});

await test("a match takes the library params, states and box; the shots hear nothing of the plan's own params; the rest is left alone", () => {
  const plan: ReadyPlan = {
    assets: [
      {
        id: 'haemoglobin',
        kind: 'prop',
        description: 'four lobes',
        w: 100,
        h: 100,
        params: [{ name: 'bound_oxygen' }],
        states: [{ bound_oxygen: 4 }],
        code: 'old',
      },
      { id: 'runner', kind: 'character', description: 'a runner', params: [{ name: 'pose' }] },
      { id: 'heart_shaped_box', kind: 'prop', description: 'a box' },
    ],
    shots: [
      {
        carry: [
          { thing: 'haemoglobin', look: { bound_oxygen: 4, seats: 2 } },
          { thing: 'runner', look: { pose: 'run' } },
        ],
      },
    ],
    style: {
      backgrounds: [{ name: 'lungs' }, { name: 'tissue' }, { name: 'chart_field', plain: true }],
    },
  };
  const asset = (i: number) => plan.assets?.[i];
  const carry = (i: number) => plan.shots?.[0]?.carry?.[i]?.look;
  const lines: string[] = [];
  const spec = applyReady(plan, (l) => lines.push(l));
  const hb = asset(0);
  // the library lives in another realm: compare as data
  assert.equal(JSON.stringify(hb?.params), JSON.stringify(lib.THINGS['haemoglobin']?.params));
  assert.equal(JSON.stringify(hb?.states), JSON.stringify(lib.THINGS['haemoglobin']?.states));
  assert.equal(hb?.w, 720);
  assert.equal(hb.ready, 'haemoglobin');
  assert.match(String(hb.code), /h\.ready\("haemoglobin", p\)/);
  assert.deepEqual(carry(0), { seats: 2 });
  assert.deepEqual(carry(1), { pose: 'run' });
  assert.equal(asset(1)?.ready, undefined);
  assert.equal(asset(2)?.ready, undefined);
  assert.deepEqual(spec, {
    places: { lungs: 'lungs', tissue: 'tissue' },
    things: { haemoglobin: 'haemoglobin' },
  });
  assert.equal(lines.length, 3);
  assert.equal(applyReady({ assets: [{ id: 'kettle', kind: 'prop' }] }), null);
});

await test('only breakdown-explainer switches ready drawings on', () => {
  const dir = path.join(import.meta.dirname, '..', 'templates');
  const on = fs
    .readdirSync(dir)
    .filter(
      (f) =>
        f.endsWith('.md') &&
        /^ready drawings:\s*on\s*$/m.test(fs.readFileSync(path.join(dir, f), 'utf8')),
    );
  assert.deepEqual(on, ['breakdown-explainer.md']);
});

const PAL = {
  hero: '#3f46c8',
  hero2: '#5b7cf0',
  follow: '#ffc61a',
  other: '#158a78',
  strong: '#c8321f',
  ink: '#1d1a4a',
  paper: '#fffaf0',
};
const KIT = `function makeKit(h) { return { palette: ${JSON.stringify(PAL)}, font: (s, w) => w + ' ' + s + 'px Nunito', panel: () => {}, title: () => {}, bg: (ctx, lt, name) => { ctx.fillStyle = '#123456'; ctx.fillRect(0, 0, 1080, 1920); } }; }`;
const on = await openStage();
await on.page.evaluate(
  `window.useReady({ places: { cave: 'lungs', pipe_a: 'vessel', fibres: 'muscle' } })`,
);
const off = await openStage();

interface Verdict {
  ok: boolean;
  errors: string[];
  ext: { x0: number; x1: number; y0: number; y1: number } | null;
}
const validate = (id: string, t: { w: number; h: number; states: unknown[] }, extra = {}) =>
  on.page.evaluate(
    `window.validateAsset(${JSON.stringify(library().assetCode(id))}, ${JSON.stringify({ id, w: t.w, h: t.h, states: t.states.map((s) => ({ ...(s as object), ...extra })) })}, ${JSON.stringify(KIT)}, { assetText: 'none' })`,
  ) as Promise<Verdict>;

await test('every thing draws in every state inside its box, the same twice, with the outline and without it', async () => {
  for (const [id, t] of Object.entries(lib.THINGS)) {
    for (const extra of [{}, { line: 0 }]) {
      const r = await validate(id, t, extra);
      assert.deepEqual(r.errors, [], `${id} ${JSON.stringify(extra)}`);
    }
  }
});

await test("a matched place replaces only its own background, fills the frame and moves; another name keeps the kit's drawing", async () => {
  await on.page.evaluate(
    `window.validateKit(${JSON.stringify(KIT)}, { palette: ${JSON.stringify(PAL)}, backgrounds: [] }, {})`,
  );
  const frame = (name: string, lt: number) =>
    on.page.evaluate(
      `(() => { ctx.reset(); ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, 1080, 1920); KIT.bg(ctx, ${String(lt)}, ${JSON.stringify(name)}); const d = ctx.getImageData(0, 0, 1080, 1920).data; let black = 0, sum = 0; for (let i = 0; i < d.length; i += 4 * 97) { if (d[i] + d[i + 1] + d[i + 2] === 0) black++; sum += d[i] * 3 + d[i + 1]; } return { black, sum }; })()`,
    ) as Promise<{ black: number; sum: number }>;
  for (const name of ['cave', 'pipe_a', 'fibres']) {
    const a = await frame(name, 0.4),
      b = await frame(name, 3.1);
    assert.equal(a.black, 0, `${name} leaves part of the frame unpainted`);
    assert.notEqual(a.sum, b.sum, `${name} does not move`);
  }
  const kit = await frame('elsewhere', 1);
  assert.equal(
    kit.sum,
    (await frame('elsewhere', 2)).sum,
    "the kit's own place is drawn unchanged",
  );
  assert.equal(
    await on.page.evaluate(
      `(() => { ctx.reset(); KIT.bg(ctx, 1, 'elsewhere'); return ctx.getImageData(5, 5, 1, 1).data[0]; })()`,
    ),
    0x12,
  );
});

await test('without the switch the stage has no ready drawing and the kit draws every place itself', async () => {
  assert.equal(await off.page.evaluate('typeof HK.ready'), 'undefined');
  assert.equal(
    await off.page.evaluate(
      `(() => { const k = compileKit(${JSON.stringify(KIT)})(HK); ctx.reset(); k.bg(ctx, 1, 'cave'); return ctx.getImageData(5, 5, 1, 1).data[0]; })()`,
    ),
    0x12,
  );
});

await on.close();
await off.close();
