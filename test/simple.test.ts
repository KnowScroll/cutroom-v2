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
await test('the sky is blue until a line turns it red, on the word, and light scatters on "bounce" (#199)', () => {
  const steps = (id: string, param: string, text: string): [unknown[], string[], unknown] => {
    const asset = { id, ready: id }, shot = say(text); // prettier-ignore
    const a = actionOf(asset, shot, 0, { assets: [asset], shots: [shot] });
    return [[a.from[param], ...a.moves.map((m) => m.to[param])], a.moves.map((m) => text.split(' ')[m.k] ?? ''), a.from['path']]; // prettier-ignore
  };
  const sky = (text: string) => steps('sky', 'sunset', text).slice(0, 2);
  assert.deepEqual(SKY_LINES.map(sky), [
    [[0, 1], ['red?']],
    [[0], []],
    [[0], []],
    [[0], []],
    [[0], []],
    [[0, 1], ['Sun']],
    [[0], []],
    [[0, 1], ['mostly']],
    [[0, 1], ['sunset,']],
  ]);
  for (const [text, want] of [
    ['Why is the sky blue by day and red at sunset?', [0, 1]],
    ['The sky goes from red to blue.', [0, 1, 0]],
    ['At sunset the sky is red. By day it is blue again.', [0, 1, 0]],
    ['Why is the sky blue and not red?', [0]],
    ['The sky is not blue because of the sea.', [0]],
    ['Blue scatters far more than red.', [0]],
    ['At sunset the blue is gone, so the sky turns orange.', [0, 1]],
  ] as const)
    assert.deepEqual(sky(text)[0], want, text);
  const air = (text: string) => steps('light_scattering', 'scatter', text);
  assert.deepEqual(air(SKY_LINES[2] ?? ''), [[0, 1], ['bounce'], 0]);
  assert.deepEqual(air(SKY_LINES[3] ?? ''), [[0, 1], ['scatters'], 0]);
  assert.deepEqual(air(SKY_LINES[5] ?? ''), [[1], [], 1], 'a low Sun: a long way through the air');
  assert.deepEqual(air(SKY_LINES[6] ?? ''), [[0, 1], ['bounces'], 1]);
  assert.deepEqual(air('Blue light is thrown aside.')[0], [0, 1]);
  assert.deepEqual(air('With no air, light goes straight on.')[0], [0]);
  const beam = (text: string) => steps('sunbeam', 'colours', text)[0];
  assert.deepEqual(beam('Sunlight looks white, but it is made of many colours.'), [0, 1]);
  assert.deepEqual(beam('Sunlight reaches the air.'), [0]);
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
    assert.deepEqual(r, { same: true, other: true, ok: true, runs: true, unusable: [], errors: [], preview: null }); // prettier-ignore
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
