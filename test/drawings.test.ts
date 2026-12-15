// h.heights and h.water (engine/stage_asset.html) and the still-picture remark (cutroom-v2 #180). The stage's own checks must see what the
// helpers draw (overlaps, numbers said, labels), and a picture that stands still is sent back once, softly.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { body, KIT, openStage, validateShot, type Line, type Stage } from './fixtures/stage.ts';

const stage: Stage = await openStage();
const said = { numbers: 'said' };
const line = (text: string, end = 3.4): Line[] => [{ who: 'narrator', text, start: 0.3, end }];
const pair = `[{name: 'Open ocean', value: 1, unit: 'm', color: '#2f7fe8'}, {name: 'Bay of Fundy', value: 11.7, unit: 'm', color: '#24b6d8'}]`;
const draw = (body: string) => `function draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt); ${body} }`;

await test('h.heights draws the columns at their true ratio, and the numbers on them are the ones the line says', async () => {
  const timed = pair
    .replace("color: '#2f7fe8'", "color: '#2f7fe8', numK: lt - 1.2")
    .replace("color: '#24b6d8'", "color: '#24b6d8', numK: lt - 2.4");
  const ratio = draw(`const r = h.heights(${timed}, {lt});
    const a = r.columns[0], b = r.columns[1];
    if (Math.abs((b.y1 - b.y0) / (a.y1 - a.y0) - 11.7) > 0.01) throw new Error('ratio ' + (b.y1 - b.y0) / (a.y1 - a.y0));
    if (a.y1 !== b.y1) throw new Error('not on one baseline');`);
  const ok = await validateShot(stage, {
    code: ratio,
    lines: line('The open ocean one metre, the bay eleven point seven metres.'),
    ck: said,
  });
  assert.ok(ok.ok, ok.errors.join(' | '));
  // the number tags are tracked texts: the 1 m the line never says is found
  const bad = await validateShot(stage, {
    code: ratio,
    lines: line('The bay rises eleven point seven metres.', 7),
    dur: 8,
    ck: said,
  });
  assert.ok(!bad.ok && bad.errors.some((e) => /"1 m"/.test(e)), bad.errors.join(' | '));
});

await test('h.heights registers its columns as things: a column drawn over another covers it', async () => {
  const r = await validateShot(stage, {
    code: draw(
      `h.heights(${pair}, {lt}); h.heights([{name: 'Big', value: 9, unit: 'm', color: '#ff8800'}], {lt, x0: 240, x1: 440});`,
    ),
    lines: line('Eleven point seven metres against one metre.'),
  });
  assert.ok(!r.ok && r.errors.some((e) => /covers/.test(e)), r.errors.join(' | '));
});

await test('h.heights takes colours by palette name or hex, and a water column waves; no items is an error', async () => {
  const ok = await validateShot(stage, {
    code: draw(
      `h.heights([{name: 'A', value: 2, unit: 'm', color: 'accent', water: true}, {name: 'B', value: 3, unit: 'm', color: '#ff8800'}], {lt, k: 0.5});`,
    ),
    lines: line('Two metres, then three metres.'),
  });
  assert.ok(ok.ok, ok.errors.join(' | '));
  const none = await validateShot(stage, {
    code: draw(`h.heights([], {lt});`),
    lines: line('Nothing.'),
  });
  assert.ok(!none.ok && none.errors.some((e) => /h\.heights/.test(e)), none.errors.join(' | '));
});

await test('h.water draws a surface that rises with its level over a floor, in a palette name or hex', async () => {
  const code =
    draw(`const lo = h.water({level: 0.2, floor: 'slope', color: '#2f7fe8'}), hi = h.water({level: 0.9, floor: 'shelf', color: 'accent', floorColor: '#7c66d9', lt, waves: [{at: 0.3, size: 0.6}]});
    if (!(hi.surface(0.1) < lo.surface(0.1))) throw new Error('level does not raise the surface');
    if (!(lo.floor(1) < lo.floor(0))) throw new Error('slope does not rise to the coast');
    if (!(hi.y1 > hi.y0 && hi.x1 > hi.x0)) throw new Error('no box');`);
  const r = await validateShot(stage, {
    code: code.replace('const lo', 'const lo'),
    lines: line('The tide comes in.'),
    ck: said,
  });
  // two waters drawn in one box cover each other: that is the check seeing them, so draw them apart
  assert.ok(
    r.errors.every((e) => /covers/.test(e)),
    r.errors.join(' | '),
  );
  const apart =
    draw(`const a = h.water({level: 0.5, floor: 'flat', y: 300, h: 400}), b = h.water({level: 0.5, floor: 'shelf', y: 900, h: 400, waves: [{at: 0.5}]});
    kit.tag(ctx, 'Sea', ...h.label(a, 'above')); if (a.surface(0.5) < 300) throw new Error('surface outside its box');`);
  const ok = await validateShot(stage, { code: apart, lines: line('The tide comes in.') });
  assert.ok(ok.ok, ok.errors.join(' | '));
});

await test('a heights or water shot is not refused for the "uses" the plan lists', async () => {
  const giraffe = body('giraffe', '#eba002');
  const r = await validateShot(stage, {
    code: draw(`h.heights(${pair}, {lt});`),
    lines: line('The open ocean one metre, the bay eleven point seven metres.'),
    assets: [giraffe],
    ck: { uses: ['giraffe'] },
  });
  assert.ok(r.ok, r.errors.join(' | '));
  const plain = await validateShot(stage, {
    code: draw(`kit.bg(ctx, lt);`),
    assets: [giraffe],
    ck: { uses: ['giraffe'] },
  });
  assert.ok(
    !plain.ok && plain.errors.some((e) => /giraffe/.test(e)),
    'a shot without them is still refused',
  );
});

await test('the copy line of the template: two numbers said one after the other each show on their own cue', async () => {
  const md = readFileSync(
    path.join(import.meta.dirname, '..', 'templates', 'kurzgesagt.md'),
    'utf8',
  );
  const copy = /`(h\.heights\(\[\{name: 'Open ocean'[^`]*)`/.exec(md)?.[1];
  assert.ok(copy, 'the heights copy line is in the template');
  const palette = { tag_open_ocean: '#2f7fe8', tag_bay_of_fundy: '#24b6d8' };
  const kit = KIT.replace(
    "night: '#0b0f24'",
    `night: '#0b0f24', ${Object.entries(palette)
      .map(([k, v]) => `${k}: '${v}'`)
      .join(', ')}`,
  );
  const say = line('Start with one metre. The bay is eleven point seven metres.', 7);
  const ok = await validateShot(stage, {
    code: draw(`${copy};`),
    kit,
    dur: 8,
    lines: say,
    ck: said,
  });
  assert.ok(ok.ok, ok.errors.join(' | '));
  const shared = draw(`h.heights(${pair}, {lt, numK: lt - h.cue('metres')});`);
  const bad = await validateShot(stage, { code: shared, dur: 8, lines: say, ck: said });
  assert.ok(!bad.ok, 'one shared numK shows every number at the first metres');
});

await test('h.heights: four ordinary names do not touch, and a ratio over 60 is refused with the way out', async () => {
  const four = ['Apple', 'Orange juice', 'Fruit yoghurt', 'Can of cola'].map(
    (n, i) => `{name: '${n}', value: ${String(19 + i * 5)}, unit: 'g', color: '#2f7fe8'}`,
  );
  const ok = await validateShot(stage, {
    code: draw(`h.heights([${four.join(',')}], {lt});`),
    lines: line('Nineteen grams, twenty-four grams, twenty-nine grams, thirty-four grams.'),
  });
  assert.ok(ok.ok, ok.errors.join(' | '));
  const wide = await validateShot(stage, {
    code: draw(
      `h.heights([{name: 'A', value: 1, unit: 'm'}, {name: 'B', value: 1000, unit: 'm'}], {lt});`,
    ),
    lines: line('One metre against a thousand metres.'),
  });
  assert.ok(
    !wide.ok && wide.errors.some((e) => /copies view|dive/.test(e)),
    wide.errors.join(' | '),
  );
});

await test('h.heights: a second column that grows on its own later word passes, and its tags wait for it', async () => {
  const code = draw(`h.heights([
    {name: 'Open ocean', value: 1, unit: 'm', color: '#2f7fe8', k: h.easeOut((lt - 0.4) / 0.9), numK: lt - 1.5, nameK: lt - 0.7},
    {name: 'Bay of Fundy', value: 11.7, unit: 'm', color: '#24b6d8', k: h.easeOut((lt - 3.2) / 0.9), numK: lt - 4.4, nameK: lt - 0.7}], {lt});`);
  const r = await validateShot(stage, {
    code,
    dur: 8,
    lines: line('The open ocean rises one metre. Then the bay rises eleven point seven metres.', 7),
    ck: said,
  });
  assert.ok(r.ok, r.errors.join(' | '));
});

await test('h.water: a wave over a dry shelf draws no water on the land', async () => {
  const r = await validateShot(stage, {
    code: draw(`const dry = h.water({level: 0.2, floor: 'shelf', waves: [{at: 0.8, size: 1}]}), flat = h.water({level: 0.2, floor: 'shelf'});
      if (Math.abs(dry.surface(0.8) - flat.surface(0.8)) > 0.01) throw new Error('a wave bumps the water on dry land');`),
    lines: line('The tide is out.'),
  });
  assert.ok(r.ok, r.errors.join(' | '));
});

await test('asset_reel.mjs: the still remark is not asked for the close or for a plain chart', () => {
  const src = readFileSync(
    path.join(import.meta.dirname, '..', 'engine', 'asset_reel.mjs'),
    'utf8',
  );
  assert.match(src, /const stillOn = [^\n]*!== 'close'[^\n]*!s\.chart\?\.simple/);
});

// the picture that stands still: only the (drifting) background moves
const still = (code: string, dur: number) =>
  validateShot(stage, {
    code,
    dur,
    lines: line('A slow line.', dur - 0.6),
    ck: { still: [5, 3.5, 0.002] },
  });
const held = draw(`h.heights(${pair}, {lt: 0});`);
const lively = draw(`h.heights(${pair}, {lt: 0, k: Math.min(1, lt / 5)});`);

await test('a shot over 5 s in which nothing but the background changes for more than 3.5 s is reported, with the seconds', async () => {
  const r = await still(held, 8);
  assert.ok(r.ok, r.errors.join(' | '));
  assert.ok(r.still && r.still.gap > 3.5 && r.still.from < 1.5, JSON.stringify(r.still));
});

await test('a shot that keeps changing, a short one and a shot with no limit are not reported', async () => {
  assert.equal((await still(lively, 8)).still ?? null, null);
  assert.equal((await still(held, 4.6)).still ?? null, null);
  const free = await validateShot(stage, { code: held, dur: 8, lines: line('A slow line.', 7) });
  assert.equal(free.still ?? null, null);
});

await test('kurzgesagt.md: only round bodies in space keep the night side, and heights and water are named with a line to copy', () => {
  const md = readFileSync(
    path.join(import.meta.dirname, '..', 'templates', 'kurzgesagt.md'),
    'utf8',
  );
  assert.ok(!/laid over every thing/.test(md), 'the night side is not laid over every thing');
  assert.ok(!/night side is on its LEFT/.test(md) || /Only a round body in space/.test(md));
  assert.match(md, /shade \('night' or 'none'/);
  assert.doesNotMatch(md, /shade on its left edge|left-edge|'edge'/);
  assert.ok(md.includes('column | heights | water]'), 'both are in the VIEW list');
  for (const view of ['heights', 'water']) {
    assert.match(md, new RegExp(`- ${view} \\(`), `${view} has a views entry`);
  }
  assert.match(md, /`h\.heights\(\[\{name:/);
  assert.match(md, /`const sea = h\.water\(\{/);
  assert.match(md, /heights \(how high, how deep, how much of one thing in two to four places/);
});

await stage.close();
