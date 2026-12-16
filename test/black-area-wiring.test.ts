// cutroom-v2 #156: the wires that carry a template's black_area decision and its field colour to the gate and the stage. Each one fails
// a test when removed: the template's line (the table), frames.light in job.ts (job.test.ts: a black reel), field in asset_reel.mjs (here).
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { frameSetup } from '../src/gates/frames.ts';

const repo = path.join(import.meta.dirname, '..');

await test("asset_reel.mjs gives the template's field to the timeline (tl.field) and to the kit check (ck.field)", async () => {
  const src = await readFile(path.join(repo, 'engine', 'asset_reel.mjs'), 'utf8');
  assert.match(
    src,
    /const FIELD = \(\) => \(\/\^#\(\[0-9a-f\]\{3\}\|\[0-9a-f\]\{6\}\)\$\/i\.test\(checks\(\)\.field/,
  );
  assert.match(src, /\.\.\.\(FIELD\(\) \? \{ field: FIELD\(\) \} : \{\}\), zoom:/, 'the timeline');
  assert.match(
    src,
    /window\.validateKit\(code, st, k\)[^\n]*\{ bgDetail: \+checks\(\)\['background detail'\] \|\| 0, field: FIELD\(\), bgSeconds: bgSeconds\(plan\), used: plan\.shots\.map\(s => s\.background\) \}/,
    'the kit check, with how long each place is shown and which places the shots are in',
  );
  assert.match(
    src,
    /log\(`shot\$\{i \+ 1\}: kit hole: \$\{m\}`\)/,
    'the kit holes a shot showed, for the harness',
  );
});

// every template in templates/: how black_area runs for it and why (the recorded films of each were replayed; see PR #159)
const TABLE: Record<string, { black: 'block' | 'info'; field: string | null }> = {
  'breakdown-explainer': { black: 'block', field: '#f3ead6' },
  'comic-story': { black: 'block', field: '#f3ead6' },
  'stick-figure': { black: 'block', field: null },
  'low-poly': { black: 'block', field: null },
  'countryball-map-story': { black: 'block', field: null },
  'lowpoly-cutaway-explainer': { black: 'block', field: null },
  'globe-zoom-explainer': { black: 'info', field: null },
  kurzgesagt: { black: 'info', field: null },
  'speedramp-mechanism-explainer': { black: 'info', field: null },
  'pixel-sim-explainer': { black: 'info', field: null },
  'sourced-cutaway-explainer': { black: 'info', field: null },
  minecraft: { black: 'block', field: null },
  'toon3d-story': { black: 'block', field: null },
  'toon3d-story-2d': { black: 'block', field: null },
  'dan-koe': { black: 'info', field: null },
  'mirror-parable': { black: 'info', field: null },
  'lowpoly-chain-explainer': { black: 'info', field: null },
};

await test("each original template's black_area mode and field colour are the decided ones", async () => {
  const dir = path.join(repo, 'templates');
  const names = (await readdir(dir))
    .filter((f) => f.endsWith('.md') && f !== '_base.md')
    .map((f) => f.slice(0, -3));
  assert.deepEqual(
    names.sort(),
    Object.keys(TABLE).sort(),
    'a new template needs a decision in this table',
  );
  for (const name of names) {
    const text = await readFile(path.join(dir, `${name}.md`), 'utf8');
    const want = TABLE[name];
    assert.ok(want);
    const setup = frameSetup(text);
    const mode = (settings: typeof setup.settings): string =>
      settings.black_area?.mode ?? (setup.light ? 'block' : 'info');
    assert.equal(mode(setup.settings), want.black, name);
    const field =
      /^\s*-?\s*field\s*:\s*(\S+)\s*$/im.exec(text.split('## checks')[1] ?? '')?.[1] ?? null;
    assert.equal(field, want.field, `${name} field`);
  }
});
