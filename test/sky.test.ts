// cutroom-v2 #201: the story of the colour of the sky in the engine's own full-screen scenes (engine/sky.mjs, engine/sky.js): which plans tell it,
// which scene each shot is, and that every scene draws, passes the stage's own check and keeps its names apart and inside the frame.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  arrangeSky,
  notSkyStory,
  sceneOf,
  setScene,
  skyCode,
  type SkyPlan,
} from '../engine/sky.mjs';
import { STORY_A, STORY_B, STORY_C, STORY_D, STORY_E } from './fixtures/sky-stories.ts';
import { KIT, openStage } from './fixtures/stage.ts';

const plan = (story: readonly (readonly string[])[]): SkyPlan => ({
  assets: [{ id: 'sun' }],
  style: { backgrounds: [{ name: 'day_sky' }] },
  shots: story.map((lines) => ({ lines: lines.map((text) => ({ who: 'narrator', text })) })),
});
const ids = (story: readonly (readonly string[])[]): string[] => {
  const p = plan(story);
  return p.shots.map((_, i) => {
    const c = sceneOf(p, i);
    return `${c.id}${c.turn ? ' turns' : ''}${c.blue === false ? ' white' : ''}${c.then ? ` then ${c.then.id}` : ''}`;
  });
};

await test('both stories of the sky get the scene each line speaks of, whatever the plan named its assets', () => {
  assert.equal(notSkyStory(plan(STORY_A)), null);
  assert.equal(notSkyStory(plan(STORY_B)), null);
  assert.deepEqual(ids(STORY_A), [
    ...['look turns', 'around white', 'bounce', 'colours then compare', 'around'],
    ...['way', 'away', 'red', 'look turns'],
  ]);
  assert.deepEqual(ids(STORY_B), [
    ...['look turns', 'bounce', 'around white', 'compare', 'around'],
    ...['way', 'away', 'red', 'look turns'],
  ]);
});

await test('other wordings of the same story get the scene they speak of', () => {
  assert.equal(notSkyStory(plan(STORY_C)), null);
  assert.equal(notSkyStory(plan(STORY_D)), null);
  assert.deepEqual(ids(STORY_C), ['look', 'colours', 'bounce', 'compare', 'around', 'around', 'way', 'away', 'red', 'look']); // prettier-ignore
  assert.deepEqual(ids(STORY_D), ['look turns', 'look', 'compare', 'look', 'way', 'away', 'red', 'both']); // prettier-ignore
  const dusk = (s: string[][]) => s.map((_, i) => sceneOf(plan(s), i).dusk === true);
  assert.deepEqual([dusk(STORY_C).at(-1), dusk(STORY_D)[1], dusk(STORY_D)[3]], [true, false, true]); // prettier-ignore
});

await test('a last line that gives both answers shows both: blue, then red from the low Sun on', () => {
  assert.equal(notSkyStory(plan(STORY_E)), null);
  assert.deepEqual(ids(STORY_E), ['look turns', 'colours', 'around white', 'compare', 'around', 'way', 'away', 'red', 'look turns']); // prettier-ignore
  assert.deepEqual(sceneOf(plan(STORY_E), 8), { id: 'look', turn: [0, 13] });
  const gone = [
    ...STORY_E.slice(0, 8),
    ['The sky is not blue now because the blue light is lost.'],
  ];
  assert.equal(sceneOf(plan(gone), 8).dusk, true);
});

await test('the order of a sentence does not turn its sky round; with no clear order both skies are shown', () => {
  const at = (i: number, line: string) => {
    const s = STORY_E.map((l, k) => (k === i ? [line] : l));
    const { id, dusk, turn } = sceneOf(plan(s), i);
    return `${id === 'look' ? (dusk ? 'red' : 'blue') : id}${turn ? `, turns at ${line.split(' ')[turn[1]] ?? ''}` : ''}`;
  };
  // prettier-ignore
  const FIRST: [string, string][] = [
    ['When the Sun gets low, your blue sky turns red. Why?', 'blue, turns at red.'],
    ['When the Sun is low, why does the blue sky turn red?', 'blue, turns at red?'],
    ['As the Sun sinks low, the blue sky goes orange. Why?', 'blue, turns at orange.'],
    ['At sunset, why does the blue sky turn red?', 'blue, turns at red?'],
    ['Why does a low Sun make the blue sky red?', 'blue, turns at red?'],
    ['Why is the sky red in the evening but blue at noon?', 'red, turns at blue'],
    ['Why is the sky red when the Sun is low, and blue by day?', 'red, turns at blue'],
    ['Why is your sky blue, but red when the Sun is low?', 'blue, turns at Sun'],
    ['Sunlight has red and blue in it. Why is the sky blue by day, but red at sunset?', 'blue, turns at sunset?'],
    ['Red and blue light leave the Sun together. So why is your sky blue, and why does it turn red at sunset?', 'blue, turns at turn'],
    ['Sunlight holds every colour, from red to blue. So why is the sky blue by day and red at sunset?', 'blue, turns at sunset?'],
  ];
  for (const [line, want] of FIRST) assert.equal(at(0, line), want, line);
  // prettier-ignore
  const LAST: [string, string][] = [
    ['Because air scatters blue light most, your sky is blue. At sunset, the longer path leaves red.', 'blue, turns at sunset,'],
    ['So because air scatters blue light most, the sky is blue, and at sunset it turns red.', 'blue, turns at sunset'],
    ['Because blue light turns aside most, your sky is blue. When the Sun is low, that blue moves away.', 'blue, turns at Sun'],
    ['Your sky is blue since blue light turns aside most. When the Sun is low, red is left.', 'blue, turns at Sun'],
    ["Blue light scatters more because its waves are short, so your sky looks blue. At sunset, the longer path leaves red.", 'blue, turns at sunset,'],
    ["That's because air scatters blue light most, so the sky looks blue. At sunset, the light goes further and turns red.", 'blue, turns at sunset,'],
    ['Air scatters blue light most, and because of that, your sky is blue. At sunset it turns red.', 'blue, turns at sunset'],
    ['Because blue light scatters most the sky looks blue. At sunset, only red is left.', 'blue, turns at sunset,'],
    ['That is why your sky is blue instead of white. When the Sun is low, it turns red.', 'blue, turns at Sun'],
    ['So your sky looks blue rather than violet because your eyes see blue better. At sunset it turns red.', 'blue, turns at sunset'],
    ['At sunset the sky is red. By day it is blue.', 'red, turns at By'],
    ['So the sky is red at sunset, and blue the rest of the day.', 'both'],
    ['So the sky is red at sunset and blue the rest of the time.', 'both'],
    ['Blue sky, red sunset, same air.', 'both'],
    ['The sky looks red instead of blue because the blue light is scattered away.', 'red'],
    ['At sunset the sky is red instead of blue because most blue is lost on the way.', 'red'],
    ['At sunset, the sky looks orange rather than blue because the long path removes the blue.', 'red'],
    ['The sky is now more red than blue because most blue light bounces away.', 'red'],
    ['So the sunset sky is red, where it was blue, because blue light is scattered away.', 'both'],
    ['And that is why your sky is such a beautiful blue.', 'blue'],
    ['So your sky is a bright, clear blue.', 'blue'],
    ['So the sky is full of scattered blue light.', 'both'],
    ['That is why the sky above you looks like a giant blue dome.', 'both'],
    ['So a red sky is missing its blue.', 'both'],
    ['In the end, a red sky is losing its blue.', 'both'],
    ['So where did all the blue go?', 'both'],
    ['So next time the sky turns red, ask: where did the blue go?', 'both'],
    ['Air bounces blue light away. So the sky is red at sunset, and blue the rest of the day.', 'both'],
    ['At sunset the sky is red. At noon it was blue.', 'red, turns at noon'],
    ['At sunset, light travels further than at midday, so the blue is lost and the sky is red.', 'both'],
    ['Your sky is orange when sunlight travels far, and blue when it does not.', 'both'],
    ['Same Sun, same air. The sky is blue because the path is short. Red because the path is long.', 'both'],
    ['Same Sun, same air, just a longer path.', 'red'],
    ["At sunset the sky doesn't look blue.", 'red'],
    ['The sky is blue because the air scatters blue light.', 'blue'],
  ];
  for (const [line, want] of LAST) assert.equal(at(8, line), want, line);
  // prettier-ignore
  const LATE: [string, string][] = [
    ['The sky looks red instead of blue because the blue light is scattered away.', 'away'],
    ['Now the sky is missing its blue light.', 'away'],
    ['Now your sky is losing its blue.', 'away'],
    ['So what happened to the blue?', 'red'],
    ['But why is the sky not blue at sunset?', 'red'],
  ];
  for (const [line, want] of LATE) assert.equal(at(7, line), want, line);
});

await test('two outdoor scenes in a row do not share their foreground, also when one line changes', () => {
  const near = (s: string[][]) => s.map((_, i) => (setScene(plan(s), i).near ? 'near' : '-')); // prettier-ignore
  assert.deepEqual(near(STORY_E), ['-', 'near', '-', '-', '-', '-', '-', 'near', '-']);
  const outdoors = ['look', 'both', 'colours', 'around', 'away', 'red'];
  for (const s of [STORY_A, STORY_B, STORY_C, STORY_D, STORY_E])
    for (let k = 1; k < s.length - 1; k++) {
      const changed = plan(s.map((l, i) => (i === k ? ['Blue light fills the whole sky.'] : l)));
      const scenes = changed.shots.map((_, i) => setScene(changed, i));
      for (const [i, c] of scenes.entries()) {
        const prev = scenes[i - 1];
        if (prev && outdoors.includes((prev.then ?? prev).id) && outdoors.includes(c.id))
          assert.notEqual(prev.near === true, c.near === true, `shot ${String(i + 1)}`);
      }
    }
});

await test('a sunset the hook only asks about does not colour the day; a last line about red light is not a blue noon', () => {
  const split = [
    ['Why is the sky blue?'],
    ['And why does it turn red at sunset?'],
    ['Sunlight looks white, but it is made of every colour.'],
    ['Blue light bounces off air molecules far more than red light.'],
    ['That blue light fills the whole sky, so it reaches your eyes from everywhere.'],
    ['At sunset, light crosses a much longer path through the air.'],
    ['Most of the blue is lost on the way.'],
    ['Only red and orange are left to reach your eyes.'],
  ];
  assert.equal(notSkyStory(plan(split)), null);
  assert.deepEqual(ids(split), ['look', 'look', 'colours', 'compare', 'around', 'way', 'away', 'look']); // prettier-ignore
  assert.deepEqual(sceneOf(plan(split), 1), { id: 'look', dusk: true });
  assert.deepEqual(sceneOf(plan(split), 7), { id: 'look', dusk: true });
  const far = [
    ['Why is the sky blue?'],
    ['Sunlight travels a long way to reach our air.'],
    ['The air scatters blue light in every direction.'],
    ['So blue light reaches your eyes from every part of the sky.'],
    ['That is why the sky is blue.'],
  ];
  assert.ok(!ids(far).some((id) => id === 'way' || id === 'away'));
  assert.ok(far.every((_, i) => !sceneOf(plan(far), i).dusk));
  const back = plan([['Why is the sky red in the evening but blue at noon?'], ...STORY_B.slice(1)]);
  assert.deepEqual(sceneOf(back, 0), { id: 'look', dusk: true, turn: [0, 9] });
});

await test('once the story is at sunset it stays there, however a line says that the blue is gone; a teaser of the sunset does not start it', () => {
  const day = [
    ['Why is the sky blue?'],
    ['Sunlight is made of every colour.'],
    ['Air scatters blue light far more than red.'],
    ['So blue light reaches your eyes from all over the sky.'],
    ['At sunset, the light crosses much more air.'],
  ];
  for (const gone of [
    'Blue light scatters so often that it never reaches your eyes.',
    'By the time it reaches your eyes, the blue has scattered out.',
    'The blue scatters before it can reach your eyes.',
    'Hardly any blue light reaches you.',
    'The blue fades from the sky.',
    'Blue light is scattered across the sky long before it gets to you.',
    'Blue is scattered more than red, so only red is left.',
  ]) {
    const story = [...day, [gone], ['The red light comes through.'], ['What is left is red and orange.']]; // prettier-ignore
    assert.deepEqual(ids(story), ['look', 'colours', 'compare', 'around', 'way', 'away', 'red', 'look'], gone); // prettier-ignore
    assert.equal(sceneOf(plan(story), 7).dusk, true, gone);
  }
  for (const teaser of [
    'At sunset, the same sky turns red.',
    'It even turns red at sunset. The secret is in the air.',
  ]) {
    // prettier-ignore
    const story = [
      ['Why is the sky blue?'],
      [teaser],
      ['Sunlight holds every colour.'],
      ['When light enters the air, it hits tiny molecules.'],
      ['They scatter blue light strongly.'],
      ['That is why the sky is blue.'],
    ];
    assert.deepEqual(sceneOf(plan(story), 1), { id: 'look', dusk: true });
    assert.deepEqual(ids(story).slice(2), ['colours', 'bounce', 'compare', 'look'], teaser);
    assert.notEqual(sceneOf(plan(story), 5).dusk, true);
  }
  const only = [
    ['Why are sunsets red?'],
    ['In the evening, the Sun sinks low.'],
    ['Its light now crosses much more air.'],
    ['The air scatters the blue out of it.'],
    ['Red light gets through.'],
    ['But by day, blue light reaches you from the whole sky.'],
    ['Same light, longer way.'],
  ];
  assert.deepEqual(ids(only).slice(1, 6), ['look', 'way', 'away', 'red', 'around']);
});

await test('the sunset may come before the explanation, and the day may come back after it', () => {
  const hook = 'Why does the blue sky turn red at sunset?';
  const first = [
    [hook],
    ['Sunlight is made of every colour.'],
    ['At sunset, the Sun sinks low. Its light now crosses much more air.'],
    ['Blue light scatters away.'],
    ['Only red and orange reach your eyes.'],
    ['So sunsets look red.'],
  ];
  assert.equal(notSkyStory(plan(first)), null);
  assert.deepEqual(ids(first).slice(1, 5), ['colours', 'way', 'away', 'red']);
  const apart = [...first.slice(0, 2), ['At sunset, the Sun is low.'], ['Its light takes a longer path through the air.'], ...first.slice(3)]; // prettier-ignore
  assert.deepEqual(ids(apart).slice(2, 6), ['look', 'way', 'away', 'red']);
  const toward = [
    ['Why is the sky blue?'],
    ['Air scatters blue light the most.'],
    ['As the day ends, the Sun drops toward the horizon.'],
    ['Its light now travels through much more air.'],
    ['The blue is scattered out along the way.'],
    ['Red and orange light gets through.'],
    ['So the sky turns red.'],
  ];
  assert.equal(notSkyStory(plan(toward)), null);
  assert.deepEqual(ids(toward).slice(1, 6), ['compare', 'look', 'way', 'away', 'red']);
  const back = [
    ['Why are sunsets red and the day sky blue?'],
    ['Sunlight is made of every colour.'],
    ['Air scatters blue light the most.'],
    ['At sunset, the light crosses far more air.'],
    ['The blue is lost, and red is left.'],
    ['When the Sun is high, the path is much shorter.'],
    ['Then blue light reaches your eyes from every direction.'],
    ['So the sky is blue.'],
  ];
  assert.equal(notSkyStory(plan(back)), null);
  assert.deepEqual(ids(back).slice(1, 7), ['colours', 'compare', 'way', 'away', 'look', 'around']);
  assert.equal(sceneOf(plan(back), 5).dusk, undefined);
});

await test('a story that leaves open whether a shot is day or sunset is refused, so no scene contradicts its line', () => {
  const start = [
    ['Why is the sky blue?'],
    ['Air scatters blue light the most.'],
    ['At sunset, the light crosses far more air.'],
  ];
  const open = (...l: string[]) => notSkyStory(plan([...start, ...l.map((x) => [x]), ['That is it.']])); // prettier-ignore
  assert.match(open('Blue light reaches your eyes from everywhere.') ?? '', /shot 4 leaves open/);
  assert.match(
    open('In the morning it all starts again.') ?? '',
    /shot 4 leaves open where the Sun/,
  );
  const day = [...start.slice(0, 2), ['Only red light reaches you.'], ['That is it.']];
  assert.match(notSkyStory(plan(day)) ?? '', /shot 3 leaves open whether/);
});

await test('other stories are not taken: the sea, an eye, Mars, a space story, one that never says how light is thrown about', () => {
  const swap = (from: RegExp, to: string) => STORY_B.map((s) => s.map((l) => l.replace(from, to)));
  const not = (s: string[][]): string => notSkyStory(plan(s)) ?? 'taken';
  assert.match(not([['Why is the sea blue under a blue sky?'], ...STORY_B.slice(1)]), /sea/);
  assert.match(not([['Why are your eyes blue like the sky?'], ...STORY_B.slice(1)]), /eyes/);
  assert.match(not(swap(/Your sky is blue/, 'On Mars the sky is red')), /Mars/i);
  assert.match(not([['How far is the Moon?'], ...STORY_B.slice(1)]), /never say sky or sunset/);
  assert.match(not([STORY_B[0] ?? [], ['Sunlight moves through air.']]), /thrown about/);
  for (const hook of [
    'Why is the sky blue overhead but white near the horizon?',
    'Why is the sky so blue after sunset?',
    'Why are clouds white if the sky is blue?',
    'Why does the Sun look yellow in a blue sky?',
    'Why does the sunset flash green, between red and blue?',
    'Why is the sky blue and not violet?',
  ])
    assert.match(not([[hook], ...STORY_B.slice(1)]), /the first shot names/, hook);
  assert.match(not([...STORY_B, ['Ozone in the air absorbs red light.']]), /Ozone/);
  const vague = ['The answer is older than you think.'];
  assert.match(not([...STORY_B.slice(0, 4), vague, vague, vague, vague]), /no scene shows/);
  const chart = plan(STORY_B);
  chart.shots[3] = { ...chart.shots[3], chart: { kind: 'line' } };
  assert.match(notSkyStory(chart) ?? '', /chart/);
});

await test('the plan becomes the engine’s: no place, thing or journey is left for a model to draw', () => {
  const p = plan(STORY_B);
  p.journey = ['day_sky'];
  p.shots[2] = { ...p.shots[2], uses: ['sun'], background: 'day_sky', carry: [{ thing: 'sun' }] };
  assert.equal(arrangeSky(p), true);
  assert.deepEqual(
    [p.assets?.map((a) => a.id), p.style?.backgrounds?.map((b) => b.name), p.journey],
    [['sky'], ['open_sky'], []],
  );
  for (const s of p.shots) {
    assert.deepEqual([s.uses, s.background, s['carry']], [[], 'open_sky', undefined]);
    assert.ok(s.scene && s.simple);
  }
  const other = plan([['Why does bread rise?'], ['Yeast makes gas.']]);
  const was = structuredClone(other);
  assert.equal(arrangeSky(other), false);
  assert.deepEqual(other, was);
});

interface Box {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
await test('every scene of the five stories passes the stage’s check; its names stay in the frame, apart, and above the captions', async () => {
  const stage = await openStage();
  try {
    await stage.page.evaluate('window.useInk()');
    const BOTH = [...STORY_B.slice(0, 8), ['So the sky is red at sunset and blue the rest of the time.']]; // prettier-ignore
    for (const story of [STORY_A, STORY_B, STORY_C, STORY_D, STORY_E, BOTH]) {
      const p = plan(story);
      for (const [i, s] of p.shots.entries()) {
        let at = 0.1;
        const lines = (s.lines ?? []).map((l) => {
          const start = at;
          at += l.text.split(' ').length / 2.7;
          return { ...l, start, end: at };
        });
        const tl = {
          template: 'x',
          kit: KIT,
          assets: [],
          cast: {},
          shots: [{ idea: '', uses: [], carry: [], lines, start: 0, dur: at + 0.4 }],
        };
        const code = skyCode(setScene(p, i));
        const r = (await stage.page.evaluate(
          `window.validateShot(${JSON.stringify(code)}, ${JSON.stringify(tl.shots[0])}, ${JSON.stringify(tl)}, ${JSON.stringify({ hero: null, acting: 0, labels: 'from narration', captions: 'phrases' })})`,
        )) as { ok: boolean; errors: string[] };
        assert.deepEqual(r.errors, [], `shot ${String(i + 1)} ${code}`);
        const boxes = (await stage.page.evaluate(`(() => {
          const out = [], was = ctx.fillText;
          const cx = document.createElement('canvas').getContext('2d');
          ctx.fillText = function (t, x, y) { const m = this.getTransform(), p = m.transformPoint({ x, y }), w = this.measureText(t).width * m.a, h = parseFloat(this.font.match(/([\\d.]+)px/)[1]) * m.d; out.push({ text: t, x0: p.x - w / 2 - h * 0.55, x1: p.x + w / 2 + h * 0.55, y0: p.y - h * 0.83, y1: p.y + h * 0.83 }); };
          try { (0, eval)(${JSON.stringify(`(${code})`)})(ctx, ${String(at)}, ${JSON.stringify(tl.shots[0])}, HK, {}); } finally { delete ctx.fillText; if (ctx.fillText !== was) ctx.fillText = was; }
          return out;
        })()`)) as Box[];
        for (const [k, b] of boxes.entries()) {
          assert.ok(b.x0 >= 10 && b.x1 <= 1070 && b.y0 >= 60 && b.y1 <= 1440, JSON.stringify(b));
          for (const o of boxes.slice(k + 1)) {
            const apart = b.x1 < o.x0 || o.x1 < b.x0 || b.y1 < o.y0 || o.y1 < b.y0;
            assert.ok(apart, `"${b.text}" is on "${o.text}" in shot ${String(i + 1)}`);
          }
        }
      }
    }
  } finally {
    await stage.close();
  }
});
