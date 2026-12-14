// cutroom-v2 #141: the ready drawing of engine/ink.js ("drawing: ink" in a template's checks), and the checks that came with it: a call
// the canvas silently skips is sent back with its line, and an empty or dotted place is refused (run 20261213-183155 had both)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openStage, type Stage } from './fixtures/stage.ts';

interface Verdict {
  ok: boolean;
  errors: string[];
}
const ink = await openStage();
await ink.page.evaluate('window.useInk()');
const plain = await openStage();

const STYLE = {
  palette: {
    hero: '#3f46c8',
    hero2: '#5b7cf0',
    follow: '#ffc61a',
    other: '#158a78',
    strong: '#c8321f',
    ink: '#1d1a4a',
    paper: '#fffaf0',
  },
  backgrounds: [{ name: 'place', description: 'the place' }],
};
const kit = (bg: string, before = '') =>
  `function makeKit(h) {\n${before}\nreturn { ...h.look(${JSON.stringify(STYLE.palette)}), bg: (ctx, lt, name) => {\n${bg}\n} };\n}`;
const call = (stage: Stage, fn: string, ...args: unknown[]) =>
  stage.page.evaluate(
    `window.${fn}(${args.map((a) => JSON.stringify(a)).join(', ')})`,
  ) as Promise<Verdict>;
const kitErrors = async (bg: string, first = '') =>
  (await call(ink, 'validateKit', kit(bg, first), STYLE, { bgDetail: 4 })).errors.join('\n');

const DRAW: Record<string, string> = {
  body: "h.body([[300, 800], [700, 760], [740, 1100], [320, 1120]], 'hero', { seams: 2, seats: [[740, 940, 60]] })",
  ball: "h.ball(540, 900, 250, 'hero', { seats: [[790, 900, 60]] })",
  slab: "h.slab(300, 700, 400, 300, 'hero', { bolts: true })",
  bit: "h.bit(540, 900, 1, { kind: 'drop' })",
  gear: "h.gear(540, 900, 200, 0.3, 'hero')",
  person: "h.person(540, 1300, 800, { pose: 'run', t: 0.4, hot: 'thigh' })",
  cells: "h.cells(900, 'floor', 1)",
  crowd: 'h.crowd(500, 1400, 1)',
  channel: "h.channel(600, 1400, 1, { wall: 'pipe' })",
  fibres: 'h.fibres(300, 900, 1)',
  rooms: 'h.rooms(300, 900, 1)',
  tiles: 'h.tiles(300, 900, 1, { core: true })',
  pipe: 'h.pipe([[100, 600], [600, 600], [600, 1200]], 1)',
  outdoors: 'h.outdoors(1)',
  indoors: 'h.indoors(1)',
  machine: 'h.machine(1)',
  arrow: 'h.arrow([200, 900], [800, 900], { bow: 40 })',
  inset: "h.inset(540, 900, 220, [200, 1200], 2, R => h.ball(0, 0, R / 2, 'hero'))",
};

await test('every ready drawing shows something, shows the same twice, and takes the context first too', async () => {
  for (const [name, code] of Object.entries(DRAW)) {
    const r = (await ink.page.evaluate(
      `(() => { const h = HK, one = f => { ctx.reset(); ctx.fillStyle = '#888888'; ctx.fillRect(0, 0, 1080, 1920); const a = snap(); f(); return [a, snap()]; };
        const [a, b] = one(() => { ${code}; }), [, c] = one(() => { ${code}; }), [, d] = one(() => { ${code.replace('(', '(ctx, ')}; });
        const w = window.inkWatch(() => { ${code}; });
        return { shows: diff(a, b), same: diff(b, c), withCtx: diff(b, d), errors: w.errors }; })()`,
    )) as { shows: number; same: number; withCtx: number; errors: string[] };
    assert.ok(r.shows > 0.05, `${name} draws nothing (${String(r.shows)})`);
    assert.equal(r.same, 0, `${name} is not the same twice`);
    assert.equal(r.withCtx, 0, `${name} with ctx first`);
    assert.deepEqual(r.errors, [], name);
  }
});

await test('a thing sits exactly in the seat: the hole is cut and its centre is given back', async () => {
  const r = (await ink.page.evaluate(
    `(() => { ctx.reset(); const b = HK.ball(540, 900, 250, '#3f46c8', { seats: [[790, 900, 60]], shine: false }); const at = (x, y) => [...ctx.getImageData(x * ctx.getTransform().a, y * ctx.getTransform().d, 1, 1).data]; return { seats: b.seats, hole: at(775, 900)[3], body: at(540, 900) }; })()`,
  )) as { seats: number[][]; hole: number; body: number[] };
  assert.deepEqual(r.seats, [[790, 900]]);
  assert.equal(r.hole, 0, 'the place shows through the seat');
  assert.deepEqual(r.body, [63, 70, 200, 255]);
});

await test('a kit from the ready places passes; a place that stands still, is bare or is full of dots does not', async () => {
  assert.equal(
    await kitErrors('h.rooms(0, 620, lt); h.channel(620, 1440, lt); h.rooms(1440, 1920, lt);'),
    '',
  );
  assert.equal(await kitErrors('h.machine(lt);'), '');
  const still = await kitErrors(
    'h.rooms(0, 620, 1); h.channel(620, 1440, 1); h.rooms(1440, 1920, 1);',
  );
  assert.match(still, /stands still.*h\.channel.*No loose dots, no glow/);
  assert.doesNotMatch(still, /particles/);
  const bare = await kitErrors(
    "ctx.fillStyle = '#fff6df'; ctx.fillRect(0, 0, 1080, 1920); h.bit(200 + lt * 90, 400, 1);",
  );
  assert.match(bare, /is almost empty: its detail score/);
  const dot = (end: string) =>
    `h.machine(lt); const r = h.rng(3); for (let i = 0; i < 30; i++) { ctx.beginPath(); ctx.arc(r() * 1080, r() * 1900 + lt * 9, 8, 0, 7); ctx.fillStyle = '#ffc61a'; ctx.fill(); ${end} }`;
  assert.match(await kitErrors(dot('')), /30 small loose dots/);
  assert.equal(await kitErrors(dot('ctx.stroke();')), '', 'small outlined things are things');
});

await test('replay: what the canvas skips without a word comes back with its line', async () => {
  const good = 'h.machine(lt);';
  const twice = await kitErrors(
    `${good}\nh.rr(100, 600, 300, 200, 30);\nctx.beginPath(); ctx.fillStyle = '#ffffff';\nctx.fill();`,
  );
  assert.match(
    twice,
    /ctx\.fill\(\) has no shape to draw.*beginPath\(\) came again.*your code line \d+: `ctx\.fill\(\);`/,
  );
  const nan = await kitErrors(
    `${good}\nctx.beginPath();\nctx.moveTo(h.rng(8) * 0.13, 600); ctx.lineTo(400, 700); ctx.stroke();`,
  );
  assert.match(
    nan,
    /ctx\.moveTo\(NaN, 600\): a value is not a number.*h\.rng\(seed\) gives a function.*your code line/,
  );
  assert.match(
    await kitErrors(`${good}\nh.rr('a', 600, 300, 200, 30); ctx.fill();`),
    /h\.rr\('a', 600, 300, 200, 30\): its first 4 values are numbers/,
  );
  assert.equal(
    await kitErrors(
      `${good}\nh.rr(ctx, 100, 600, 300, 200, 30); ctx.fillStyle = '#ffffff'; ctx.fill();`,
    ),
    '',
  );
  const asset = await call(
    ink,
    'validateAsset',
    "function drawAsset(ctx, p, h, kit) { h.ball(0, 0, 200, 'hero'); h.rr(-50, -50, 100, 100, 9); ctx.beginPath(); ctx.fill(); }",
    { id: 'a', w: 420, h: 420, states: [{}] },
    kit(good),
    {},
  );
  assert.match(asset.errors.join('\n'), /no shape to draw/);
});

await test('code that draws right is never noted: nothing filled yet, a line at its start, a box without a radius', async () => {
  const fine = [
    // no seat is filled yet
    "for (const n of [0, 3]) { ctx.beginPath(); for (let i = 0; i < n; i++) ctx.arc(200 + i * 90, 900, 40, 0, 7); ctx.fillStyle = '#ffc61a'; ctx.fill(); ctx.stroke(); }",
    // a line that draws itself, at its start
    'ctx.beginPath(); for (let i = 0; i < Math.round(lt * 0); i++) ctx.lineTo(i * 9, 700); ctx.stroke();',
    // the far side of a grid: some lines have no point on this side
    'for (let g = 0; g < 4; g++) { ctx.beginPath(); for (let i = 0; i < 9; i++) if (g < 2) ctx.lineTo(i * 90, 600 + g * 50); ctx.stroke(); }',
    // a box with square corners, a shape only drawn when it is wanted, a clip, optional last values
    'h.rr(100, 600, 300, 200); ctx.fill(); ctx.beginPath(); ctx.roundRect(100, 600, 300, 200, undefined); ctx.fill();',
    'h.rr(100, 600, 300, 200, 9); if (lt > 99) ctx.fill(); ctx.beginPath(); ctx.arc(500, 700, 90, 0, 7, undefined); ctx.fill(); ctx.stroke();',
    'ctx.save(); ctx.beginPath(); ctx.rect(0, 600, 900, 300); ctx.clip(); ctx.beginPath(); ctx.fill(); ctx.restore();',
  ];
  for (const code of fine) assert.equal(await kitErrors(`h.machine(lt);\n${code}`), '', code);
});

await test('a helper given nonsense ends, and one given too little says so', async () => {
  for (const [code, says] of [
    [
      "h.ball(540, 900); h.slab(1, 2, 3, undefined, 'hero')",
      /h\.ball\(540, 900\): its first 3 values are numbers/,
    ],
    ['h.tiles(0)', /h\.tiles\(0\): its first 2 values are numbers/],
  ] as const)
    assert.match(await kitErrors(`h.machine(lt);\n${code};`), says);
  const wild = [
    'h.tiles(0, 1900, 1, { w: -40, h: -10, r: -5 })',
    'h.tiles(0, 1900, 1, { w: 0.001, h: 0.001, colours: [] })',
    'h.tiles(900, 100, 1, { w: 1e12, h: 1e12 })',
    'h.rooms(900, -1e9, 1, { size: -4 })',
    'h.rooms(0, 1e15, 1, { size: 0.01 })',
    'h.fibres(900, 100, 1)',
    'h.fibres(0, 1e15, 1)',
    'h.crowd(900, 100, 1, { n: 1e9, size: -3 })',
    'h.channel(900, 100, 1, { wall: "pipe", colours: [] })',
    "h.gear(540, 900, -200, 0, 'hero', { teeth: 1e9 })",
    "h.gear(540, 900, 200, 0, 'hero', { teeth: -3 })",
    "h.ball(540, 900, -5, 'hero', { seams: 1e9, ry: -9 })",
    "h.slab(540, 900, -5, -5, 'hero', { r: -9, seams: 1e9, bolts: true })",
    "h.body([[0, 0], [9, 9], [0, 9]], 'hero', { seams: 1e9, sharp: -50 })",
    'h.pipe([[0, 0], [90, 0], [90, 90]], 1, { r: -20 })',
    'h.person(540, 900, -800, { pose: "fly" })',
    'h.inset(540, 900, -100, [0, 0], 2, () => {})',
    'h.arrow([0, 0], [0, 0], { w: -9 })',
    'h.cells(900, "floor", 1, { colours: [], speed: 1e12 })',
  ];
  const ms = (await ink.page.evaluate(
    `(() => { const h = HK, out = {}; ${wild.map((c, i) => `{ ctx.reset(); const t = performance.now(); ${c}; ctx.getImageData(0, 0, 1, 1); out[${String(i)}] = performance.now() - t; }`).join('\n')} return out; })()`,
  )) as Record<string, number>;
  wild.forEach((c, i) => {
    assert.ok((ms[i] ?? 1e9) < 3000, `${c} took ${String(ms[i])} ms`);
  });
});

await test('without "drawing: ink" nothing changes: no new helper, no new check, the old messages', async () => {
  const own = (await plain.page.evaluate(
    "['body', 'bit', 'person', 'channel', 'look', 'bow'].filter(k => k in HK)",
  )) as string[];
  assert.deepEqual(own, []);
  const code = `function makeKit(h) { const f = (s, w = 700) => w + ' ' + s + 'px "Nunito"'; return { palette: {}, font: f, panel: () => {}, title: (c, t, x, y) => { c.font = f(60); c.fillText(t, x, y); }, post: () => {}, bg: (ctx) => { ctx.fillStyle = '#204060'; ctx.fillRect(0, 0, 1080, 1920); h.rr(10, 10, 50, 50, 5); ctx.beginPath(); ctx.fill(); } }; }`;
  const r = await call(plain, 'validateKit', code, STYLE, {});
  assert.match(r.errors.join('\n'), /add drifting particles, a breathing glow/);
  assert.doesNotMatch(r.errors.join('\n'), /no shape to draw|h\.channel/);
});

await test('#166: the draws-nothing watch runs for a template without "drawing: ink", and the ink rules stay out', async () => {
  const watched = await openStage();
  const probe = (code: string) =>
    watched.page.evaluate(
      `(() => { const w = window.inkWatch(() => { ${code}; }); return w; })()`,
    ) as Promise<{ errors: string[]; dots: number }>;
  const bad = 'ctx.beginPath(); ctx.arc(NaN, 10, 5, 0, 6.28); ctx.fill()';
  assert.deepEqual((await probe(bad)).errors, [], 'switched off: nothing is watched');
  await watched.page.evaluate('window.useWatch()');
  assert.match(
    (await probe(bad)).errors[0] ?? '',
    /a value is not a number, so the canvas draws nothing/,
  );
  assert.equal(await watched.page.evaluate('window.INK_ON'), undefined);
  assert.deepEqual(await watched.page.evaluate("['body', 'bit', 'look'].filter(k => k in HK)"), []);
  await watched.close();
});

await ink.close();
await plain.close();

// cutroom-v2 #176 (run 20261214-173809, shot 4): kit.title(..., {color: 'ink'}) drew pale text on a pale panel because the option was
// read as a colour name nobody resolved. Both spellings now work, a palette name or a colour, and the stage refuses text that is
// drawn in almost the colour of what is right behind it.
import { validateShot } from './fixtures/stage.ts';
const fresh = await openStage();
await fresh.page.evaluate('window.useInk()');
const GROUND = kit("ctx.fillStyle = '#fffaf0'; ctx.fillRect(0, 0, h.W, h.H);");
const look = async (inner: string) =>
  (
    await validateShot(fresh, {
      kit: GROUND,
      code: `function draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt, 'place'); ${inner} }`,
    })
  ).errors.filter((e) => /almost the same colour/.test(e));

await test('ink: color and colour both set a text and a panel, as a palette name or a colour', async () => {
  for (const opt of ['color', 'colour']) {
    // ink on paper reads, whichever way it is spelled
    assert.deepEqual(await look(`kit.title(ctx, 'SHAPE CHANGES', 540, 800, { size: 60, ${opt}: 'ink' });`), [], opt); // prettier-ignore
    assert.deepEqual(await look(`kit.title(ctx, 'SHAPE CHANGES', 540, 800, { size: 60, ${opt}: '#1d1a4a' });`), [], opt); // prettier-ignore
  }
  // a pale text on the pale ground is refused, and the message names the text and its colour
  for (const opt of ['color', 'colour']) {
    const e = await look(
      `kit.title(ctx, 'SHAPE CHANGES', 540, 800, { size: 60, ${opt}: 'paper' });`,
    );
    assert.equal(e.length, 1, opt);
    assert.match(
      e[0] ?? '',
      /text "SHAPE CHANGES" is drawn in #fffaf0 on a background of almost the same colour/,
    );
  }
  // a panel takes the colour too (either spelling): paper words on a paper panel are refused, on an ink panel they read
  const onPanel = (o: string) => look(`kit.panel(ctx, 200, 700, 680, 200, ${o}); kit.title(ctx, 'ON PANEL', 540, 800, { size: 60, color: 'paper' });`); // prettier-ignore
  assert.equal((await onPanel('{}')).length, 1);
  assert.deepEqual(await onPanel("{ colour: 'ink' }"), []);
  assert.deepEqual(await onPanel("{ color: 'ink' }"), []);
});

await test("ink: the contrast check leaves fades, outlines, shadows and the engine's captions alone", async () => {
  // a fade in: the text is not yet fully shown
  assert.deepEqual(
    await look("kit.title(ctx, 'FADING', 540, 800, { size: 60, color: 'paper', k: 0.05 });"),
    [],
  );
  // pale text with a dark outline drawn round it
  assert.deepEqual(
    await look(
      "ctx.font = kit.font(60, 900); ctx.textAlign = 'center'; ctx.lineWidth = 10; ctx.strokeStyle = '#111111'; ctx.strokeText('OUTLINED', 540, 800); ctx.fillStyle = '#fffaf0'; ctx.fillText('OUTLINED', 540, 800);",
    ),
    [],
  );
  // pale text with a dark shadow
  assert.deepEqual(
    await look(
      "ctx.font = kit.font(60, 900); ctx.textAlign = 'center'; ctx.shadowColor = '#111111'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 4; ctx.fillStyle = '#fffaf0'; ctx.fillText('SHADOWED', 540, 800);",
    ),
    [],
  );
  // a shadow in the colour of the text is no help
  assert.equal(
    (await look("ctx.font = kit.font(60, 900); ctx.textAlign = 'center'; ctx.shadowColor = '#fffaf0'; ctx.shadowBlur = 8; ctx.fillStyle = '#fffaf0'; ctx.fillText('SAME', 540, 800);")).length, // prettier-ignore
    1,
  );
});

await test('ink: pale text over a hand-made dark copy of itself (same words, 5 px off) is not refused, and the same words in the paper colour still are', async () => {
  const T = "ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = kit.font(60, 900);";
  assert.deepEqual(
    await look(
      `${T} ctx.fillStyle = '#111111'; ctx.fillText('DROP COPY', 545, 805); ctx.fillStyle = '#fffaf0'; ctx.fillText('DROP COPY', 540, 800);`,
    ),
    [],
  );
  assert.equal(
    (await look(`${T} ctx.fillStyle = '#fffaf0'; ctx.fillText('DROP COPY', 540, 800);`)).length,
    1,
  );
});

await fresh.close();
