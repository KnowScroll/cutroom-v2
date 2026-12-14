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
  bgSeconds: Record<string, number> = {},
): Promise<string[]> => {
  const style = {
    palette: PALETTE,
    backgrounds: names.map((name) => ({ name, description: name })),
  };
  const r = (await stage.page.evaluate(
    `window.validateKit(${JSON.stringify(code)}, ${JSON.stringify(style)}, { bgDetail: 0, field: ${JSON.stringify(field)}, bgSeconds: ${JSON.stringify(bgSeconds)} })`,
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
    /background "active_tissue" leaves part of the frame unpainted at lt 0\.25: nothing is drawn from y 15\d\d to y 1920, x 0 to 1080 \(2\d% of the frame\)/,
  );
  assert.match(errors[0] ?? '', /h\.cells\(y, "floor"\) carries its wall down to y 1920/);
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

await test('a background that paints only the top half is refused, with its place, at any moment of the shot', async () => {
  const half = 'ctx.fillStyle = "#336"; ctx.fillRect(0, 0, h.W, 960);';
  const errors = await kitErrors(plain, plainKit(half), ['room']);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? '', /from y 960 to y 1920, x 0 to 1080 \(50% of the frame\)/);
  assert.match(errors[0] ?? '', /Paint every band of the frame from y 0 to y 1920/);
  // the advice must work where h.cells follows: it never says to paint the field colour first (that would hide an h.cells wall drawn later)
  assert.doesNotMatch(errors[0] ?? '', /field colour/);
  // a place that moves: the hole opens only later in the shot
  const moves = 'ctx.fillStyle = "#336"; ctx.fillRect(0, 0, h.W, lt < 3 ? h.H : 1200);';
  assert.match(
    (await kitErrors(plain, plainKit(moves), ['room']))[0] ?? '',
    /at lt 3\.25: nothing is drawn from y 1200/,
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

await test('only a name that clearly means a plain card is left unchecked, never white_blood_cells, end_plate or black_hole', async () => {
  const half = 'ctx.fillStyle = "#336"; ctx.fillRect(0, 0, h.W, 960);';
  for (const name of [
    'white_blood_cells',
    'end_plate',
    'black_hole',
    'plain_meadow',
    'title_hall',
  ]) {
    assert.equal((await kitErrors(plain, plainKit(half), [name])).length, 1, name);
  }
  for (const name of [
    'black',
    'black_card',
    'title_card',
    'end_screen',
    'white_field',
    'blank_slide',
    'void',
  ]) {
    assert.deepEqual(await kitErrors(plain, plainKit(half), [name]), [], name);
  }
});

const rgbAt = (code: string, x: number, y: number) =>
  ink.page.evaluate(
    `(() => { ctx.reset(); const h = HK; ${code}; return Array.from(ctx.getImageData(${String(x)}, ${String(y)}, 1, 1).data); })()`,
  ) as Promise<number[]>;

await test('h.cells beneath fibres or tiles hides nothing of them and leaves no hole; a height given as a string works', async () => {
  const fibres = "h.fibres(1440, 1920, 1, { fill: '#2a6f97' });";
  const tiles = "h.tiles(0, 620, 1, { colours: ['#336699', '#6699cc'], w: 250, h: 200 });";
  for (const [x, y] of [
    [540, 1800],
    [100, 1900],
    [900, 1600],
  ] as const) {
    const alone = await rgbAt(fibres, x, y);
    assert.deepEqual(
      await rgbAt(`${fibres} h.cells(1440, 'floor', 1);`, x, y),
      alone,
      `floor ${String(x)},${String(y)}`,
    );
    assert.equal(alone[3], 255);
  }
  for (const [x, y] of [
    [540, 100],
    [100, 300],
    [900, 480],
  ] as const) {
    const alone = await rgbAt(tiles, x, y);
    assert.deepEqual(
      await rgbAt(`${tiles} h.cells(620, 'roof', 1);`, x, y),
      alone,
      `roof ${String(x)},${String(y)}`,
    );
    assert.equal(alone[3], 255);
  }
  // nothing there before: the wall fills it, down to the edge and up to the edge
  assert.equal((await rgbAt("h.cells(1440, 'floor', 1);", 540, 1900))[3], 255);
  assert.equal((await rgbAt("h.cells(620, 'roof', 1);", 540, 10))[3], 255);
  assert.equal((await rgbAt("h.cells('1440', 'floor', 1);", 540, 1900))[3], 255);
});

const holeShot = async (field: string | null, kitBg: string, code: string, background = 'room') => {
  const r = await validateShot(plain, {
    code,
    background,
    kit: plainKit(kitBg),
    ck: { hero: null },
    ...(field === null ? {} : { field }),
  });
  return { gaps: r.errors.filter((e) => /nothing is drawn/.test(e)), kit: r.kitHoles ?? [] };
};

await test("a hole that is the kit's is reported as the kit's and is not the shot's error; the shot's own hole says what works", async () => {
  const moves = 'ctx.fillStyle = "#336"; ctx.fillRect(0, 0, h.W, lt < 0.05 ? h.H : 1200);';
  const call = "function draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt, 'room'); }";
  const kitHole = await holeShot(FIELD, moves, call);
  assert.deepEqual(kitHole.gaps, []);
  assert.equal(kitHole.kit.length, 1, kitHole.kit.join('\n'));
  assert.match(kitHole.kit[0] ?? '', /the kit's background "room" leaves from y 1200 to y 1920/);
  const full = 'ctx.fillStyle = "#336"; ctx.fillRect(0, 0, h.W, h.H);';
  const pan = await holeShot(
    FIELD,
    full,
    "function draw(ctx, lt, sh, h, kit) { ctx.translate(60, 0); kit.bg(ctx, lt, 'room'); }",
  );
  assert.equal(pan.gaps.length, 1);
  assert.deepEqual(pan.kit, []);
  assert.match(pan.gaps[0] ?? '', /your camera move/);
  assert.match(pan.gaps[0] ?? '', /Keep the edge out of the frame/);
  const never = await holeShot(
    FIELD,
    full,
    'function draw(ctx, lt, sh, h, kit) { ctx.fillStyle = "#fff"; ctx.fillRect(100, 100, 300, 300); }',
  );
  assert.match(never.gaps[0] ?? '', /Call kit\.bg\(ctx, lt, name\) first/);
});

await test('each place is sampled about once a second up to its longest planned shot: a hole open only from lt 4.2 to 8.8 is found', async () => {
  const hole =
    'ctx.fillStyle = "#336"; ctx.fillRect(0, 0, h.W, lt > 4.2 && lt < 8.8 ? 1000 : h.H);';
  const errors = await kitErrors(plain, plainKit(hole), ['room'], FIELD, { room: 10 });
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? '', /at lt 4\.25: nothing is drawn from y (99\d|1000) to/);
  // a place never planned to last that long is not asked about moments it never shows
  assert.deepEqual(await kitErrors(plain, plainKit(hole), ['room'], FIELD, { room: 3 }), []);
});

await test("each background's preview is drawn on a clear canvas, not over the place before it", async () => {
  // the second place paints only the top half; the lower half of its preview must be empty, not the first place's colour
  const kit = plainKit(
    'if (name === "first") { ctx.fillStyle = "#c00"; ctx.fillRect(0, 0, h.W, h.H); } else { ctx.fillStyle = "#336"; ctx.fillRect(0, 0, h.W, 960); }',
  );
  const style = {
    palette: PALETTE,
    backgrounds: ['first', 'second'].map((name) => ({ name, description: name })),
  };
  const bottomRed = (await plain.page.evaluate(`(async () => {
    const r = window.validateKit(${JSON.stringify(kit)}, ${JSON.stringify(style)}, { bgDetail: 0 });
    const img = new Image(); img.src = r.preview; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    // the preview sheet holds one frame per place side by side; read the lower-left of the last frame
    const d = g.getImageData(img.width - 20, img.height - 20, 1, 1).data;
    return d[0] > 150 && d[1] < 60;
  })()`)) as boolean;
  assert.equal(bottomRed, false, "the second place's preview showed the first place's red");
});

await test('the field is laid under the frame with the alpha, filter, blend mode and transform a shot left behind reset', async () => {
  const lowPixel = (shotBody: string) =>
    plain.page.evaluate(`(async () => {
      const kit = ${JSON.stringify(plainKit('ctx.fillStyle = "#336"; ctx.fillRect(0, 0, h.W, 960);'))};
      const tl = { W: 1080, H: 1920, fps: 30, total: 3, kit, assets: [], field: '#f3ead6', shots: [{ start: 0, dur: 3, lines: [], code: ${JSON.stringify('function draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt, "room"); ' + shotBody + ' }')} }] };
      await window.setup(tl); render(1, { still: true });
      return Array.from(ctx.getImageData(540, 1800, 1, 1).data);
    })()`) as Promise<number[]>;
  const clean = await lowPixel('');
  assert.deepEqual(clean, [243, 234, 214, 255]);
  const dirty = await lowPixel(
    'ctx.globalAlpha = 0.3; ctx.filter = "blur(6px)"; ctx.globalCompositeOperation = "multiply"; ctx.setTransform(2, 0, 0, 2, 0, 0); ctx.save(); /* unbalanced: the stage\'s restore then keeps the state above */',
  );
  assert.deepEqual(dirty, clean);
});

await test('h.cells fills beneath what is drawn in a template with a field, and plainly on top without one', async () => {
  const pixel = (field: boolean) =>
    ink.page.evaluate(`(() => {
      window.FIELD_ON = ${String(field)}; ctx.reset(); const h = HK;
      ctx.fillStyle = '#00f'; ctx.fillRect(0, 1600, 1080, 320);
      h.cells(1440, 'floor', 1);
      return Array.from(ctx.getImageData(540, 1800, 1, 1).data);
    })()`) as Promise<number[]>;
  assert.deepEqual(await pixel(true), [0, 0, 255, 255]); // beneath: the blue stays
  const on = await pixel(false);
  assert.notDeepEqual(on, [0, 0, 255, 255]); // on top: the wall covers it, so the old fault (a bare row) cannot return
  assert.equal(on[3], 255);
});

await plain.close();
await ink.close();
