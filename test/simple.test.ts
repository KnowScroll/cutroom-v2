// cutroom-v2 #191 (D31): the simple version of a scene made by code (engine/simple.mjs). Its words are the line's own and its picture does what the
// line says; the real engine runs it in test/repair.test.ts and test/chart-notes.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  actionOf,
  labelOf,
  mainSubject,
  mendKit,
  plainAsset,
  plainKit,
  shotCandidates,
  simplifyPlan,
  type SimplePlan,
  type SimpleShot,
} from '../engine/simple.mjs';
import { shotChecks } from '../engine/plan_checks.mjs';
import { takeReady } from '../engine/ready.mjs';
import { KIT, openStage } from './fixtures/stage.ts';

const say = (text: string, cue = ''): SimpleShot => ({
  lines: [{ who: 'narrator', text }],
  ...(cue ? { cue: { word: cue, show: 'x' } } : {}),
});
const label = (text: string, cue = ''): string | undefined => labelOf(say(text, cue))[0]?.[0]?.text;

await test('the label is the words around the cue word, with its whole number and its "not"', () => {
  assert.equal(
    label('For ten thousand Bitcoin, he bought two pizzas.', 'thousand'),
    'TEN THOUSAND BITCOIN',
  );
  assert.equal(
    label('Why does Iceland have thirty active volcanic systems?', 'thirty'),
    'THIRTY ACTIVE VOLCANIC SYSTEMS',
  );
  assert.match(label('The shell does not open at all.', 'open') ?? '', /NOT OPEN/);
  assert.match(label('Iceland sits on the Mid-Atlantic Ridge.', 'on') ?? '', /RIDGE|ICELAND/);
});

const haemoglobin: SimplePlan['assets'][number] = { id: 'haemoglobin', ready: 'haemoglobin' };
const seats = (text: string): unknown[] => {
  const shot = say(text);
  const a = actionOf(haemoglobin, shot, 0, { assets: [haemoglobin], shots: [shot] });
  return [a.from['seats'], ...a.moves.map((m) => m.to['seats'])];
};

await test('haemoglobin does what the line says: oxygen leaves in shots 7 and 8 of run 20261215-155748, and no other gas loads it', () => {
  assert.deepEqual(
    seats(
      'But in your active tissue, carbon dioxide binds to haemoglobin and changes its shape again. Now oxygen leaves for nearby cells.',
    ),
    [4, 1],
  );
  assert.deepEqual(
    seats('Carbon dioxide lowers your blood’s pH, and haemoglobin grips oxygen less tightly.'),
    [4, 1],
  );
  assert.deepEqual(
    seats('How does your blood grab oxygen in your lungs and let it go?'),
    [0, 4, 1],
  );
  assert.deepEqual(seats('The first oxygen molecule reaches haemoglobin and binds.'), [0, 1]);
  assert.deepEqual(
    seats('So haemoglobin fills all four places. It leaves with a full load of oxygen.'),
    [0, 4],
    'the blood leaves, not the oxygen',
  );
  assert.deepEqual(seats('Haemoglobin does not release oxygen here.'), [4], 'a "not" is no change');
  // lines of the recorded Reels that an earlier word list read backwards, and a few like them
  for (const [text, want] of [
    [
      'Your blood grabs oxygen in your lungs; carbon dioxide makes haemoglobin release it in active tissue.',
      [0, 4, 1],
    ],
    [
      'Haemoglobin loads oxygen in your lungs, then changes shape in active tissue, letting oxygen enter your muscle cells.',
      [0, 4, 1],
    ],
    ['Loaded blood reaches active tissue, which makes carbon dioxide.', [4]],
    ['In your legs, oxygen is scarce. The first slips out.', [4, 3]],
    ['Losing that one changes the shape back. The other three come away easily.', [4, 3, 1]],
    ['Haemoglobin carries four oxygen molecules.', [4]],
    ['The muscle takes the oxygen from haemoglobin.', [4, 1]],
    ['The first oxygen is hard to bind. Then the other three bind more easily.', [0, 1, 4]],
    ['Carbon dioxide changes its shape, so its hold on oxygen becomes weaker.', [4, 1]],
    ['Your lungs release carbon dioxide.', [0]],
    ['Your red blood cells pick up oxygen in your lungs.', [0, 4]],
    ['In the lungs, red blood cells grab oxygen.', [0, 4]],
    ['Your muscle cells take the oxygen.', [4, 1]],
    ['Its carrier must fill in one place and let go in another.', [0, 4, 1]],
    ['Now it holds no oxygen at all.', [0]],
    ['Haemoglobin no longer holds oxygen.', [0]],
    ['It goes back to the lungs empty, carrying no oxygen.', [0]],
    [
      'When oxygen binds it opens. It holds oxygen less tightly here. Your blood grabs oxygen, then drops it off.',
      [4, 1, 4, 1],
    ],
  ] as const)
    assert.deepEqual(seats(text), want, text);
});

await test('a line that says nothing about the oxygen leaves haemoglobin as the story left it', () => {
  const shots = [say('In your lungs, haemoglobin fills.'), say('But active muscle is different.')];
  const [, second] = shots;
  assert.ok(second);
  const a = actionOf(haemoglobin, second, 1, { assets: [haemoglobin], shots });
  assert.deepEqual([a.from['seats'], a.moves], [4, []]);
});

// #199: the lines of run 20261216-111150, shot by shot
const SKY_LINES = [
  'Why does your sky change from blue to red? The Sun looks the same, but its light takes a different path.',
  'Light reaching your eyes has bounced around in the air. The sky sends it in different directions.',
  'Watch sunlight enter the air and bounce in different directions.',
  'Air scatters every colour differently. Short blue light bounces aside more easily than long red light.',
  'Blue light spreads across the whole daytime sky. That is why your sky looks blue.',
  'As the Sun gets low, its light crosses a much longer stretch of air.',
  'Along that long path, much of the blue and green light bounces away. Less stays in the direct sunlight.',
  'What stays is mostly red and orange. Your evening clouds catch that colour too.',
  'Your sky has not changed colour; the path has. By day, air sends blue light across the sky. At sunset, a longer path scatters away more blue, leaving red.',
];
// what a drawing does in shot i of these lines: its values, the word of each change, and for the scattering the way through the air
const actsIn = (
  id: string,
  texts: readonly string[],
  i: number,
): [unknown[], string[], unknown] => {
  const param = { sky: 'sunset', light_scattering: 'scatter', sunbeam: 'colours' }[id] ?? '';
  const asset = { id, ready: id };
  const shots = texts.map((t) => say(t));
  const shot = shots[i];
  assert.ok(shot);
  const a = actionOf(asset, shot, i, { assets: [asset], shots });
  return [
    [a.from[param], ...a.moves.map((m) => m.to[param])],
    a.moves.map((m) => (texts[i] ?? '').split(' ')[m.k] ?? ''),
    a.from['path'],
  ];
};
const acts = (id: string, text: string): unknown[] => actsIn(id, [text], 0)[0];
const check = (id: string, want: readonly (readonly [string, readonly number[]])[]): void => {
  for (const [text, values] of want) assert.deepEqual(acts(id, text), values, `${id}: ${text}`);
};

await test('the sky is blue until a line turns it red, on the word, and light scatters on "bounce" (#199)', () => {
  assert.deepEqual(
    SKY_LINES.map((_, i) => actsIn('sky', SKY_LINES, i).slice(0, 2)),
    [
      [[0, 1], ['to']],
      [[0], []],
      [[0], []],
      [[0], []],
      [[0], []],
      [[0, 1], ['Sun']],
      [[0], []],
      [[0, 1], ['mostly']],
      [[0, 1], ['sunset,']],
    ],
  );
  assert.deepEqual(
    SKY_LINES.map((_, i) => actsIn('light_scattering', SKY_LINES, i)),
    [
      [[0], [], 0],
      [[0, 1], ['bounced'], 0],
      [[0, 1], ['bounce'], 0],
      [[0, 1], ['scatters'], 0],
      [[0, 1], ['Blue'], 0],
      [[1], [], 1], // a low Sun: a long way through the air
      [[0, 1], ['bounces'], 1], // "that long path" goes on about it
      [[1], [], 1],
      [[0, 1], ['scatters'], 1],
    ],
  );
});

await test('only words that say the change itself turn the sky, a colour or a list of colours never does (#199)', () => {
  const [stays, turns] = [[0], [0, 1]] as const;
  check('sky', [
    ['Why is the sky blue by day and red at sunset?', turns],
    ['But why does it turn red at sunset?', turns],
    ['At sunset, the sky glows red. At noon, it is blue.', [0, 1, 0]],
    ['At sunset the sky is red. By day it is blue again.', [0, 1, 0]],
    ['Every evening the sky turns red.', turns],
    ['Every evening, the blue fades and the sky turns orange.', turns],
    ['At sunrise the sky is pink and gold.', turns],
    ['The Sun is low on the horizon.', turns],
    ['When the Sun is near the horizon, light crosses more air.', turns],
    ['When the Sun goes down, the sky turns red.', turns],
    ['When the Sun sets, its light crosses much more air.', turns],
    ['Light from the setting Sun crosses far more air.', turns],
    ['Low in the sky, the Sun looks orange.', turns],
    ['Blue sky by day, red sky by evening.', turns],
    ['Clouds glow orange and pink.', turns],
    ['The sky is blue, the sunset is red.', turns],
    ['That is why the sky is blue, and why sunsets are red.', turns],
    ['Look up at the sky on a clear day. It is bright blue.', stays],
    ['Why is the sky blue and not red?', stays],
    ['So why is the sky blue and not violet?', stays],
    ['The sky is not blue because of the sea.', stays],
    ['The sky is not red at noon.', stays],
    ['The sky is never red at noon.', stays],
    ['The daytime sky is blue because air scatters blue light.', stays],
    ['Red light travels straight through the air.', stays],
    ['Red light mostly passes straight through.', stays],
    ['Red and yellow light pass straight on.', stays],
    ['Red barely scatters, so you see blue.', stays],
    ['Red has a longer wavelength than blue.', stays],
    ['Red is scattered the least.', stays],
    ['Red, orange and yellow pass straight through.', stays],
    ['Red wavelengths are long, blue ones are short.', stays],
    ['Red stays in the beam.', stays],
    ['Red travels on almost untouched.', stays],
    ['Red keeps going.', stays],
    ['Only red reaches your eyes.', stays],
    ['What remains is the red.', stays],
    ['White light holds red, orange, yellow, green, blue and violet.', stays],
    ['Violet, blue, green, yellow, orange, red: sunlight holds them all.', stays],
    ['Sunlight is made of every colour, from red to violet.', stays],
    ['Sunlight is made of every colour, from violet to red.', stays],
    ['Blue light scatters ten times more than red.', stays],
    ['Blue is scattered more than orange or red.', stays],
    ['If air scattered red, the sky would be red.', stays],
    ['Without air the sky would be black, not blue.', stays],
    ['A red balloon floats into the blue sky.', stays],
    ['No sunset is the same.', stays],
    ['White sunlight is a mix of red, orange, yellow, green, blue and violet.', stays],
    ['Sunlight looks white, but it hides red, green and blue.', stays],
    ['Blue light has a shorter wavelength than red light.', stays],
    ['At dawn the sky is red too.', stays],
    ['The Sun sinks to the horizon.', stays],
    ['The Sun rises and the sky turns blue.', stays],
    ['The Sun is high and the sky is blue.', stays],
    ['By night the sky is black.', stays],
    ['Air is thin up there, and the sky turns black.', stays],
    ['A red car drives under the sky.', stays],
    ['The red planet has a blue sunset.', turns],
    ['On Mars the sky is red by day and blue at sunset.', turns],
    ['The Sun lowers its light.', stays],
    ['Sunset colours come from dust.', turns],
    ['The sky would be red if air scattered red light more.', stays],
    ['The sky looks blue in every direction, until evening comes.', stays],
    ['The lower the Sun, the longer the path.', stays],
    ['Light from the setting Sun crosses more air.', turns],
    ['Wait until sunset and the sky changes.', turns],
    ["Red sky at night, sailor's delight.", turns],
    ['The sky is blue all day, then red.', stays],
    ['Why is the sky blue? The answer is not the ocean.', stays],
    ['The sky is reddish.', stays],
    ['Sunsets are red for the same reason that the sky is blue.', turns],
    ['The same air that makes the sky blue makes sunsets red.', turns],
  ]);
});

await test('a sunbeam opens only when the line says colours with it (#199)', () => {
  const [stays, opens] = [[0], [0, 1]] as const;
  check('sunbeam', [
    ['White light is a mix of all the colours.', opens],
    ['Sunlight looks white, but it is a mix of every colour.', opens],
    ['White light is made of many colours.', opens],
    ['White light holds all the colours of the rainbow.', opens],
    ['It is every colour at once.', opens],
    ['Sunlight splits into its colours.', opens],
    ['Sunlight isn’t white. It is made of colours.', opens],
    ['Mix all the colours together and you get white light.', [0, 1, 0]],
    ['Sunlight looks white.', stays],
    ['Sunlight splits water molecules apart.', stays],
    ['Plants use sunlight to split water.', stays],
    ['Sunlight is made of tiny packets called photons.', stays],
    ['Sunlight is made of energy.', stays],
    ['Sunlight made from hydrogen fusion travels to Earth.', stays],
    ['Earth is separated from the Sun by 150 million kilometres.', stays],
    ['Different colours have different wavelengths.', stays],
    ['Sunlight is not one colour.', stays],
    ['White light holds red, orange, yellow, green, blue and violet.', stays],
    ['Sunlight reaches the air.', stays],
    ['It carries red, orange, yellow, green, blue and violet.', stays],
    ['Together the colours look white.', stays],
    ['Light from the Sun reaches Earth in eight minutes.', stays],
    ['Sunlight seems white, but it contains seven colours.', stays],
    ['The colours separate when they hit the air.', stays],
    ['Sunlight splits water molecules in the leaf.', stays],
    ['Sunlight splits into red, green and blue.', stays],
    ['No colour is missing from sunlight.', stays],
    ['Sunlight is made up of photons.', stays],
    ['Sunlight is not white at all: it is all the colours at once.', opens],
    ['White light is really many colours combined.', stays],
  ]);
});

await test('the long way is through the air or from a low Sun, never through space, and always ends with the light scattered (#199)', () => {
  for (const [text, scatter, path] of [
    ['Blue light scatters in all directions.', [0, 1], 0],
    ['Blue light is thrown aside.', [0, 1], 0],
    ['Red light does not scatter much.', [0], 0],
    ['Red light hardly scatters at all.', [0], 0],
    ['The light does not bounce.', [0], 0],
    ['With no air, light goes straight on.', [0], 0],
    ['Without air, nothing scatters.', [0], 0],
    ['The light spreads out from the Sun.', [0], 0],
    ['Sunlight travels in a straight line through space.', [0], 0],
    ['Sunlight crosses space, then hits the air and scatters.', [0, 1], 0],
    ['Sunlight has a long way to go from the Sun to us.', [0], 0],
    ['Sunlight has a long way to go through space before it meets the air.', [0], 0],
    ['It is a long journey of 150 million kilometres to Earth.', [0], 0],
    ['Red has a longer wavelength than blue.', [0], 0],
    ['Red light has long waves.', [0], 0],
    ['At noon, the path is short.', [0], 0],
    ['More air molecules meet the light.', [0], 0],
    ['From everywhere in the sky, blue reaches your eyes.', [1], 0],
    ['Light takes a longer path through the atmosphere.', [1], 1],
    ['The evening Sun sends its light through more air.', [1], 1],
    ['When the Sun sets, its light crosses much more air.', [1], 1],
    ['Light from the setting Sun crosses far more air.', [1], 1],
    ['When the Sun is near the horizon, its light crosses more air.', [1], 1],
    ['At sunset, the light has to cross more air, so the blue is scattered away.', [0, 1], 1],
    ['Red light barely scatters. Blue scatters a lot.', [0, 1], 0],
    ['Red light passes straight through without bouncing.', [0], 0],
    ['Air molecules scatter blue light more than red.', [0, 1], 0],
    ['Sunlight is made of many colours.', [0], 0],
    ['In space, light travels straight. In air, it scatters.', [0, 1], 0],
    ['Blue light scatters all over the sky.', [0, 1], 0],
    ['The blue is scattered out, and red is left.', [0, 1], 0],
    ['At noon, blue scatters. At sunset, the path is long and only red is left.', [0, 1], 1],
    ['The path is not longer.', [0], 0],
    ['Red has a longer wavelength, blue a shorter one.', [0], 0],
    ['Red is the only colour left.', [0], 0],
    ['Blue light gets scattered about ten times more.', [0, 1], 0],
    ['Blue strikes the molecules and flies off.', [0], 0],
    ['Tiny molecules of nitrogen and oxygen get in the way.', [0], 0],
    ['Blue light gets absorbed and sent out again in every direction.', [0, 1], 0],
    ['This is called Rayleigh scattering.', [0, 1], 0],
    ['Scientists call this scattering.', [0, 1], 0],
    ['Lord Rayleigh worked out why in 1871.', [0], 0],
    ['More air means more scattering.', [0, 1], 0],
    ['Blue comes at you from every side.', [1], 0],
    ['Your eyes see the scattered blue light.', [0, 1], 0],
    ['Only blue light is scattered; red goes on.', [0, 1], 0],
    ['Without scattering, the sky would be black.', [0], 0],
    ['The Moon has no air, so nothing scatters the light and its sky is black.', [0], 0],
    ['By the time it reaches you, only red and orange remain.', [0], 0],
    ['The Sun sets, and the light must cross forty times more air.', [1], 1],
  ] as const) {
    const [values, , way] = actsIn('light_scattering', [text], 0);
    assert.deepEqual([values, way], [scatter, path], text);
  }
});

await test('the long way stays until a line is about the day, whatever shots come between (#199)', () => {
  const air = 'sunlight_scattering';
  const sky = 'sky_colour';
  // [what the shot shows, its line, the way through the air when it shows the scattering]
  type Shown = readonly [string, string, number?];
  const ways = (shown: readonly Shown[], simple = false): void => {
    const assets = [
      { id: sky, ready: 'sky' },
      { id: air, ready: 'light_scattering' },
      { id: 'sun', ready: 'sun' },
    ];
    const shots = shown.map(([id, text]): SimpleShot => ({ ...say(text), uses: id.split(' ') }));
    const plan: SimplePlan = { assets, shots };
    if (simple) for (const i of shots.keys()) simplifyPlan(plan, i, 'refused twice');
    for (const [i, [, text, way]] of shown.entries()) {
      const shot = shots[i];
      if (way === undefined || !shot) continue;
      const a = actionOf({ id: air, ready: 'light_scattering' }, shot, i, plan);
      assert.equal(a.from['path'], way, `${text} (simple: ${String(simple)})`);
      if (way === 1) assert.equal((a.moves.at(-1)?.to ?? a.from)['scatter'], 1, text);
    }
  };
  const stories: readonly (readonly Shown[])[] = [
    [
      [sky, 'Why is the sky blue, and red at sunset?'], // a sunset that another drawing shows starts nothing
      [air, 'Air scatters blue light in all directions.', 0],
      [air, 'Near sunset, light has to cross a lot more air to reach you.', 1],
      [air, 'Most of the blue is scattered out along the way, and the reds and oranges come through.', 1], // prettier-ignore
    ],
    [
      [air, 'The Sun is low, and its light takes a longer path through the air.', 1],
      [air, 'By the time it gets to you, the blue has been scattered away.', 1],
      [sky, 'Only red and orange are left, and the sky turns red.'],
      [air, 'Nearly nothing blue is in the beam.', 1],
      [air, 'By day, the light comes straight down.', 0],
      [air, 'Blue light scatters everywhere.', 0],
    ],
    [
      [air, 'As the Sun sets, its light passes through about forty times more air.', 1],
      [air, 'Nearly all the blue is lost before it reaches you.', 1],
      [sky, 'At noon the sky is blue.'],
      [air, 'The way through the air is short then.', 0],
    ],
    ...['daytime', 'noon', 'midday', 'a high Sun', 'the Sun is high', 'the Sun is overhead'].map(
      (word): readonly Shown[] => [
        [air, 'At sunset, light crosses more air.', 1],
        [air, `With ${word}, much less.`, 0],
      ],
    ),
    // a shot that was planned with the scattering and became a simple scene of the Sun alone
    [
      [`sun ${air}`, 'As the Sun gets low, its light crosses a much longer stretch of air.'],
      [air, 'Less stays in the direct sunlight.', 1],
    ],
  ];
  for (const story of stories) for (const simple of [false, true]) ways(story, simple);
});

await test('a param named after one end of a pair runs the way its name says, whatever its description says', () => {
  const valve = (name: string, text: string): unknown[] => {
    const asset = {
      id: 'valve',
      params: [{ name, type: 'number', description: '0 open, 1 closed' }],
      states: [{ [name]: 0 }, { [name]: 1 }],
    };
    const shot = say(text);
    const a = actionOf(asset, shot, 0, { assets: [asset], shots: [shot] });
    return [a.from[name], ...a.moves.map((m) => m.to[name])];
  };
  assert.deepEqual(valve('closed', 'The valve opens.'), [1, 0]);
  assert.deepEqual(valve('closed', 'The valve closes.'), [0, 1]);
  assert.deepEqual(valve('open', 'The valve opens.'), [0, 1]);
  assert.deepEqual(valve('open', 'The valve shuts.'), [1, 0]);
  assert.deepEqual(valve('empty', 'The tank fills.'), [1, 0]);
  assert.equal(
    valve('turn', 'The valve opens.').length,
    1,
    'a description alone is a guess: no move',
  );
});

await test('each change has its own words, in turn', () => {
  const shot = say('How does your blood grab oxygen in your lungs and let it go?', 'grab');
  const { moves } = actionOf(haemoglobin, shot, 0, { assets: [haemoglobin], shots: [shot] });
  assert.deepEqual(
    labelOf(shot, moves)[0]?.map((p) => p.text),
    ['GRAB OXYGEN', 'LET IT GO'],
  );
});

await test('a figure that plays several is the one the line names, in the pose planned for the shot', () => {
  const ball = {
    id: 'ball',
    kind: 'character',
    poses: [{ name: 'stand' }, { name: 'turn_away', shots: [1] }],
    looks: [
      { who: 'panama', pose: 'stand' },
      { who: 'colombia', pose: 'stand' },
    ],
  };
  const shot = say('Colombia rejected the canal treaty.');
  assert.deepEqual(actionOf(ball, shot, 0, { assets: [ball], shots: [shot] }).from, {
    who: 'colombia',
    pose: 'turn_away',
  });
});

await test('the plan of a simple shot keeps only its main subject and nothing carried over its cuts', () => {
  const plan: SimplePlan = {
    assets: [
      { id: 'pump', kind: 'prop' },
      { id: 'old_well', kind: 'prop' },
    ],
    shots: [
      { ...say('A pump.'), carry: [{ thing: 'pump' }] },
      {
        ...say('The well goes deep.', 'deep'),
        uses: ['pump', 'old_well'],
        view: 'close',
        beat: 'puzzle',
        carry: [{ thing: 'old_well' }],
        demo: { start: 'a', end: 'b' },
      },
    ],
  };
  const s = plan.shots[1];
  assert.ok(s);
  assert.equal(mainSubject(plan, s).id, 'old_well', 'the line names the well');
  simplifyPlan(plan, 1, 'refused twice');
  assert.deepEqual(s.uses, ['old_well']);
  assert.deepEqual(s.simple, { why: 'refused twice' });
  assert.equal(s.carry ?? s.demo ?? s.view ?? plan.shots[0]?.carry, undefined);
  const ck = { 'hero width': '0.5 - 0.8', 'puzzle hero width': '0.2 - 0.4' };
  assert.equal(shotChecks(ck, s)['hero width'], '0.5 - 0.8', 'one whole picture, not a half');
});

await test('a plain drawing and a plain kit pass the checks of a drawn one', async () => {
  const palette = { bg: '#12183a', text: '#ffffff', accent: '#ffb000' };
  const style = { palette, font: 'Nunito', backgrounds: [{ name: 'space' }, { name: 'shore' }] };
  for (const ink of [false, true]) {
    const stage = await openStage();
    try {
      const run = (js: string) => stage.page.evaluate(js) as Promise<{ ok: boolean; errors: string[] }>; // prettier-ignore
      await stage.page.evaluate(ink ? 'window.useInk()' : 'window.useWatch()');
      const kit = plainKit(style, ink);
      const k = await run(
        `window.validateKit(${JSON.stringify(kit)}, ${JSON.stringify(style)}, {})`,
      );
      assert.deepEqual(k.errors, []);
      for (const a of [
        { id: 'bay_of_fundy', kind: 'prop' },
        { id: 'old_fisher', kind: 'character' },
      ]) {
        const made = plainAsset(a, palette);
        const v = await run(
          `window.validateAsset(${JSON.stringify(made.code)}, ${JSON.stringify({ ...a, w: made.w, h: made.h, states: [{}] })}, ${JSON.stringify(kit)}, {})`,
        );
        assert.deepEqual(v.errors, [], a.id);
      }
    } finally {
      await stage.close();
    }
  }
});

// #197: run 20261216-111150 played a story about the sky in front of blood cells, muscle and bricks
const INK_PAL = { hero: '#3f46c8', hero2: '#5b7cf0', follow: '#ffc61a', other: '#158a78', strong: '#c8321f', ink: '#1d1a4a', paper: '#fffaf0' }; // prettier-ignore

await test('a place made by code never shows a thing, in any story: it passes the ink checks in every palette and no two places are alike (#197)', async () => {
  const palettes = [
    INK_PAL,
    {},
    { ink: '#595959', paper: '#ffffff' },
    { ink: '#4a4038', paper: '#f3ead6', hero: '#8a5a2b' },
    { ...INK_PAL, hero: '#0f7fb0', hero2: '#4cc3e0', paper: '#fdf6e3', ink: '#1a3a6a' },
  ];
  const stories = {
    sky: ['day_and_sunset', 'air_cutaway', 'scattering_chamber', 'long_path', 'sunset_clouds'],
    body: ['lungs', 'leg_muscle', 'blood_vessel', 'active_tissue'],
    outside: ['hillside', 'meadow', 'ant_nest'],
    kitchen: ['kitchen', 'inside_steak', 'capillary_tubes'],
  };
  const stage = await openStage();
  try {
    await stage.page.evaluate('window.useInk()');
    for (const [story, names] of Object.entries(stories))
      for (const palette of palettes) {
        const what = `${story}, ${JSON.stringify(palette)}`;
        const style = { palette, backgrounds: names.map((name) => ({ name })) };
        const kit = plainKit(style, true);
        assert.doesNotMatch(kit, /h\.(?:rooms|channel|fibres|tiles|cells|crowd|outdoors|indoors|machine)\b/, what); // prettier-ignore
        const r = (await stage.page.evaluate(`(() => {
          const r = window.validateKit(${JSON.stringify(kit)}, ${JSON.stringify(style)}, { bgDetail: 4, field: '#f3ead6' });
          const pictures = ${JSON.stringify(names)}.map((n) => { ctx.reset(); KIT.bg(ctx, 1, n); return grab(108, 192).toDataURL(); });
          return { errors: r.errors, unusable: r.unusable, different: new Set(pictures).size };
        })()`)) as { errors: string[]; unusable: unknown[]; different: number };
        assert.deepEqual(r, { errors: [], unusable: [], different: names.length }, what);
      }
  } finally {
    await stage.close();
  }
});

await test('a simple shot moves only to a place some shot is set in, never to an unused one the kit check let pass (#197)', () => {
  const asset = { id: 'prism', kind: 'prop', w: 800, h: 800 };
  const at = (background: string): SimpleShot => ({ ...say('Light meets the air.'), background, uses: ['prism'] }); // prettier-ignore
  const names = ['unused', 'sky', 'air'];
  const plan: SimplePlan = { assets: [asset], shots: [at('sky'), at('air')], style: { palette: INK_PAL, backgrounds: names.map((name) => ({ name })) } }; // prettier-ignore
  const tries = shotCandidates({ plan, i: 0, checks: {}, own: {}, boxes: {} });
  assert.deepEqual([...new Set(tries.map((t) => t.background))], ['sky', 'air']);
});

await test('the kit check: a place no shot uses never refuses the kit, one that cannot be drawn is listed, used or not (#197)', async () => {
  const good = 'h.machine(lt)';
  const kit = (place: string) =>
    `function makeKit(h) { return { ...h.look(${JSON.stringify(INK_PAL)}), bg: (ctx, lt, name) => { if (name === 'odd') { ${place} } else ${good}; } }; }`;
  const style = { palette: INK_PAL, backgrounds: [{ name: 'main' }, { name: 'odd' }] };
  const stage = await openStage();
  try {
    await stage.page.evaluate('window.useInk()');
    const check = (code: string, used: string[]) =>
      stage.page.evaluate(
        `window.validateKit(${JSON.stringify(code)}, ${JSON.stringify(style)}, { bgDetail: 4, field: '#f3ead6', used: ${JSON.stringify(used)} })`,
      ) as Promise<{ ok: boolean; runs: boolean; errors: string[]; unusable: { name: string; used: boolean }[] }>; // prettier-ignore
    for (const [what, place, error, lost] of [
      ['weak', "ctx.fillStyle = '#fbe8cf'; ctx.fillRect(0, 0, h.W, h.H);", /almost empty/, false],
      ['crashing', 'nothing.here();', /crashed/, true],
      ['crashing late', `if (lt > 4) nothing.here(); ${good};`, /crashed at lt 4\.25/, true],
      ['unpainted', 'h.tiles(0, 1200, lt, { speed: 60 });', /leaves part of the frame unpainted/, true], // prettier-ignore
    ] as const) {
      const used = await check(kit(place), ['main', 'odd']);
      assert.match(used.errors.join('\n'), error, what);
      assert.deepEqual([used.ok, used.runs], [false, true], what);
      const idle = await check(kit(place), ['main']);
      assert.deepEqual([idle.ok, idle.runs, idle.errors], [true, true, []], what);
      for (const [r, u] of [[used, true], [idle, false]] as const) // prettier-ignore
        assert.deepEqual(r.unusable.map((x) => [x.name, x.used]), lost ? [['odd', u]] : [], what); // prettier-ignore
    }
    // a title that crashes is a part every shot needs: no place made by code mends it
    const broken = await check(
      `function makeKit(h) { return { ...h.look({}), bg: (ctx, lt) => ${good}, title: () => nothing.here() }; }`,
      ['main'],
    );
    assert.deepEqual([broken.ok, broken.runs, broken.unusable], [false, false, []]);
  } finally {
    await stage.close();
  }
});

await test('one place made by code leaves the rest of the model’s kit as it was, in a template that does not draw in ink (#197)', async () => {
  const style = { palette: INK_PAL, backgrounds: [{ name: 'space' }, { name: 'odd' }] };
  const kit = KIT.replace('const bg = (ctx, lt) => {', "const bg = (ctx, lt, name) => { if (name === 'odd') nothing.here();"); // prettier-ignore
  const stage = await openStage();
  try {
    const r = await stage.page.evaluate(`(() => {
      const look = (code, place) => { const kit = compileKit(code)(HK); ctx.reset(); kit.bg(ctx, 1, place); return [Object.keys(kit).join(), kit.font(40), grab(108, 192).toDataURL()]; };
      const kit = ${JSON.stringify(kit)}, made = ${JSON.stringify(mendKit(kit, style, ['odd'], false))};
      const same = JSON.stringify(look(kit, 'space')) === JSON.stringify(look(made, 'space'));
      return { same, other: look(made, 'odd')[2] !== look(made, 'space')[2], ...window.validateKit(made, ${JSON.stringify(style)}, {}), preview: null };
    })()`); // prettier-ignore
    assert.deepEqual(r, { same: true, other: true, ok: true, runs: true, unusable: [], weak: [], errors: [], preview: null }); // prettier-ignore
  } finally {
    await stage.close();
  }
});

// #193: run 20261215-184642 was refused four times because the oxygen of a simple scene only drifted off and faded
await test('oxygen that leaves ends in a cell; a line that names another end, or ends with loading, gets no cell', () => {
  const gives = (text: string) => {
    const shot = say(text);
    return actionOf(haemoglobin, shot, 0, { assets: [haemoglobin], shots: [shot] }).gives;
  };
  assert.deepEqual(gives('So it drops the oxygen off where your body is working hardest.'), {
    move: 0,
    had: 4,
  });
  assert.deepEqual(gives('Its carrier must fill in one place and let go in another.'), {
    move: 1,
    had: 4,
  });
  assert.deepEqual(gives('The first slips out. The other three come away easily.'), {
    move: 0,
    had: 4,
  });
  for (const text of [
    'In your lungs, haemoglobin fills.',
    'Haemoglobin carries four oxygen molecules.',
    'It releases its oxygen into the blood.',
    'It releases its oxygen into the bloodstream.',
    'Haemoglobin lets go of its oxygen in the blood.',
    'It drops its oxygen into the fluid around your cells.',
    'So the oxygen leaves and enters your blood’s plasma.',
    'Carbon monoxide makes it lose its oxygen.',
  ])
    assert.equal(gives(text), undefined, text);
});

await test('drawn by the engine, the oxygen leaves haemoglobin and is still in the cell at the end', async () => {
  const palette = { hero: '#3f46c8', hero2: '#5b7cf0', follow: '#ffc61a', strong: '#c8321f', ink: '#1d1a4a', paper: '#fffaf0' }; // prettier-ignore
  const style = { palette, font: 'Nunito', backgrounds: [{ name: 'tissue' }] };
  const kit = `function makeKit(h) { return { ...h.look(${JSON.stringify(palette)}), bg: ctx => { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, h.W, h.H); } }; }`;
  const stage = await openStage();
  try {
    await stage.page.evaluate(
      `window.useInk(); window.useReady({ things: { haemoglobin: 'haemoglobin', red_blood_cell: 'red_blood_cell' } })`,
    );
    const drops = 'So it drops the oxygen off where your body is working hardest.';
    // both words at the very end of the shot, and both in a short one: the oxygen is bound before it leaves
    const late = 'Every red protein has the same simple job to do: it fills, then it lets go.';
    const short = 'Its carrier must fill in one place and let go in another.';
    for (const [id, text, dur] of [
      ['haemoglobin', drops, 6],
      ['red_blood_cell', drops, 6],
      ['haemoglobin', late, 6],
      ['haemoglobin', short, 3.4],
    ] as const) {
      const asset = takeReady({ id, kind: 'prop' }, id);
      const line = { who: 'narrator', text, start: 0.2, end: dur - 0.8 };
      const shot = { ...say(text), background: 'tissue', uses: [id], start: 0, dur, lines: [line] }; // prettier-ignore
      const plan: SimplePlan = { assets: [asset], shots: [shot], style };
      simplifyPlan(plan, 0, 'refused twice');
      assert.match(shot.idea ?? '', /into the cell and stays there/);
      const tries = shotCandidates({ plan, i: 0, checks: {}, own: {}, boxes: {} });
      const [first] = tries;
      assert.ok(first);
      const cells = tries.map((c) => c.cell);
      assert.deepEqual(cells, [...cells].sort().reverse(), 'the layouts with a cell come first');
      assert.ok(cells.includes(true) && cells.includes(false));
      // yellow pixels in the left half (the carrier) and the right half (the cell)
      const yellow = (t: number) =>
        stage.page.evaluate(
          `(async () => { await window.setup(${JSON.stringify({ kit, assets: [asset], total: dur, fps: 30, shots: [{ ...shot, code: first.code }] })});
            const im = new Image(); im.src = window.frame(${String(t)}); await im.decode();
            const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0);
            const d = x.getImageData(0, 0, im.width, im.height).data, n = [0, 0];
            for (let i = 0; i < d.length; i += 4) if (d[i] > 230 && d[i + 1] > 170 && d[i + 1] < 220 && d[i + 2] < 80) n[(i / 4) % im.width < im.width * 0.58 ? 0 : 1]++;
            return n; })()`,
        ) as Promise<[number, number]>;
      const what = `${id} (${String(dur)} s): `;
      const seen: [number, number][] = [];
      for (let t = 0.05; t < dur; t += 0.1) seen.push(await yellow(t));
      const held = Math.max(...seen.map(([carrier]) => carrier));
      const [left, after] = seen.at(-1) ?? [0, 0];
      const full = seen.findIndex(([carrier]) => carrier > 0.9 * held);
      assert.equal(seen[full]?.[1], 0, `${what}the cell is empty while the carrier is full`);
      let most = 0;
      for (const [i, [, inCell]] of seen.entries()) {
        // before that, only oxygen on its way to the carrier passes there; after it, none leaves the cell again (one may hide part of another)
        if (i < full) assert.ok(inCell < 0.5 * after, `${what}none is there before it was held`);
        else assert.ok(inCell >= 0.6 * most, `${what}none leaves the cell`);
        if (i >= full) most = Math.max(most, inCell);
      }
      assert.ok(after > 500, `${what}the cell holds the oxygen at the end (${String(after)})`);
      assert.ok(left < held, `${what}the carrier holds less (${String(left)} of ${String(held)})`);
    }
  } finally {
    await stage.close();
  }
});
