// cutroom-v2 #201: the story of the colour of the sky in the engine's own full-screen scenes (engine/sky.mjs, engine/sky.js): which plans tell it,
// which scene each shot is, and that every scene draws, passes the stage's own check and keeps its names apart and inside the frame.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrangeSky, notSkyStory, sceneOf, skyCode, type SkyPlan } from '../engine/sky.mjs';
import { STORY_A, STORY_B } from './fixtures/sky-stories.ts';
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

await test('other stories are not taken: the sea, an eye, Mars, a space story, one that never says how light is thrown about', () => {
  const swap = (from: RegExp, to: string) => STORY_B.map((s) => s.map((l) => l.replace(from, to)));
  const not = (s: string[][]): string => notSkyStory(plan(s)) ?? 'taken';
  assert.match(not([['Why is the sea blue under a blue sky?'], ...STORY_B.slice(1)]), /sea/);
  assert.match(not([['Why are your eyes blue like the sky?'], ...STORY_B.slice(1)]), /eyes/);
  assert.match(not(swap(/Your sky is blue/, 'On Mars the sky is red')), /Mars/i);
  assert.match(not([['How far is the Moon?'], ...STORY_B.slice(1)]), /never say sky or sunset/);
  assert.match(not([STORY_B[0] ?? [], ['Sunlight moves through air.']]), /thrown about/);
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
await test('every scene of both stories passes the stage’s check; its names stay in the frame, apart, and above the captions', async () => {
  const stage = await openStage();
  try {
    await stage.page.evaluate('window.useInk()');
    for (const story of [STORY_A, STORY_B]) {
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
        const code = skyCode(sceneOf(p, i));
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
