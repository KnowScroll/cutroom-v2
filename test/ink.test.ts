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

await ink.close();
await plain.close();
