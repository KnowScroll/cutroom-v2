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

await test('names match in code: the id only, and a word the drawing cannot show sends it back to the model', () => {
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
  assert.equal(
    thing('hero', 'A haemoglobin molecule with four seats'),
    null,
    'the description decides nothing',
  );
  assert.equal(thing('carrier', 'A red blood cell carrying haemoglobin'), null);
  for (const id of ['muscle', 'muscle_tissue', 'skeletal_muscle'])
    assert.equal(thing(id), null, id);
  assert.equal(thing('muscle_cell'), 'muscle_cell');
  // what a drawing cannot show, in the id, description, params or states: whole words or stems, "cut open" is fine on a red cell
  const blocked = (id: string, description: string, extra = {}) => {
    const why: { blocked?: { thing: string; word: string } } = {};
    const hit = lib.matchThing({ id, description, ...extra }, why);
    return hit ?? why.blocked?.word;
  };
  assert.equal(blocked('heart', 'a heart with valves'), 'valve*');
  assert.equal(blocked('heart', 'no text inside, beats inside the chest'), 'heart');
  for (const [w, word] of [
    ['a cutaway heart', 'cutaway*'],
    ['a cross section of the heart', 'cross section*'],
    ['the atria', 'atri*'],
    ['one atrium', 'atri*'],
    ['the ventricles', 'ventricle*'],
  ] as const)
    assert.equal(blocked('heart', w), word, w);
  assert.equal(blocked('heart', 'the heart is cut in two'), 'cut');
  assert.equal(blocked('red_cell', 'a sickle cell'), 'sickle*');
  assert.equal(blocked('red_cell', 'it squeezes through'), 'squeez*');
  assert.equal(blocked('red_cell', 'the cell is cut open to show haemoglobin'), 'red_blood_cell');
  assert.equal(blocked('red_cell', '', { params: [{ name: 'folded' }] }), 'fold*');
  assert.equal(blocked('oxygen', '', { states: [{ tank_level: 1 }] }), 'tank*');
  assert.equal(blocked('carbon_dioxide', 'a bottle of it'), 'bottle*');
  assert.equal(blocked('lungs', 'one lung and the diaphragm'), 'one lung');
  assert.equal(blocked('lungs', 'the diaphragm moves'), 'diaphragm*');
  assert.equal(blocked('haemoglobin', 'binding carbon monoxide'), 'carbon monoxide');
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
        w: 720,
        h: 700,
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
  // a carried thing whose width would change by more than 10% loses its carry; 5% keeps it
  const wide = (w: number): ReadyPlan => ({
    assets: [{ id: 'haemoglobin', kind: 'prop', w }],
    shots: [{ carry: [{ thing: 'haemoglobin', look: {} }] }],
  });
  const lost: string[] = [];
  const far = wide(500);
  applyReady(far, (l) => lost.push(l));
  assert.equal(far.shots?.[0]?.carry?.length, 0);
  assert.ok(lost.some((l) => /carry of haemoglobin is dropped/.test(l)));
  const near = wide(690);
  applyReady(near);
  assert.equal(near.shots?.[0]?.carry?.length, 1);
  // a saved match restricts the matching
  const again = wide(720);
  assert.equal(
    applyReady(again, () => {}, { things: {}, places: {} }),
    null,
  );
  assert.equal(again.assets?.[0]?.ready, undefined);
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

// the still-picture check (#180) asks for a change in the picture at least every 3.5 s of a 5 s shot; a ready thing and a ready place breathe
// by themselves, which would hide a shot where nothing happens, so the stage holds their idle motion at 0 while that check draws
const STILL_CHECK = [5, 3.5, 0.002];
const hold = await openStage();
await hold.page.evaluate('window.useInk()');
await hold.page.evaluate(`window.useReady({ places: { lungs: 'lungs', vessel: 'vessel' } })`);
const stillOf = async (code: string, background: string) => {
  const tl = {
    W: 1080,
    H: 1920,
    fps: 30,
    total: 8,
    pixel: 0,
    captions: 'phrases',
    plate: true,
    ink: true,
    ready: { places: { lungs: 'lungs', vessel: 'vessel' } },
    field: '#f3ead6',
    zoom: 0,
    kit: KIT,
    shots: [],
    assets: [
      { id: 'haemoglobin', w: 720, h: 700, code: library().assetCode('haemoglobin'), poses: null },
    ],
  };
  const sh = {
    start: 10,
    dur: 8,
    background,
    lines: [
      {
        who: 'narrator',
        text: 'The cell fills up with oxygen and moves on now',
        start: 0.2,
        end: 5,
      },
    ],
  };
  const ck = {
    hero: 'haemoglobin',
    heroBox: await hold.page.evaluate(
      `window.validateAsset(${JSON.stringify(tl.assets[0]?.code)}, ${JSON.stringify({ id: 'haemoglobin', w: 720, h: 700, states: [{ seats: 0 }] })}, ${JSON.stringify(KIT)}).box`,
    ),
    heroWidth: [0.5, 0.85],
    heroCentreY: [900, 1060],
    labels: 'from narration',
    uses: ['haemoglobin'],
    scenery: [],
    carryIn: [],
    carryOut: [],
    still: STILL_CHECK,
  };
  return hold.page.evaluate(
    `(() => { const r = window.validateShot(${JSON.stringify(code)}, ${JSON.stringify(sh)}, ${JSON.stringify(tl)}, ${JSON.stringify(ck)}); return { errors: r.errors, still: r.still }; })()`,
  ) as Promise<{ errors: string[]; still: { gap: number } | null }>;
};
const doing = (p: string) =>
  `function draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt, 'lungs'); h.asset('haemoglobin', 540, 980, 0.95, { ${p} }); }`;

await test('a ready hero doing nothing for 8 s is flagged by the still-picture check, one that acts is not', async () => {
  for (const bg of ['lungs', 'elsewhere']) {
    const none = await stillOf(doing('seats: 0').replace("'lungs'", `'${bg}'`), bg);
    assert.deepEqual(none.errors, [], bg);
    assert.ok(
      none.still && none.still.gap >= 7,
      `${bg}: nothing happens, ${JSON.stringify(none.still)}`,
    );
    const acts = await stillOf(
      doing('seats: h.easeInOut(h.clamp((lt - 0.5) / 6)) * 4').replace("'lungs'", `'${bg}'`),
      bg,
    );
    assert.deepEqual(acts.errors, [], bg);
    assert.equal(acts.still, null, `${bg}: the seats fill all along`);
  }
});

await test('a param the ready drawing does not have is an error naming the real ones while a shot is checked', async () => {
  const r = await stillOf(doing('slots_filled: 2'), 'lungs');
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0] ?? '', /no param "slots_filled".*seats, loose/);
  const ok = await stillOf(doing('seats: 2, line: 0'), 'lungs');
  assert.deepEqual(ok.errors, []);
});

await hold.close();

await on.close();
await off.close();
