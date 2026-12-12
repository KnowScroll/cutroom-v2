import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { KIT, openStage, validateShot, type Stage } from './fixtures/stage.ts';

// Job 5 (mirror-parable, KnowScroll#906): 90 px numbers about 463 px wide on columns 320 px apart always overlapped. The template
// now sets column numbers at 56 px with the unit on its own line. This replays the number shot's layout (the recorded shot 8:
// columns at x 380 and 700, numbers above them) on the local stage at the template's size, and at 90 px to show the check can fail.

const template = await readFile(
  path.join(import.meta.dirname, '..', 'templates', 'mirror-parable.md'),
  'utf8',
);

// the two numbers drawn above the columns the way the template says: number 92 px above the column top, its unit 40 px above it
const numbers = (size: number): string => `function draw(ctx, lt, sh, h, kit) {
  kit.bg(ctx, lt);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const [x, top, value] of [[380, 750, '94,500,000'], [700, 771, '91,400,000']]) {
    ctx.font = kit.font(${String(size)}, 700); ctx.fillStyle = '#73e1d5'; ctx.fillText(value, x, top - 92);
    ctx.font = kit.font(40, 700); ctx.fillStyle = '#7c7c7c'; ctx.fillText('miles', x, top - 40);
    ctx.fillStyle = '#73e1d5'; ctx.fillRect(x - 75, top, 150, 420);
  }
}`;

const stage: Stage = await openStage();

await test('the template sets column numbers at 56 px with the unit on its own line', () => {
  assert.match(template, /column numbers 56 px bold with their unit 40 px on its own line/);
  assert.match(template, /A's number \(56 px bold/);
  assert.doesNotMatch(template, /numbers 90 px/);
  assert.doesNotMatch(template, /A's number \(90 px/);
});

await test('the template pairs column A, the chip and the line, and bans template jargon in compare tags', () => {
  assert.match(template, /Column A always shows the number the lines say FIRST/);
  assert.match(template, /Never a deliberate mismatch between a chip and the number above it/);
  assert.match(template, /never "small case"/);
});

await test('the director flags big or touching numbers, mismatched chips and jargon tags', () => {
  const flag = template.split('## director')[1] ?? '';
  assert.match(flag, /column number is larger than 56 px/);
  assert.match(flag, /change or difference/);
  assert.match(template, /size = min\(240, 240 \* 920/);
  assert.match(template, /does the same thing as \[the small case/);
  assert.match(flag, /chip word is not the word its own line uses/);
  assert.match(flag, /"small case"/);
});

await test('two 56 px numbers at the columns x positions do not overlap on the stage', async () => {
  const r = await validateShot(stage, { code: numbers(56), kit: KIT });
  assert.deepEqual(
    r.errors.filter((e) => /overlap/.test(e)),
    [],
  );
});

await test('the same numbers at 90 px do overlap (the check can fail)', async () => {
  const r = await validateShot(stage, { code: numbers(90), kit: KIT });
  assert.ok(
    r.errors.some((e) => /overlap/.test(e)),
    r.errors.join('\n'),
  );
});

await stage.close();
