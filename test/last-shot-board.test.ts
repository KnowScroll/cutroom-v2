// cutroom-v2 #182: the last shot of the haemoglobin Reel (run 20261215-065059, breakdown-explainer, cut 4) was refused for a board its own
// plan ordered, a graph was drawn by hand, a strip of words sat under the hero, and one background stood 24 s. Replayed on the
// recorded plan (test/fixtures/last-shot/plan.json) and on small shots in the stage.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { z } from 'zod';
import { bgCrops, boardTextErrors, saidRun } from '../engine/plan_checks.mjs';
import { plainStory, repairPlan } from '../engine/plan_repair.mjs';
import { body, openStage, validateShot, type Line, type Stage } from './fixtures/stage.ts';

const Plan = z.object({
  shots: z.array(
    z.object({
      beat: z.string(),
      lines: z.array(z.object({ text: z.string() })),
      idea: z.string(),
      demo: z.object({ how: z.string(), start: z.string(), end: z.string() }).optional(),
      background: z.string(),
      chart: z.boolean().optional(),
    }),
  ),
  timeline: z.array(z.object({ background: z.string(), dur: z.number() })),
});
const fresh = () =>
  Plan.parse(
    JSON.parse(readFileSync(new URL('./fixtures/last-shot/plan.json', import.meta.url), 'utf8')),
  );
const story = (p: z.infer<typeof Plan>) => p.shots.map((s) => ({ beat: s.beat, lines: s.lines }));
const asked = (p: z.infer<typeof Plan>) =>
  boardTextErrors(p.shots.map((s) => ({ lines: s.lines, idea: s.idea, demo: s.demo })));

await test('the plan check refuses the board the recorded plan ordered and its lines never say (shot 9), and a tag with two unsaid words (shot 3)', () => {
  const E = asked(fresh());
  assert.equal(E.length, 2, E.join(' | '));
  assert.match(
    E[0] ?? '',
    /^shot 3's idea orders the text "GRIP MUST CHANGE", but its lines never say "must", "change"/,
  );
  assert.match(
    E[1] ?? '',
    /^shot 9's idea orders the text "GRAB OXYGEN IN LUNGS, RELEASE IT IN ACTIVE TISSUE", but its lines never say "release"/,
  );
});

await test('the repair keeps the longest said stretch of an ordered text; a text with no said word is left and still refused', () => {
  const p = fresh();
  const log = repairPlan(p, story(p), { labels: true });
  assert.equal(log.length, 2, log.join(' | '));
  assert.match(p.shots[8]?.idea ?? '', /paper board reading 'GRAB OXYGEN IN LUNGS' and hold/);
  assert.match(p.shots[2]?.idea ?? '', /A paper tag states 'GRIP' and/);
  assert.deepEqual(asked(p), []);
  assert.equal(saidRun('RELEASE IT NOW', ['grab', 'oxygen']), '');
  const q = fresh();
  const s = q.shots[8];
  if (!s) throw new Error('no shot 9');
  s.idea = "End on a paper board reading 'RELEASE IT NOW'.";
  repairPlan(q, story(q), { labels: true });
  assert.equal(asked(q).length, 1);
});

await test('a template without "labels: from narration" keeps its plan as it is', () => {
  const p = fresh();
  const before = JSON.stringify(p);
  assert.deepEqual(repairPlan(p, story(p), { labels: false }), []);
  assert.equal(JSON.stringify(p), before);
});

await test('charts: explained: a shot with no chart that plans the curve shows the thing itself; the shot with the chart stays', () => {
  const p = fresh();
  const log = repairPlan(p, story(p), { charts: true });
  assert.deepEqual(log, [
    'shot 9 has no "chart" but plans a graph or curve, so it shows the thing itself instead',
  ]);
  const last = p.shots[8];
  assert.match(
    last?.idea ?? '',
    /^Show the thing itself doing what the lines say\. Pictures of the thing only/,
  );
  assert.doesNotMatch(
    JSON.stringify([last?.idea, last?.demo]),
    /oxygen curve|curve shifts|curve sits/,
  );
  assert.match(p.shots[7]?.idea ?? '', /h\.chart/);
  // the answer shot keeps its closing board, mended like any ordered text
  const kept = fresh();
  repairPlan(kept, story(kept), { charts: true, labels: true });
  assert.match(kept.shots[8]?.idea ?? '', /End on a paper board reading 'GRAB OXYGEN IN LUNGS'\.$/);
  assert.deepEqual(asked(kept), []);
  // a bend, a plot and a curve of a vessel are not a graph: such a shot keeps its idea
  for (const idea of [
    'An arrow curves from the lung into the blood.',
    'The curve of the vessel wall guides the cell.',
    'The plot thickens as a second cell arrives.',
  ]) {
    const k = fresh();
    const t = k.shots[3];
    if (!t) throw new Error('no shot 4');
    t.idea = idea;
    assert.ok(
      !repairPlan(k, story(k), { charts: true }).some((l) => l.startsWith('shot 4 ')),
      idea,
    );
    assert.equal(k.shots[3]?.idea, idea);
  }
  // a drawn curve is one
  const drawn = fresh();
  const d = drawn.shots[3];
  if (!d) throw new Error('no shot 4');
  d.idea = 'The whole S-curve slides smoothly to the right on the panel.';
  assert.ok(
    repairPlan(drawn, story(drawn), { charts: true }).some((l) => l.startsWith('shot 4 has no')),
  );
  const q = fresh();
  assert.deepEqual(repairPlan(q, story(q), {}), [], 'a template without charts: explained');
  assert.match(q.shots[8]?.idea ?? '', /curve/);
});

await test('a plain shot is not told by the script lines that a curve shifts (cue, see, point)', () => {
  const told = plainStory({
    cue: { show: 'The curve shifts right and haemoglobin relaxes.' },
    see: 'The oxygen curve shifts right.',
    point: 'A right shift means oxygen is let go.',
  });
  assert.deepEqual(told, {
    cue: { show: 'The thing itself acts out what the lines say.' },
    see: 'The thing itself, doing what the lines say.',
  });
});

await test('bgCrops: the recorded cut 4 stood 24.4 s on one wall (shots 3 to 6); every other shot of that run gets another crop of it', () => {
  const t = fresh().timeline;
  const run = (c: ReturnType<typeof bgCrops>) => c.map((x) => (x ? 'crop' : '-')).join(' ');
  assert.equal(run(bgCrops(t)), '- - - crop crop - - - -');
  // the longest stretch on one view, as the gate sees it (a cut to a cropped view is a new picture): shots 3 to 6
  const c = bgCrops(t).slice(2, 6);
  let best = 0;
  let at = 0;
  t.slice(2, 6).forEach((s, i) => {
    at = i > 0 && JSON.stringify(c[i]) === JSON.stringify(c[i - 1]) ? at + s.dur : s.dur;
    best = Math.max(best, at);
  });
  assert.ok(best < 8, String(best));
  // two short shots on one background are left as drawn
  assert.deepEqual(
    bgCrops([
      { background: 'a', dur: 4 },
      { background: 'a', dur: 4 },
    ]),
    [null, null],
  );
});

// ---- the stage ----
const stage: Stage = await openStage();
const earth = body('earth', '#3a7bd5');
const has = (errors: string[], re: RegExp): boolean => errors.some((e) => re.test(e));
const lines: Line[] = [
  {
    who: 'narrator',
    text: 'Haemoglobin grabs oxygen in the lungs. Later it drops oxygen in active tissue.',
    start: 0.3,
    end: 6,
  },
];

await test('a text that a thing drawn after it covers is refused; the same text drawn after the thing passes (shot 8: the strip under the hero)', async () => {
  const code = (textFirst: boolean) => `function draw(ctx, lt, sh, h, kit) {
    kit.bg(ctx, lt);
    ${textFirst ? '' : "h.asset('earth', 540, 1000, 0.5);"}
    kit.title(ctx, 'LETTING GO', 540, 1000, { size: 60 });
    ${textFirst ? "h.asset('earth', 540, 1000, 0.5);" : ''}
  }`;
  const under = await validateShot(stage, { code: code(true), lines, dur: 6.5, assets: [earth] });
  assert.ok(
    has(under.errors, /^"earth" .* is drawn after the text "LETTING GO" .* covers \d+% of it/),
    under.errors.join(' | '),
  );
  const over = await validateShot(stage, { code: code(false), lines, dur: 6.5, assets: [earth] });
  assert.ok(!has(over.errors, /is drawn after the text/), over.errors.join(' | '));
});

const boardShot = (call: string) => `function draw(ctx, lt, sh, h, kit) {
  kit.bg(ctx, lt);
  h.asset('earth', 540, 1100, 0.5);
  const k = lt - 4.5;
  if (k >= 0) { ${call} }
}`;

await test('a board is judged as one text: an answer board after the sentence it sums up is not late word by word; a tag still is', async () => {
  const board = await validateShot(stage, {
    code: boardShot("h.board('GRAB OXYGEN IN LUNGS, DROP IT IN ACTIVE TISSUE', k, {});"),
    lines,
    dur: 6.5,
    assets: [earth],
  });
  assert.ok(!has(board.errors, /appears at lt=/), board.errors.join(' | '));
  const tag = await validateShot(stage, {
    code: boardShot("kit.tag(ctx, 'LUNGS', 540, 700);"),
    lines,
    dur: 6.5,
    assets: [earth],
  });
  assert.ok(has(tag.errors, /^the label "LUNGS" appears at lt=/), tag.errors.join(' | '));
});

await test('the stage draws a cropped background (sh.bgCrop) only around kit.bg: the same place, another view', async () => {
  const kit = `function makeKit(h) {
    const palette = { ink: '#111', paper: '#fff' };
    const bg = (ctx) => { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, h.W, h.H); ctx.fillStyle = '#fff'; ctx.fillRect(100, 100, 200, 200); };
    return { palette, bg, font: () => '20px sans-serif' };
  }`;
  const pixel = (crop: unknown) =>
    stage.page.evaluate(
      (k, c) => {
        const shot = { start: 0, dur: 2, lines: [], background: 'a', ...(c ? { bgCrop: c } : {}) };
        setupCode({ kit: k, assets: [], shots: [shot] });
        SHOTS = { 0: compileShot('function draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt, "a"); }') };
        render(1, { still: true });
        return [...ctx.getImageData(150, 150, 1, 1).data];
      },
      kit,
      crop,
    );
  assert.deepEqual(await pixel(null), [255, 255, 255, 255]);
  // zoom 1.2 about the centre, moved by dx -80 and dy -120: the white square leaves (150, 150)
  assert.deepEqual(await pixel({ z: 1.2, dx: -80, dy: -120 }), [0, 0, 0, 255]);
});

await stage.close();

declare function setupCode(tl: unknown): void;
declare function compileShot(code: string): unknown;
declare function render(t: number, o: unknown): void;
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- the page's own global, assigned inside page.evaluate
declare let SHOTS: unknown;
declare const ctx: CanvasRenderingContext2D;
