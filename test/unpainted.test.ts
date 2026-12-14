// cutroom-v2 #156: a place left the lower quarter of the frame black in two shots of run 20261214-060500 (h.cells at y 1440 drew one row of cells and
// nothing below it), and no check noticed. The kit and shot checks now look for connected areas nothing painted; the stage lies a field colour under
// every frame; h.cells fills the wall out to the frame's edge.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { KIT, openStage, validateShot, type Stage } from './fixtures/stage.ts';

interface Verdict {
  ok: boolean;
  errors: string[];
}
const ink = await openStage();
await ink.page.evaluate('window.useInk()');
const plain = await openStage();

// this run's kit, as the model wrote it (the four places of the haemoglobin Reel)
const RUN_KIT = await readFile(
  path.join(import.meta.dirname, 'fixtures', 'unpainted', 'breakdown-kit.txt'),
  'utf8',
);
const PALETTE = {
  hero: '#3f46c8',
  hero2: '#5b7cf0',
  follow: '#ffc61a',
  other: '#158a78',
  strong: '#c8321f',
  ink: '#1d1a4a',
  paper: '#fffaf0',
};
const RUN_STYLE = {
  palette: PALETTE,
  backgrounds: ['lung_tissue_cutaway', 'blood_workspace', 'active_tissue', 'chart_field'].map(
    (name) => ({ name, description: name }),
  ),
};
const FIELD = '#f3ead6';
const kitErrors = async (
  stage: Stage,
  code: string,
  names: string[],
  field: string | null = FIELD,
): Promise<string[]> => {
  const style = {
    palette: PALETTE,
    backgrounds: names.map((name) => ({ name, description: name })),
  };
  const r = (await stage.page.evaluate(
    `window.validateKit(${JSON.stringify(code)}, ${JSON.stringify(style)}, { bgDetail: 0, field: ${JSON.stringify(field)} })`,
  )) as Verdict;
  return r.errors.filter((e) => /unpainted/.test(e));
};
const plainKit = (bg: string) =>
  `function makeKit(h) {\n${KIT.replace(/^function makeKit\(h\) \{/, '').replace(/const bg = [\s\S]*?\n {2}};\n/, `const bg = (ctx, lt, name) => {\n${bg}\n};\n`)}`;

await test("this run's kit (h.cells below the stage) paints the whole frame now", async () => {
  assert.deepEqual(
    await kitErrors(
      ink,
      RUN_KIT,
      RUN_STYLE.backgrounds.map((b) => b.name),
    ),
    [],
  );
});

await test('the same kit with the row of cells alone (fill: false) is refused with where and how to fix it', async () => {
  const before = RUN_KIT.replace(
    "h.cells(1440, 'floor', lt, {",
    "h.cells(1440, 'floor', lt, { fill: false,",
  );
  assert.notEqual(before, RUN_KIT);
  const errors = await kitErrors(ink, before, ['active_tissue', 'chart_field']);
  assert.equal(errors.length, 1, errors.join('\n'));
  assert.match(
    errors[0] ?? '',
    /background "active_tissue" leaves part of the frame unpainted at lt 0\.5: nothing is drawn from y 15\d\d to y 1920, x 0 to 1080 \(2\d% of the frame\)/,
  );
  assert.match(errors[0] ?? '', /h\.cells draws only one row of cells/);
});

await test('a dark look, a seam, a plain screen and a clear canvas under a full paint are not unpainted', async () => {
  const paint = (colour: string) => `ctx.fillStyle = '${colour}'; ctx.fillRect(0, 0, h.W, h.H);`;
  const cases: [string, string, string[]][] = [
    ['a black field painted on purpose', paint('#000000'), ['room']],
    ['a night scene', paint('#05080f'), ['night']],
    [
      'a seam 12 px high between two bands',
      `ctx.fillStyle = '#336'; ctx.fillRect(0, 0, h.W, 900); ctx.fillRect(0, 912, h.W, 1008);`,
      ['room'],
    ],
    [
      'a plain black card left unpainted',
      'ctx.fillStyle = "#336"; ctx.fillRect(0, 0, h.W, 100);',
      ['black_card'],
    ],
  ];
  for (const [what, bg, names] of cases) {
    assert.deepEqual(await kitErrors(plain, plainKit(bg), names), [], what);
  }
});

await test('a background that paints only the top half is refused, with its place, at any of the three moments', async () => {
  const half = 'ctx.fillStyle = "#336"; ctx.fillRect(0, 0, h.W, 960);';
  const errors = await kitErrors(plain, plainKit(half), ['room']);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? '', /from y 960 to y 1920, x 0 to 1080 \(50% of the frame\)/);
  assert.match(errors[0] ?? '', /fill the field colour with ctx\.fillRect/);
  // a place that moves: the hole opens only later in the shot
  const moves = 'ctx.fillStyle = "#336"; ctx.fillRect(0, 0, h.W, lt < 3 ? h.H : 1200);';
  assert.match(
    (await kitErrors(plain, plainKit(moves), ['room']))[0] ?? '',
    /at lt 4: nothing is drawn from y 1200/,
  );
});

const shotErrors = async (
  code: string,
  background?: string,
  field: string | null = FIELD,
): Promise<string[]> => {
  const r = await validateShot(plain, {
    code,
    ...(field === null ? {} : { field }),
    ...(background ? { background } : {}),
    ck: { hero: null },
  });
  return r.errors.filter((e) => /nothing is drawn/.test(e));
};

await test('a shot that moves the camera so that an edge shows, or never paints the background, is refused', async () => {
  const shot = (body: string) => `function draw(ctx, lt, sh, h, kit) { ${body} }`;
  assert.deepEqual(await shotErrors(shot("kit.bg(ctx, lt, 'room');")), []);
  assert.deepEqual(
    await shotErrors(
      shot(
        "ctx.translate(540, 960); ctx.scale(1.05, 1.05); ctx.translate(-540, -960); kit.bg(ctx, lt, 'room');",
      ),
    ),
    [],
  );
  const panned = await shotErrors(shot("ctx.translate(60, 0); kit.bg(ctx, lt, 'room');"));
  assert.equal(panned.length, 1);
  assert.match(panned[0] ?? '', /from y 0 to y 1920, x 0 to 6\d \(\d% of the frame\)/);
  assert.match(panned[0] ?? '', /ctx\.setTransform\(1, 0, 0, 1, 0, 0\); kit\.bg/);
  assert.equal(
    (await shotErrors(shot('ctx.fillStyle = "#fff"; ctx.fillRect(100, 100, 300, 300);'))).length,
    1,
  );
  // a black card or title screen is meant to be bare
  assert.deepEqual(
    await shotErrors(
      shot('ctx.fillStyle = "#fff"; ctx.fillRect(100, 100, 300, 300);'),
      'black_card',
    ),
    [],
  );
});

await test('a template without a field colour is not checked: its look may leave the black stage showing', async () => {
  const half = 'ctx.fillStyle = "#336"; ctx.fillRect(0, 0, h.W, 960);';
  assert.deepEqual(await kitErrors(plain, plainKit(half), ['room'], null), []);
  const panned =
    "function draw(ctx, lt, sh, h, kit) { ctx.translate(60, 0); kit.bg(ctx, lt, 'room'); }";
  assert.equal((await shotErrors(panned)).length, 1);
  assert.deepEqual(await shotErrors(panned, undefined, null), []);
});

await test('the stage lies the template field colour under the frame: a gap shows it, a full paint changes no pixel', async () => {
  const run = (kitBg: string, field: string | null) =>
    plain.page.evaluate(
      `(async () => {
        const kit = ${JSON.stringify(plainKit(kitBg))};
        const tl = { W: 1080, H: 1920, fps: 30, total: 3, kit, assets: [], ${field ? `field: '${field}', ` : ''}shots: [{ start: 0, dur: 3, lines: [], code: "function draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt, 'room'); }" }] };
        await window.setup(tl); render(1, { still: true });
        const d = ctx.getImageData(0, 0, W, H).data;
        return { low: Array.from(d.slice((1800 * W + 540) * 4, (1800 * W + 540) * 4 + 3)), sum: d.reduce((a, v, i) => (i % 4 === 3 ? a : (a * 31 + v) % 1000003), 7) };
      })()`,
    ) as Promise<{ low: number[]; sum: number }>;
  const half = 'ctx.fillStyle = "#336"; ctx.fillRect(0, 0, h.W, 960);';
  const full =
    'ctx.fillStyle = "#336"; ctx.fillRect(0, 0, h.W, h.H); ctx.fillStyle = "#fc0"; ctx.fillRect(100, 100, 50, 50);';
  assert.deepEqual((await run(half, null)).low, [0, 0, 0]);
  assert.deepEqual((await run(half, '#f3ead6')).low, [243, 234, 214]);
  assert.deepEqual((await run(half, 'red')).low, [0, 0, 0]); // not a hex colour: black, as before
  assert.equal((await run(full, '#f3ead6')).sum, (await run(full, null)).sum);
});

await test('h.cells fills the wall out to the frame edge; fill: false and a channel draw only their own band', async () => {
  const alphaAt = (code: string, x: number, y: number) =>
    ink.page.evaluate(
      `(() => { ctx.reset(); const h = HK; ${code}; return ctx.getImageData(${String(x)}, ${String(y)}, 1, 1).data[3]; })()`,
    ) as Promise<number>;
  assert.equal(await alphaAt("h.cells(1440, 'floor', 1)", 540, 1900), 255);
  assert.equal(await alphaAt("h.cells(1440, 'floor', 1)", 540, 1000), 0);
  assert.equal(await alphaAt("h.cells(480, 'roof', 1)", 540, 20), 255);
  assert.equal(await alphaAt("h.cells(480, 'roof', 1)", 540, 1000), 0);
  assert.equal(await alphaAt("h.cells(1440, 'floor', 1, { fill: false })", 540, 1900), 0);
  assert.equal(await alphaAt("h.channel(600, 1400, 1, { wall: 'cells' })", 540, 1700), 0);
  assert.equal(await alphaAt("h.channel(600, 1400, 1, { wall: 'cells' })", 540, 100), 0);
});

await plain.close();
await ink.close();
