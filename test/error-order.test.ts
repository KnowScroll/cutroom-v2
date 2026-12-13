// cutroom-v2 #143: the errors a drawing is rejected with reach the model in the order they should be fixed, and none is dropped.
// The strings are the stage's real messages (engine/stage_asset.html, engine/plan_checks.mjs) as the recorded logs show them.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { orderErrors, simplerRequest } from '../engine/plan_checks.mjs';
import { parseLog } from '../src/engine.ts';

const runtime = `runtime error at lt=0.25s: thing "heat" is unknown; things: pump (your code line 12)`;
const hero = `the hero "pump" is only 31% of the frame width at its payoff; scale it to 45 to 70% of the width`;
const carry = `the label "COLD" is carried across the cut at x 540, y 700 (it must be the first thing...), but the first frame does not show it in full`;
const overlap = `text "WALK" overlaps text "LONG" at lt=1.20s: give each line its own space (measure them and place them apart)`;
const spill = `text "HOT" (x 100 to 300, y 900 to 960) spills out of a panel at x 120 to 280, y 890 to 950: measure the text`;
const unsaid = `label "pressure" uses words this shot's narration never says (lamp). On-screen text only names a part`;
const small = `text "tiny" is only 24 px; use at least 36 px`;
const cue = `the change timed to h.cue("hot") (said at lt=1.0s) is still under way at lt=3.2s, 0.8 s before this 4.0 s shot ends, so it is cut off`;
const late = `the label "5" appears at lt=3.0s, 1.1 s after the voice starts saying "five" (lt=1.9s): a label lands with its words`;
const still = `not animated: frames at 20% and 55% of the shot are identical; keep things moving`;
const slow = `too slow: 240 ms per frame`;
const unknown = `something the validator will say one day that no pattern knows`;

await test('errors are ordered runtime, layout, unknown, text, timing and motion, finish; none is dropped', () => {
  const given = [
    slow,
    still,
    small,
    late,
    unsaid,
    cue,
    spill,
    overlap,
    unknown,
    carry,
    hero,
    runtime,
  ];
  const out = orderErrors(given);
  assert.deepEqual(out, [
    runtime,
    carry,
    hero,
    unknown,
    small,
    unsaid,
    spill,
    overlap,
    still,
    late,
    cue,
    slow,
  ]);
  assert.deepEqual([...out].sort(), [...given].sort(), 'nothing is dropped or added');
  const at = (e: string): number => out.indexOf(e);
  assert.ok(at(runtime) < at(carry) && at(runtime) < at(hero));
  assert.ok(Math.max(at(carry), at(hero)) < at(unknown), 'an unknown error comes after layout');
  assert.ok(
    at(unknown) < Math.min(at(small), at(unsaid), at(spill), at(overlap)),
    'and before text',
  );
  assert.ok(
    Math.max(at(small), at(unsaid), at(spill), at(overlap)) <
      Math.min(at(still), at(late), at(cue)),
  );
  assert.ok(Math.max(at(still), at(late), at(cue)) < at(slow));
  // equal ranks keep the validator's order
  assert.deepEqual(orderErrors([overlap, spill]), [overlap, spill]);
  assert.deepEqual(orderErrors([spill, overlap]), [spill, overlap]);
  assert.deepEqual(orderErrors([]), []);
});

await test('the simpler request repeats the ordered errors and lists what must stay', async () => {
  const template = await readFile(
    path.join(import.meta.dirname, '..', 'engine', 'prompts', 'simpler.txt'),
    'utf8',
  );
  const text = simplerRequest(
    template,
    [spill, hero],
    ['the hero "pump" at its size', 'the change on the cue word "hot"'],
  );
  assert.ok(text.includes(`- ${hero}\n- ${spill}`));
  assert.ok(text.includes('- the hero "pump" at its size\n- the change on the cue word "hot"'));
  assert.ok(!text.includes('{ERRORS}') && !text.includes('{KEEP}'));
  assert.match(text, /MUST STAY/);
  assert.match(text, /MAY GO/);
});

await test('the log line the shipped_failing gate reads is recognised with the new and the old wording', () => {
  const log = [
    'shot2: shipping try 3 of 4, the runnable one with the fewest errors (1)',
    'shot2: no attempt passed every check; using the best one that runs (it failed: text "A" overlaps text "B")',
    'shot3: no attempt passed every check; using the last one that runs (it failed: old log)',
    'shot4: no attempt passed every check and none runs; the shot ships blank (it failed: x)',
  ].join('\n');
  const { failingSteps, rejections } = parseLog(log);
  assert.deepEqual(
    failingSteps.map((f) => f.step),
    ['shot2', 'shot3', 'shot4'],
  );
  assert.deepEqual(rejections, []);
});
