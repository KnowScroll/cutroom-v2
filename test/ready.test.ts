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
  // the second slice: space things, and the names the first slice missed
  for (const [id, want] of [
    ['earth', 'earth'],
    ['the_moon', 'moon'],
    ['sun', 'sun'],
    ['red_giant', 'star'],
    ['white_dwarf', 'star'],
    ['black_hole', 'black_hole'],
    ['haemoglobin_carrier', 'haemoglobin'],
  ] as const)
    assert.equal(thing(id), want, id);
  for (const id of [
    'globe',
    'earth_core',
    'moon_base',
    'star_shaped_cookie',
    'sun_cream',
    'black_hole_galaxy',
  ])
    assert.equal(thing(id), null, id);
  assert.equal(blocked('earth', 'a cutaway of the Earth'), 'cutaway');
  assert.equal(blocked('moon', 'a Moon pulling on the Earth sea'), 'moon');
  assert.equal(blocked('star', 'a star that explodes'), 'explod*');
  assert.equal(blocked('black_hole', 'two black holes in orbit'), 'two black holes');
  // a thing whose story needs it to change goes to the model
  for (const d of [
    'a swollen sun',
    'the Sun swells into a red giant',
    'a dying sun',
    'the sun cut open',
    'a collapsing sun',
    'a giant sun',
    'a dwarf sun',
  ])
    assert.equal(thing('sun', d), null, d);
  for (const d of ['the sun glows with a hot core', 'a flat disc of light'])
    assert.equal(thing('sun', d), 'sun', d);
  for (const d of [
    'the oceans bulge toward the Moon',
    'molten rock',
    'a frozen Earth',
    'the mantle',
  ])
    assert.equal(thing('earth', d), null, d);
  assert.equal(
    thing('earth', 'a flat blue ball with a core of heat'),
    null,
    'core is blocked on Earth, flat is not',
  );
  assert.equal(thing('earth', 'a flat map'), null);
  for (const d of [
    'a neutron star',
    'a pulsar',
    'inside a cloud',
    'it collapses',
    'next to a black hole',
    'a pointed star',
  ])
    assert.equal(thing('star', d), null, d);
  for (const id of ['red_giant', 'white_dwarf', 'blue_star'])
    assert.equal(thing(id, 'a hot glowing ball'), 'star', id);
  // a place reads its description too: an underwater ocean, a sea wall, a room called space
  const placeOf = (name: string, description: string) => {
    const why: { blocked?: { place: string; word: string } } = {};
    return lib.matchPlace({ name, description }, 'ink', why) ?? why.blocked?.word;
  };
  assert.equal(placeOf('sea', 'a calm sea with a sandy shore'), 'sea');
  assert.equal(placeOf('sea', 'an underwater ocean with fish'), 'underwater');
  assert.equal(placeOf('ocean', 'the sea wall of a harbour'), 'sea wall');
  assert.equal(placeOf('space', 'a room on a space station'), 'room');
  assert.equal(placeOf('space', 'deep space with a few stars'), 'space');
  // from the review of the first slice: left and single lung, a crescent red cell, smooth and heart muscle cells; "above the diaphragm" is fine
  assert.equal(blocked('lungs', 'the left lung'), 'left lung');
  assert.equal(blocked('lungs', 'a single lung'), 'single lung');
  assert.equal(blocked('lungs', 'the lungs sit above the diaphragm'), 'lungs');
  assert.equal(blocked('red_cell', 'a crescent shaped cell'), 'crescent*');
  assert.equal(blocked('muscle_cell', 'a smooth muscle cell'), 'smooth*');
  assert.equal(blocked('muscle_cell', 'a heart muscle cell'), 'heart');
  for (const name of ['lungs_tissue', 'lung_alveoli', 'lung_airway'])
    assert.equal(lib.matchPlace({ name }), 'lungs', name);
  for (const name of ['blood_cell_interior', 'tissue_capillary'])
    assert.equal(lib.matchPlace({ name }), 'vessel', name);
  for (const name of ['space', 'outer_space', 'star_field', 'deep_space'])
    assert.equal(lib.matchPlace({ name }), 'space', name);
  for (const name of ['sea', 'ocean', 'shore', 'sea_shore', 'beach', 'coast'])
    assert.equal(lib.matchPlace({ name }), 'sea', name);
  for (const name of ['space_station', 'sea_level_chart', 'beach_ball'])
    assert.equal(lib.matchPlace({ name }), null, name);
  assert.equal(lib.matchPlace({ name: 'lungs' }), 'lungs');
  assert.equal(lib.matchPlace({ name: 'inside_the_lungs' }), 'lungs');
  assert.equal(lib.matchPlace({ name: 'blood_vessel' }), 'vessel');
  for (const name of ['tissue', 'tissues', 'body_tissue', 'active_tissue', 'body_cells'])
    assert.equal(lib.matchPlace({ name }), 'tissue', name);
  for (const name of ['muscle', 'muscle_tissue', 'active_muscle', 'leg_muscle'])
    assert.equal(lib.matchPlace({ name }), 'muscle', name);
  for (const name of ['chart_field', 'brick_wall', 'tissue_paper', 'seasick'])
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
  assert.match(String(hb.code), /h\.ready\("haemoglobin", p, "haemoglobin"\)/);
  assert.deepEqual(carry(0), { seats: 2 });
  assert.deepEqual(carry(1), { pose: 'run' });
  assert.equal(asset(1)?.ready, undefined);
  assert.equal(asset(2)?.ready, undefined);
  assert.deepEqual(spec, {
    arranged: true,
    look: 'ink',
    places: { lungs: 'lungs', tissue: 'tissue' },
    things: { haemoglobin: 'haemoglobin' },
  });
  assert.equal(lines.length, 3);
  assert.equal(applyReady({ assets: [{ id: 'kettle', kind: 'prop' }] }), null);
  // the soft look (kurzgesagt) says in the description what radius the shots scale from, and the spec names the look
  const flatPlan: ReadyPlan = {
    assets: [
      { id: 'the_earth', kind: 'prop', w: 800 },
      { id: 'heart', kind: 'prop' },
    ],
  };
  const flatSpec = applyReady(flatPlan, () => {}, null, 'soft');
  assert.equal(flatSpec?.look, 'soft');
  assert.equal(lib.matchPlace({ name: 'space' }, 'soft'), null, "kurzgesagt's own space is kept");
  assert.equal(lib.matchPlace({ name: 'space' }, 'ink'), 'space');
  assert.equal(lib.matchPlace({ name: 'sea' }, 'soft'), 'sea');
  assert.match(String(flatPlan.assets?.[0]?.description), /radius is 272 px at scale 1.*R \/ 272/);
  assert.match(String(flatPlan.assets?.[1]?.description), /radius is 272 px/);
  assert.match(String(flatPlan.assets?.[0]?.code), /h\.ready\("earth", p, "the_earth"\)/);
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

await test('only breakdown-explainer and kurzgesagt switch ready drawings on', () => {
  const dir = path.join(import.meta.dirname, '..', 'templates');
  const on = fs
    .readdirSync(dir)
    .filter(
      (f) =>
        f.endsWith('.md') &&
        /^ready drawings:\s*on\s*$/m.test(fs.readFileSync(path.join(dir, f), 'utf8')),
    );
  assert.deepEqual(on, ['breakdown-explainer.md', 'kurzgesagt.md']);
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
  `window.useReady({ places: { cave: 'lungs', pipe_a: 'vessel', fibres: 'muscle', void: 'space', shore: 'sea' } })`,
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
  for (const name of ['cave', 'pipe_a', 'fibres', 'void', 'shore']) {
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

const KURZ = { bg: '#0b072e', night: '#1b1454', accent: '#8d7eff', accent2: '#52ef98', answer: '#ff3d74', check: '#ffc73a', ink: '#190a36', text: '#fafbff', tag_earth: '#43d98d', tag_moon: '#d6d9e8', tag_sun: '#f2a72b' }; // prettier-ignore
const softKit = `function makeKit(h) { return { palette: ${JSON.stringify(KURZ)}, font: (s, w) => w + ' ' + s + 'px Nunito', panel: () => {}, title: () => {}, bg: (ctx, lt, name) => { ctx.fillStyle = '#123456'; ctx.fillRect(0, 0, 1080, 1920); } }; }`;
const flat = await openStage();
await flat.page.evaluate(
  `window.useReady({ look: 'soft', places: { space: 'space', sea: 'sea' } })`,
);
const softPlan: ReadyPlan = {
  assets: [
    ...Object.keys(lib.THINGS).map((id) => ({
      id: id === 'water' ? 'water_molecule' : id,
      kind: 'prop',
    })),
    ...['red_giant', 'white_dwarf', 'blue_star'].map((id) => ({ id, kind: 'prop' })),
  ],
};
const softSpec = applyReady(softPlan, () => {}, null, 'soft');
await flat.page.evaluate(`window.useReady(${JSON.stringify(softSpec)})`);
const sizeOf = (a: { w?: unknown; h?: unknown; code?: unknown; id: string }) => ({ id: a.id, w: a.w, h: a.h, code: a.code, poses: null }); // prettier-ignore
await test('the soft look (no outline, the kit palette): every thing draws in every state inside its box, and its places fill the frame', async () => {
  for (const a of softPlan.assets ?? []) {
    const id = String(softSpec?.things[a.id]);
    const t = lib.THINGS[id];
    const r = (await flat.page.evaluate(
      `window.validateAsset(${JSON.stringify(a.code)}, ${JSON.stringify({ id: a.id, w: a.w, h: a.h, states: t?.states })}, ${JSON.stringify(softKit)}, { assetText: 'none' })`,
    )) as Verdict;
    assert.deepEqual(r.errors, [], a.id);
  }
  await flat.page.evaluate(
    `window.validateKit(${JSON.stringify(softKit)}, { palette: ${JSON.stringify(KURZ)}, backgrounds: [] }, {})`,
  );
  for (const name of ['space', 'sea']) {
    const black = await flat.page.evaluate(
      `(() => { ctx.reset(); ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, 1080, 1920); KIT.bg(ctx, 1.3, ${JSON.stringify(name)}); const d = ctx.getImageData(0, 0, 1080, 1920).data; let n = 0; for (let i = 0; i < d.length; i += 4 * 97) if (d[i] + d[i + 1] + d[i + 2] === 0) n++; return n; })()`,
    );
    assert.equal(black, 0, name);
  }
});

await test('the soft look: R 250 draws a disc of radius 250 (measured on the drawn pixels) and the other things half their longest side 250', async () => {
  const tl = { W: 1080, H: 1920, fps: 30, total: 5, pixel: 0, captions: 'phrases', ready: softSpec, kit: softKit, assets: (softPlan.assets ?? []).map(sizeOf), shots: [{ start: 0, dur: 5, lines: [], background: 'space', code: 'function draw(ctx,lt,sh,h,kit){}' }] }; // prettier-ignore
  await flat.page.evaluate(`window.setup(${JSON.stringify(tl)})`);
  // the drawn disc: draw on black and on white; a pixel is part of the disc when under 40% of the background shows through it; its radius is the one of a circle with that area
  // and the distance of its farthest pixel along the four axes (a glow under 50% opaque is not the disc)
  const disc = (id: string, scale: string) =>
    flat.page.evaluate(
      `(() => { const shot = bg => { ctx.reset(); ctx.fillStyle = bg; ctx.fillRect(0, 0, 1080, 1920); HK.asset(${JSON.stringify(id)}, 540, 1000, ${scale}, {}); return ctx.getImageData(0, 0, 1080, 1920).data; };
        const k = shot('#000000'), w = shot('#ffffff'); let n = 0, far = 0;
        for (let y = 0; y < 1920; y++) for (let x = 0; x < 1080; x++) { const i = (y * 1080 + x) * 4; if (w[i] - k[i] + w[i + 1] - k[i + 1] + w[i + 2] - k[i + 2] < 306) { n++; if (y === 1000 || x === 540) far = Math.max(far, Math.abs(x - 540), Math.abs(y - 1000)); } }
        return [Math.sqrt(n / Math.PI), far]; })()`,
    ) as Promise<number[]>;
  for (const id of ['earth', 'moon', 'sun', 'star']) {
    const [area = 0, far = 0] = await disc(id, '250 / 272');
    assert.ok(
      Math.abs(area - 250) < 10 && Math.abs(far - 250) < 10,
      `${id}: R 250 draws a disc of radius ${area.toFixed(0)} (edge at ${String(far)})`,
    );
  }
  // the black hole: the black disc is the dark pixels straight up from the centre; the description gives the scale for it
  const hole = softPlan.assets?.find((a) => a.id === 'black_hole');
  const [, R = '0'] = /scale R \/ (\d+)/.exec(String(hole?.description)) ?? [];
  assert.match(String(hole?.description), /gas then reaches 3\.2 times R/);
  const up = (await flat.page.evaluate(
    `(() => { ctx.reset(); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 1080, 1920); HK.asset('black_hole', 540, 1000, 250 / ${R}, {}); const d = ctx.getImageData(540, 0, 1, 1000).data; let y = 999; while (y > 0 && d[y * 4] + d[y * 4 + 1] + d[y * 4 + 2] < 150) y--; return 1000 - y; })()`,
  )) as number;
  assert.ok(
    Math.abs(up - 250) < 10,
    `black_hole: scale 250 / ${R} draws a black disc of radius ${String(up)}`,
  );
  for (const a of softPlan.assets ?? []) {
    if (['earth', 'moon', 'sun', 'star', 'black_hole'].includes(a.id)) continue;
    assert.match(String(a.description), /radius is 272 px at scale 1.*R \/ 272/, a.id);
    const b = (await flat.page.evaluate(
      `(() => { const q = HK.asset(${JSON.stringify(a.id)}, 540, 1000, 250 / 272, {}); return [q.x0, q.x1, q.y0, q.y1]; })()`,
    )) as number[];
    const r = Math.max((b[1] ?? 0) - (b[0] ?? 0), (b[3] ?? 0) - (b[2] ?? 0)) / 2;
    assert.ok(Math.abs(r - 250) < 10, `${a.id}: R 250 draws ${String(Math.round(r))}`);
  }
});

await test("a star's heat follows its id, and a longitude or a phase goes round", async () => {
  const px = (id: string, who: string, p: string) =>
    flat.page.evaluate(
      `(() => { ctx.reset(); ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, 1080, 1920); ctx.save(); ctx.translate(540, 960); HK.ready(${JSON.stringify(id)}, ${p}, ${JSON.stringify(who)}); ctx.restore(); const d = ctx.getImageData(540 + 150, 960, 1, 1).data; return [d[0], d[1], d[2]]; })()`,
    ) as Promise<number[]>;
  const [rr = 0, , rb = 0] = await px('star', 'red_giant', '{ t: 0 }');
  const [br = 0, , bb = 0] = await px('star', 'blue_star', '{ t: 0 }');
  const [wr = 0, , wb = 0] = await px('star', 'white_dwarf', '{ t: 0 }');
  assert.ok(rr > rb + 60, 'a red giant is red');
  assert.ok(bb > br + 20, 'a blue star is blue');
  assert.ok(Math.abs(wr - wb) < 40 && wr > 200, 'a white dwarf is white');
  const hash = (id: string, p: string) =>
    flat.page.evaluate(
      `(() => { ctx.reset(); ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, 1080, 1920); ctx.save(); ctx.translate(540, 960); HK.ready(${JSON.stringify(id)}, ${p}); ctx.restore(); const d = ctx.getImageData(240, 660, 600, 600).data; let h = 0; for (let i = 0; i < d.length; i++) h = (h * 31 + d[i]) | 0; return h; })()`,
    ) as Promise<number>;
  assert.equal(
    await hash('earth', '{ lon: 200, t: 0 }'),
    await hash('earth', '{ lon: -160, t: 0 }'),
  );
  assert.equal(await hash('moon', '{ phase: 1.25 }'), await hash('moon', '{ phase: 0.25 }'));
  assert.notEqual(await hash('moon', '{ phase: 0.5 }'), await hash('moon', '{ phase: 0.25 }'));
});
await flat.close();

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
      `window.validateAsset(${JSON.stringify(tl.assets[0]?.code)}, ${JSON.stringify({ id: 'haemoglobin', w: 720, h: 700, states: lib.THINGS.haemoglobin?.states })}, ${JSON.stringify(KIT)}).box`,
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
  assert.match(r.errors[0] ?? '', /no param "slots_filled".*: seats/);
  const ok = await stillOf(doing('seats: 2, line: 0'), 'lungs');
  assert.deepEqual(ok.errors, []);
});

await hold.close();

await on.close();
await off.close();
