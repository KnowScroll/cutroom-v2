import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { sectionsOf } from '../src/templates.ts';

// Slice 2 of the all-template rollout (#158): the shared rules in templates/_base.md and the review's fix order.
const root = path.join(import.meta.dirname, '..');
const read = (...p: string[]) => readFile(path.join(root, ...p), 'utf8');

const ONE_AT_A_TIME = 'One thing is revealed at a time: the thing first, then its label';
const SEPARATE_AREAS = 'Text and things have separate areas';
const TEMPLATE_WINS =
  /Where the template's own (timing|layout) says otherwise, the template wins\./;
const ORDER = /layout[^.]*\bthen text\b[^.]*\bthen contrast\b[^.]*\bthen finish\b/;

// The sections each step reads, from the guide(...) calls of engine/asset_reel.mjs and engine/writer.mjs.
const STEPS: Record<string, string[]> = {
  script: ['about', 'story', 'plan', 'sound'],
  plan: ['about', 'look', 'motion', 'plan', 'sound', 'assets', 'shots'],
  kit: ['look', 'motion'],
  draw: ['look', 'assets'],
  shot: ['look', 'motion', 'shots'],
  review: ['about', 'look', 'motion', 'story', 'plan', 'sound', 'assets', 'shots', 'director'],
};
const READS: Record<string, string[]> = {
  [ONE_AT_A_TIME]: ['plan', 'kit', 'shot', 'review'],
  [SEPARATE_AREAS]: ['plan', 'shot', 'review'],
};

const count = (text: string, needle: string) => text.split(needle).length - 1;

async function templates(): Promise<{ name: string; text: string; retired: boolean }[]> {
  const dir = path.join(root, 'templates');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.md') && !f.startsWith('_')).sort();
  return Promise.all(
    files.map(async (f) => {
      const text = await read('templates', f);
      return { name: f.slice(0, -3), text, retired: /^retired:\s*yes/m.test(text) };
    }),
  );
}

// What a step is given from the template directions: per section the base text, then the template's (engine guide()).
function guide(base: Map<string, string>, own: Map<string, string>, step: string): string {
  return (STEPS[step] ?? [])
    .map((k) => [base.get(k), own.get(k)].filter(Boolean).join('\n\n'))
    .join('\n\n');
}

await test('each shared rule is in _base.md once, in the section its steps read', async () => {
  const baseText = await read('templates', '_base.md');
  const base = sectionsOf(baseText);
  for (const rule of [ONE_AT_A_TIME, SEPARATE_AREAS]) {
    assert.equal(count(baseText, rule), 1, rule);
    const at = [...base].filter(([, t]) => t.includes(rule)).map(([k]) => k);
    assert.equal(at.length, 1, rule);
    for (const [step, sections] of Object.entries(STEPS)) {
      const reads = sections.some((s) => at.includes(s));
      assert.equal(reads, (READS[rule] ?? []).includes(step), `${rule} -> ${step}`);
    }
  }
  assert.equal(baseText.match(new RegExp(TEMPLATE_WINS.source, 'g'))?.length, 2);
});

await test('every template in use gets each rule once in every step that reads it, and none repeats it', async () => {
  const base = sectionsOf(await read('templates', '_base.md'));
  const all = await templates();
  assert.equal(all.length, 17);
  const live = all.filter((t) => !t.retired);
  assert.equal(live.length, 15);
  for (const t of live) {
    const own = sectionsOf(t.text);
    for (const [rule, steps] of Object.entries(READS)) {
      assert.equal(count(t.text, rule), 0, `${t.name} repeats "${rule}"`);
      for (const step of steps)
        assert.equal(count(guide(base, own, step), rule), 1, `${t.name} ${step}: ${rule}`);
    }
    assert.doesNotMatch(guide(base, own, 'kit'), new RegExp(SEPARATE_AREAS), `${t.name} kit`);
  }
});

await test('breakdown-explainer keeps its own stricter wording and says it wins', async () => {
  const t = (await templates()).find((x) => x.name === 'breakdown-explainer')?.text ?? '';
  const own = sectionsOf(t);
  for (const k of ['look', 'assets', 'shots'])
    assert.match(own.get(k) ?? '', /Where this differs from the rules above, this wins/, k);
  assert.match(
    own.get('motion') ?? '',
    /One after another: the thing arrives \(0\.5 s\), its tag 0\.3 s later/,
  );
  assert.match(own.get('shots') ?? '', /Nothing of yours leaves its box/);
  assert.match(own.get('shots') ?? '', /One h\.tag\(words, x, y, point, k\) at a time/);
});

await test('the story templates keep their own timing and layout', async () => {
  for (const name of [
    'comic-story',
    'countryball-map-story',
    'low-poly',
    'toon3d-story-2d',
    'toon3d-story',
  ]) {
    const t = (await templates()).find((x) => x.name === name);
    assert.ok(t && !t.retired, name);
    assert.doesNotMatch(
      t.text,
      /One thing is revealed at a time|Text and things have separate areas/,
      name,
    );
    const own = sectionsOf(t.text);
    for (const k of ['motion', 'shots']) assert.ok((own.get(k) ?? '').length > 200, `${name} ${k}`);
  }
});

await test('the floating-particles line of the look no longer contradicts the review', async () => {
  const look = sectionsOf(await read('templates', '_base.md')).get('look') ?? '';
  assert.doesNotMatch(look, /drifting particles/);
  assert.match(look, /never floating filler/);
  assert.match(
    await read('src', 'prompts', 'review.txt'),
    /Filler is a defect, even when it moves: equaliser bars, bokeh dots, floating particles/,
  );
});

await test('the review and the director fix layout, text, contrast, finish, in that order', async () => {
  const review = await read('src', 'prompts', 'review.txt');
  const director = await read('engine', 'prompts', 'director.txt');
  for (const [name, text] of [
    ['review', review],
    ['director', director],
  ] as const) {
    assert.equal(text.match(new RegExp(ORDER.source, 'g'))?.length, 1, name);
    assert.doesNotMatch(text, /the most important first/, name);
  }
  assert.match(review, /Must_fix before polish, then in that order\./);
  assert.match(review, /at most 6 fixes in all \(at most 5 shots and 4 assets\)/);
  assert.match(director, /Flag at most 5 shots and 4 assets per round\./);
});

await test('the scores, the approval rule and the output form of the review are unchanged', async () => {
  const review = await read('src', 'prompts', 'review.txt');
  assert.ok(
    review.includes(
      'Scores, 1 to 5 each: hook (the first 3 seconds), clarity (the picture says what the words say), visual (the look), pacing (the rhythm), audio (from the gate numbers only; nobody here can hear), fit (what the brief asked for). 5 = would make a stranger stop and share; 3 = fine but forgettable; 1 = broken.',
    ),
  );
  assert.ok(
    review.includes(
      'A cut with no must_fix note, no fact error and no [block] gate FAIL is published',
    ),
  );
  assert.ok(
    review.includes(
      'Write "approve": false only when a must_fix note, a fact error or a [block] gate FAIL says why',
    ),
  );
  assert.ok(
    review.includes(
      'Set "approve" to true when there is no must_fix note, no [block] gate fails and there is no fact error; polish notes may remain',
    ),
  );
  const form = review.slice(
    review.indexOf('Return one JSON object and nothing else:'),
    review.indexOf('"fact_errors" is an empty list'),
  );
  assert.ok(
    form.includes(
      '"scores": { "hook": 1-5, "clarity": 1-5, "visual": 1-5, "pacing": 1-5, "audio": 1-5, "fit": 1-5 },',
    ),
  );
  assert.ok(
    form.includes(
      '"severity": { "shot <n>": "must_fix" or "polish", "lines <n>": "must_fix" or "polish", "asset <id>": "must_fix" or "polish" },',
    ),
  );
  assert.ok(
    form.includes(
      '"template_patch": [ {"section": "<section>", "op": "append" or "replace", "old": "<only for replace>", "text": "<new text>", "reason": "<the flaw it fixes>"} ]',
    ),
  );
  const keys = [...form.matchAll(/^ {2}"(\w+)":/gm)].map((m) => m[1]);
  assert.deepEqual(keys, [
    'approve',
    'summary',
    'scores',
    'fact_errors',
    'notes',
    'severity',
    'wrong_template',
    'template_patch',
  ]);

  const director = await read('engine', 'prompts', 'director.txt');
  const dform = director.slice(
    director.indexOf('Return one JSON object'),
    director.indexOf('Only include lines'),
  );
  assert.deepEqual(
    [...dform.matchAll(/^ {2}"(\w+)":/gm)].map((m) => m[1]),
    ['approve', 'summary', 'lines', 'assets', 'shots'],
  );
});
