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

// #199: run 20261216-111150 drew the sky as a blue helmet and the scattering of light as a ball with its name on it. The three light drawings are for
// the story of the colour of our own sky and for no other
const SKY_STORY =
  'Why is the sky blue? Air scatters blue light in all directions. At sunset the sky turns red.';
interface Why {
  blocked?: { thing: string; word: string };
  story?: { thing: string; word?: string; needs?: string };
}
await test('the light drawings answer to the names plans use, in the story of our own sky only (#199)', () => {
  const inStory = (id: string, description = '', said = SKY_STORY, why: Why = {}) =>
    lib.matchThing({ id, description, kind: 'prop' }, why, said);
  for (const [want, ids] of [
    ['sky', ['sky_colour', 'sky_color', 'sky', 'the_sky', 'blue_sky', 'daytime_sky']],
    ['light_scattering', ['sunlight_scattering', 'light_scattering', 'rayleigh_scattering']],
    ['sunbeam', ['sunbeam', 'sunlight', 'sun_ray', 'beam_of_sunlight']],
  ] as const)
    for (const id of ids) {
      assert.equal(inStory(id), want, id);
      assert.equal(thing(id), null, `${id}: no spoken lines, no match`);
    }
  for (const id of [
    'night_sky',
    'sky_scraper',
    'skyscraper',
    'sky_diver',
    'sunset_sky',
    'red_sky',
    'mars_sky',
    'sunlight_zone',
    'blue_sky_thinking',
    'light_bulb',
    'light_year',
    'light_beam',
    'beam_of_light',
    'white_light',
    'laser_beam',
    'scattering',
    'scattered_light',
    'air_scattering',
    'scattering_chamber',
    'scatter_plot',
    'sun_cream',
  ])
    // prettier-ignore
    assert.equal(inStory(id), null, id);

  // the lines must say sky, and blue, and one of scatter, bounce, sunset or red
  for (const [said, needs] of [
    ['Plants use sunlight to split water.', 'sky'],
    ['The sky is dark out here.', 'blue'],
    ['A blue balloon rises into the sky.', 'scatter, bounce, sunset or red'],
    ['When the Sun sets, its light crosses much more air.', 'sky'],
  ] as const)
    for (const id of ['sky', 'sunlight', 'sunlight_scattering']) {
      const why: Why = {};
      assert.equal(inStory(id, '', said, why), null, `${id}: ${said}`);
      assert.equal(why.story?.needs, needs, `${id}: ${said}`);
    }
  // another world, or a sky the drawing cannot show, in the lines or in the asset's own text
  for (const text of [
    'On Mars the sky is red.',
    'The pink sky of another planet',
    'The orange hazy sky of Jupiter',
    'green sky over Uranus',
    'Saturn fills the sky',
    'The sky of an exoplanet with two suns',
    'The black sky above the Moon',
    'A dark night',
    'A dark sky full of stars',
    'A dark sky with a single star',
    'A black sky with a galaxy',
    'a sky with constellations and the Big Dipper',
    'heavy clouds before a hurricane',
    'A tornado funnel hanging from a dark sky',
    'a thunderstorm',
    'heavy rain',
    'grey overcast sky',
    'an aurora',
    'a rainbow over a hill',
    'an eclipse',
    'The sky seen from space',
    'The sky as a transparent shell around the Earth',
    'Blue globe seen from above',
    'a thin atmosphere round the Earth',
  ])
    // prettier-ignore
    for (const id of ['sky', 'sunlight', 'sunlight_scattering']) {
      const why: Why = {};
      assert.equal(inStory(id, text), null, `${id}: ${text}`);
      assert.equal(inStory(id, '', `${SKY_STORY} ${text}`, why), null, `${id}: the lines say ${text}`); // prettier-ignore
      assert.ok(why.story?.word, text);
    }
  for (const fine of [
    'The Sun shines on the Earth.',
    'White light holds all the colours of the rainbow.',
  ])
    assert.equal(inStory('sky', '', `${SKY_STORY} ${fine}`), 'sky', fine);
  for (const [id, description] of [
    ['sky', 'A sky full of balloons'],
    ['sky', 'a layered slice of the atmosphere'],
    ['sky', 'the sea below it'],
    ['sunlight_scattering', 'a glass prism'],
    ['light_scattering', 'x-ray scattering off atoms'],
    ['light_scattering', 'xray photons'],
    ['light_scattering', 'sound waves scattering'],
    ['sunlight', 'rays falling on a green leaf'],
  ] as const)
    assert.equal(inStory(id, description), null, `${id}: ${description}`);

  // what the review tried: none of it matches in another story
  for (const [id, description] of [
    ["sunlight", "Bright golden rays falling on a green leaf, powering photosynthesis"],
    ["sunlight", "Golden rays arriving at the chloroplast, carrying energy"],
    ["sunlight", "Rays of sunlight that fall on a photovoltaic cell on a roof"],
    ["sunlight", "Warm parallel arrows striking a solar cell"],
    ["sunlight", "Parallel rays warming the ground of the Earth"],
    ["sunlight", "Wavy yellow arrows coming from the Sun to the Earth, some trapped by greenhouse gas"],
    ["sunlight", "A warm patch of light on skin making vitamin D"],
    ["sunlight", "three yellow arrows"],
    ["sunlight", "UV rays hitting a skin cell"],
    ["blue_sky_thinking", ""],
    ["blue_sky", "A clear blue sky with birds"],
    ["night_sky", ""],
    ["sky", "The butterscotch sky of the red planet"],
    ["sky", "A dark grey sky with heavy clouds before a hurricane"],
    ["sky", "A sky with a plane flying across"],
    ["sky", "a sky with a rocket climbing"],
    ["sky", "blue sky above a desert with pyramids"],
    ["sky", "A layered slice of the atmosphere from the ground to the edge of space"],
    ["sky", "The sky with the ozone layer"],
    ["sky", "A sky with two moons"],
    ["sunlight_zone", "top layer of the sea"],
    ["sunlight", "Light reaching down into the sea"],
    ["sunlight", "Light reaching down into the ocean, fading with depth"],
    ["light_beam", "A laser pointer beam"],
    ["light_beam", "A beam from a torch"],
    ["light_beam", "A photon beam fired at two slits"],
    ["light_beam", "A beam of light circling a black hole"],
    ["light_beam", "A pulse travelling down an optical fibre"],
    ["light_beam", "Light beam from a projector"],
    ["light_beam", "light passing from air to glass"],
    ["light_beam", "A red beam"],
    ["light_beam", "A beam crossing a train carriage as seen by Einstein"],
    ["light_beam", "a beam of light racing round the Earth"],
    ["beam_of_light", "light from a distant galaxy"],
    ["light_beam", "a pulse of light travelling through fibre glass cable"],
    ["white_light", "LED screen pixel mix red green blue"],
    ["white_light", "an LED"],
    ["light_scattering", "Light scattering off fat in skin"],
    ["light_scattering", "light bouncing off paint pigment"],
    ["light_scattering", "Light in the sea, blue"],
    ["light_scattering", "Light in the ocean scattering"],
    ["light_scattering", "light scattered by feathers of a blue jay"],
    ["light_scattering", "Sound waves scattering"],
    ["light_scattering", "light scattered in the iris of a blue eye"],
    ["scattered_light", "light scattered off dust"],
    ["sunlight_scattering", "A prism"],
    ["scattered_light", "Headlights in fog"],
    ["the_sky", "A wide band of blue"],
    ["sky", "The sky as a transparent shell around the Earth, seen from far away"],
    ["sky", "a round planet with a thin blue atmosphere"],
    ["sky", "a half dome, with a red side"],
    ["sunlight", "A round yellow Sun with rays"],
    ["sunlight", "White beam entering the atmosphere, splitting to red, green, blue"],
  ] as const) // prettier-ignore
    assert.equal(inStory(id, description, 'Plants use sunlight, and blue light, to split water.'), null, `${id}: ${description}`); // prettier-ignore

  // the words of that run's plan, and the library's own (a matched asset is matched again when a run goes on)
  assert.equal(
    inStory(
      'sky_colour',
      'A broad, rounded dome representing the sky itself above the landscape, with pale cloud bands near the lower edge, changing from a simple blue arch to a red-orange sunset dome.',
    ),
    'sky',
  );
  assert.equal(
    lib.matchThing(
      {
        id: 'sunlight_scattering',
        description:
          'A single broad white sunbeam formed from a rounded rectangular shaft. Its ends can be redirected into several outward arms, making scattering visible.',
        params: [{ name: 'bend', description: 'how far the light paths curve and separate' }],
        states: [{ bend: 0.75, colour: 'blue' }],
      },
      {},
      SKY_STORY,
    ),
    'light_scattering',
  );
  for (const id of ['sky', 'light_scattering', 'sunbeam']) {
    const t = lib.THINGS[id];
    const own = { id, description: t?.description ?? '', params: t?.params };
    assert.equal(lib.matchThing(own, {}, SKY_STORY), id);
  }

  // the engine's own step reads the lines of the plan's shots, and says why when the model draws it
  const plan = (text: string): ReadyPlan => ({
    assets: [{ id: 'sky_colour', kind: 'prop' }],
    shots: [{ lines: [{ who: 'narrator', text }] }],
  });
  const log: string[] = [];
  assert.equal(applyReady(plan(SKY_STORY))?.things['sky_colour'], 'sky');
  assert.equal(applyReady(plan(`${SKY_STORY} That is the air of our planet.`))?.things['sky_colour'], 'sky'); // prettier-ignore
  assert.equal(applyReady(plan('The sky here is pink, not blue, and the red planet is cold.'), (l) => log.push(l)), null); // prettier-ignore
  assert.equal(
    applyReady(plan('The sky is dark.'), (l) => log.push(l)),
    null,
  );
  assert.match(log[0] ?? '', /sky_colour: not a ready drawing.*names "planet".*the model draws it/);
  assert.match(log[1] ?? '', /the lines never say blue/);

  // the story is about the sky from its first shot, and not about smoke, eyes, feathers, ice or the sea
  const story = (id: string, description: string, texts: readonly string[]) =>
    applyReady({
      assets: [{ id, kind: 'prop', description }],
      shots: texts.map((text) => ({ lines: [{ who: 'narrator', text }] })),
    })?.things[id];
  const beam = 'A beam of sunlight crossing the air';
  for (const [id, description, texts] of [
    [
      'light_scattering',
      beam,
      [
        'Why is the sea blue?',
        'It is not a mirror of the sky.',
        'Water absorbs red light, and blue light scatters back to you.',
      ],
    ],
    [
      'light_scattering',
      beam,
      [
        'Why are some eyes blue?',
        'They are blue for the same reason the sky is.',
        'Tiny fibres scatter blue light back.',
      ],
    ],
    [
      'light_scattering',
      'White light entering the iris',
      ['Blue eyes and the blue sky scatter light.'],
    ],
    [
      'light_scattering',
      'Light hitting tiny air pockets inside a feather',
      ['A blue jay scatters light like the sky.'],
    ],
    [
      'light_scattering',
      'Light bouncing between ice grains',
      ['Why is old ice blue like the sky?', 'Ice absorbs red light, and blue bounces back out.'],
    ],
    [
      'light_scattering',
      'Light inside a glacier',
      ['Why is it blue like the sky?', 'Red is absorbed.'],
    ],
    [
      'light_scattering',
      'Blue light coming back out of the water',
      ['The blue sky and the sea scatter light.'],
    ],
    [
      'sky',
      'A deep orange dome',
      [
        'One morning the sky over the city was orange, not blue.',
        'Wildfire smoke scattered the light.',
      ],
    ],
    [
      'sky',
      'An orange sky over a dead coast',
      [
        'Three billion years ago the sky was orange, not blue.',
        'Methane haze scattered the light.',
      ],
    ],
    ['sky', 'A hazy dome', ['The sky was orange, not blue, and the light scattered.']],
    ['sky', 'A dome', ['The blue sky turned red in a dust storm.']],
    ['sky', 'A dome', ['Smog scatters light, so the sky is not blue.']],
  ] as const)
    // prettier-ignore
    assert.equal(story(id, description, texts), undefined, texts.join(' '));
  // three ways to open the story, as narrations do
  for (const texts of [
    [
      'Every clear day you walk around under a huge blue ceiling. But who painted the sky?',
      'Short blue waves get scattered far more than long red ones.',
    ],
    [
      'Look up at noon: blue. Look again at sunset: red.',
      'They scatter blue about four times more than red.',
      'So the daytime sky glows blue.',
    ],
    ['Why does the sky turn red when the Sun goes down?', 'At midday it is blue.'],
  ] as const)
    // prettier-ignore
    for (const [id, want] of [['sky', 'sky'], ['light_scattering', 'light_scattering'], ['sunlight', 'sunbeam']] as const) // prettier-ignore
      assert.equal(story(id, beam, texts), want, `${id}: ${texts[0]}`);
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

// #199: the change must be seen with the sound off, so it is measured on the drawn pixels
await test('light: blue is thrown aside, a long way leaves red; the sky turns from blue to red; a beam opens from red to violet', async () => {
  // the mean colour of a w x h box round each point [x, y] of the drawing, and how many pixels above and below the beam are the blue of thrown light, left and right
  const look = (id: string, p: string, at: [number, number][]) =>
    on.page.evaluate(
      `(() => { ctx.reset(); ctx.fillStyle = '#fffaf0'; ctx.fillRect(0, 0, 1080, 1920); ctx.save(); ctx.translate(540, 960); HK.ready(${JSON.stringify(id)}, ${p}); ctx.restore();
        const mean = ([x, y]) => { const d = ctx.getImageData(540 + x - 5, 960 + y - 5, 10, 10).data, m = [0, 0, 0]; for (let i = 0; i < d.length; i++) if (i % 4 < 3) m[i % 4] += d[i] / 100; return m; };
        const d = ctx.getImageData(0, 0, 1080, 1920).data, blue = [0, 0]; for (let i = 0; i < d.length; i += 4) if (d[i] < 90 && d[i + 1] > 90 && d[i + 1] < 160 && d[i + 2] > 230) if (Math.abs(Math.floor(i / 4320) - 960) > 75) blue[(i / 4) % 1080 < 540 ? 0 : 1]++;
        return { colours: ${JSON.stringify(at)}.map(mean), blue }; })()`,
    ) as Promise<{ colours: [number, number, number][]; blue: [number, number] }>;
  // along the red stripe (it starts at the Sun), the upper and the lower edge of the blue stripe before the person, and a place where only a long way has air
  const red4: [number, number][] = [-180, -100, 0, 115, 230].map((x) => [x, -44]);
  const places: [number, number][] = [...red4, [225, 28], [225, 42], [-20, -200]];
  const isRed = (c?: number[]) => !!c && (c[0] ?? 0) > 200 && (c[1] ?? 255) < 125 && (c[2] ?? 255) < 125; // prettier-ignore
  const isBlue = (c?: number[]) => !!c && (c[2] ?? 0) > 230 && (c[0] ?? 255) < 100;
  const scattering = async (p: string) => {
    const { colours, blue } = await look('light_scattering', p, places);
    assert.ok(colours.slice(0, 5).every(isRed), `${p}: red goes straight through ${JSON.stringify(colours)}`); // prettier-ignore
    const [top, bottom, air = [0, 0, 0]] = colours.slice(5);
    return { top: isBlue(top), bottom: isBlue(bottom), air: air[2] > 200, thrown: blue };
  };
  const none = await scattering('{ scatter: 0, path: 1 }');
  const short = await scattering('{ scatter: 1, path: 0 }');
  const long = await scattering('{ scatter: 1, path: 1 }');
  assert.deepEqual([none.top, none.bottom, none.thrown], [true, true, [0, 0]], 'nothing is thrown aside'); // prettier-ignore
  assert.deepEqual([short.top, short.bottom], [true, false], 'a short way costs some of the blue');
  assert.deepEqual([long.top, long.bottom], [false, false], 'a long way leaves no blue');
  assert.deepEqual([short.air, long.air], [false, true], 'a long way has much more air');
  assert.ok(short.thrown[1] > 5000, `blue is thrown aside ${JSON.stringify(short.thrown)}`);
  assert.ok(long.thrown[0] > 2 * long.thrown[1], `most blue goes early ${JSON.stringify(long.thrown)}`); // prettier-ignore

  let red = -1;
  for (const s of [0, 0.25, 0.5, 0.75, 1]) {
    const r = await look('sky', `{ sunset: ${String(s)} }`, [[0, -340], [-60, 40]]); // prettier-ignore
    const [top = [0, 0, 0], low = [0, 0, 0]] = r.colours;
    assert.ok(top[2] > top[0] + 60, `sunset ${String(s)}: blue high up`);
    assert.ok(low[0] - low[2] > red || s === 0, `sunset ${String(s)}: redder than before`);
    red = low[0] - low[2];
    if (s === 0) assert.ok(red < -40, 'by day the sky is blue');
  }
  assert.ok(red > 120, 'at sunset it is red near the horizon');

  // across the far end of the beam (turned by 0.5): the colour each band is nearest to, from the top
  const across = [-92, -55, -18, 18, 55, 92].map((v): [number, number] => [300 * Math.cos(0.5) - v * Math.sin(0.5), 300 * Math.sin(0.5) + v * Math.cos(0.5)]); // prettier-ignore
  const hue = ([r, g, b]: [number, number, number]) => { const hi = Math.max(r, g, b), d = hi - Math.min(r, g, b) || 1; return Math.round(60 * (hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d)); }; // prettier-ignore
  const open = (await look('sunbeam', '{ colours: 1 }', across)).colours.map(hue);
  assert.deepEqual(open, [...open].sort((a, b) => a - b), 'red, orange, yellow, green, blue, violet'); // prettier-ignore
  assert.ok((open[0] ?? 99) < 15 && (open[5] ?? 0) > 250, JSON.stringify(open));
  const shut = (await look('sunbeam', '{ colours: 0 }', across)).colours.map(hue);
  assert.ok(
    shut.every((h) => h > 35 && h < 60),
    `one white-yellow beam ${JSON.stringify(shut)}`,
  );
});

const KURZ = { bg: '#0b072e', night: '#1b1454', accent: '#8d7eff', accent2: '#52ef98', answer: '#ff3d74', check: '#ffc73a', ink: '#190a36', text: '#fafbff', tag_earth: '#43d98d', tag_moon: '#d6d9e8', tag_sun: '#f2a72b' }; // prettier-ignore
const softKit = `function makeKit(h) { return { palette: ${JSON.stringify(KURZ)}, font: (s, w) => w + ' ' + s + 'px Nunito', panel: () => {}, title: () => {}, bg: (ctx, lt, name) => { ctx.fillStyle = '#123456'; ctx.fillRect(0, 0, 1080, 1920); } }; }`;
const flat = await openStage();
await flat.page.evaluate(
  `window.useReady({ look: 'soft', places: { space: 'space', sea: 'sea' } })`,
);
const softPlan: ReadyPlan = {
  shots: [{ lines: [{ who: 'narrator', text: SKY_STORY }] }],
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
