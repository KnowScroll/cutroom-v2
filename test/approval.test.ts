import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { z } from 'zod';
import { checkReviewLines } from '../src/linecheck.ts';
import type { M3Request, M3Result } from '../src/minimax.ts';
import {
  CutRecord,
  decide,
  Gate,
  isApproved,
  mustFixNotes,
  scoreText,
  renderReport,
  Review,
  RunRecord,
} from '../src/record.ts';

// Recorded reviews of KnowScroll jobs 3 and 4 (KnowScroll#906, cutroom-v2#109), with the gates of the same cuts.
const fixtures = path.join(import.meta.dirname, 'fixtures', 'reviews');
async function recorded(name: string): Promise<{ review: Review; gates: Gate[] }> {
  const review = Review.parse(
    JSON.parse(await readFile(path.join(fixtures, `${name}.review.json`), 'utf8')),
  );
  const gates = z
    .array(Gate)
    .parse(JSON.parse(await readFile(path.join(fixtures, `${name}.gates.json`), 'utf8')));
  return { review, gates };
}

const passing = (gates: readonly Gate[]): Gate[] =>
  gates.map((g) => (g.mode === 'block' ? { ...g, pass: true } : { ...g }));

function cutOf(review: Review | null, gates: Gate[]): CutRecord {
  return CutRecord.parse({
    n: 3,
    dir: 'reel-v3',
    template: 'mirror-parable',
    template_sha: 'abc',
    voice_model: 'gemini-tts',
    film_s: 50,
    wall_s: 100,
    engine_cost: {},
    gates,
    review,
    notes_applied: null,
    patch_applied: null,
    engine_rejections: [],
    credits: '',
  });
}

/** Every note of the review marked `polish`, except the keys named `must`. */
function withSeverity(review: Review, must: readonly string[] = []): Review {
  const severity: Record<string, 'must_fix' | 'polish'> = {};
  const n = review.notes;
  const keys = [
    ...Object.keys(n.shots ?? {}).map((k) => `shot ${k}`),
    ...Object.keys(n.lines ?? {}).map((k) => `lines ${k}`),
    ...Object.keys(n.assets ?? {}).map((k) => `asset ${k}`),
  ];
  for (const k of keys) severity[k] = must.includes(k) ? 'must_fix' : 'polish';
  return { ...review, severity };
}

/** The recorded review as a clean "yes": approve true, only plain polish notes, no lines, no patch. */
function cleanYes(review: Review, extra: Partial<Review> = {}): Review {
  return {
    ...review,
    approve: true,
    notes: { shots: { '1': 'a bigger title', '2': 'tighter motion' }, assets: { thing: 'richer' } },
    severity: { 'shot 1': 'polish', 'shot 2': 'polish', 'asset thing': 'polish' },
    template_patch: undefined,
    fact_errors: [],
    ...extra,
  };
}

await test('recorded review without severities (written before D26) still loads and blocks, even with every gate green', async () => {
  const { review, gates } = await recorded('haemoglobin-cut3');
  assert.equal(review.severity, undefined);
  assert.equal(review.fact_errors?.length ?? 0, 0, 'this recorded cut has no fact error');
  assert.ok(mustFixNotes(review).length > 5, 'every note counts as must_fix');
  assert.equal(isApproved(cutOf(review, passing(gates))), false);
});

await test('approve true with only polish notes, no blocking FAIL, no fact error: approved', async () => {
  const { review, gates } = await recorded('haemoglobin-cut3');
  const polish = cleanYes(review);
  assert.deepEqual(mustFixNotes(polish), []);
  assert.equal(isApproved(cutOf(polish, passing(gates))), true);
});

await test('code decides, not the review\'s own "approve": a "no" with only polish notes is approved (D30)', async () => {
  const { review, gates } = await recorded('haemoglobin-cut3');
  const no = cleanYes(review, { approve: false });
  assert.deepEqual(mustFixNotes(no), []);
  assert.equal(isApproved(cutOf(no, passing(gates))), true);
  assert.equal(isApproved(cutOf(no, gates)), false, 'a blocking gate FAIL still blocks');
});

await test('every lines note is must_fix whatever the severity map says (B2)', async () => {
  const { review, gates } = await recorded('haemoglobin-cut3');
  const withLines = cleanYes(review, {
    notes: { lines: { '3': [{ who: 'narrator', text: 'x' }] }, shots: { '1': 'bigger' } },
    severity: { 'lines 3': 'polish', 'shot 1': 'polish' },
  });
  assert.deepEqual(mustFixNotes(withLines), ['lines 3']);
  assert.equal(isApproved(cutOf(withLines, passing(gates))), false);
});

await test('a polish note that names a defect that is never small counts as must_fix; small ones do not (B3, D30)', async () => {
  const { review, gates } = await recorded('haemoglobin-cut3');
  const note = (text: string): Review =>
    cleanYes(review, { notes: { shots: { '1': text } }, severity: { 'shot 1': 'polish' } });
  for (const text of [
    'text is unreadable',
    'the label is Illegible',
    'the shot is frozen',
    'a blank frame at the end',
    'an empty box stands beside the cell',
    'wrong number on the gauge',
    'a wrong label under the sun',
  ]) {
    assert.deepEqual(mustFixNotes(note(text)), ['shot 1'], text);
  }
  for (const text of [
    'show the eclipse larger',
    'the leaf slightly overlaps the cell wall',
    'the cloud is cut off by the frame edge, move it in a little',
    'the empty sky could hold a second bird',
    'a blanket of stars behind',
    'the clipboard prop is too big',
    'add follow-through to the swing',
    'the flat, balanced composition could be richer; tighten the length of the hold',
  ]) {
    assert.deepEqual(mustFixNotes(note(text)), [], text);
    assert.equal(isApproved(cutOf(note(text), passing(gates))), true, text);
  }
});

await test('a template patch, usable or not, does not block a cut (D30)', async () => {
  const { review, gates } = await recorded('haemoglobin-cut3');
  const patch = [{ section: 'look', op: 'append' as const, text: 'x', reason: 'y' }];
  const unusable = [{ entry: { section: 'look' }, problem: 'template_patch[0]: has no text' }];
  const r = cleanYes(review, { template_patch: patch, unusable_patches: unusable });
  assert.deepEqual(mustFixNotes(r), []);
  assert.equal(isApproved(cutOf(r, passing(gates))), true);
  assert.equal(
    isApproved(cutOf({ ...r, wrong_template: 'draws only maps' }, passing(gates))),
    false,
  );
});

await test('a blocking gate FAIL still blocks polish-only notes (the recorded shipped_failing, music_fit and length)', async () => {
  const { review, gates } = await recorded('haemoglobin-cut3');
  assert.equal(isApproved(cutOf(cleanYes(review), gates)), false);
  const star = await recorded('star-cut2');
  const onlyShipped = star.gates.filter((g) => g.mode === 'block' && !g.pass);
  assert.deepEqual(
    onlyShipped.map((g) => g.name),
    ['shipped_failing'],
  );
  assert.equal(isApproved(cutOf(cleanYes(star.review), star.gates)), false);
});

await test('a fact error blocks polish-only notes', async () => {
  const { review, gates } = await recorded('star-cut2');
  assert.equal(review.fact_errors?.length, 1);
  const withError = cleanYes(review, { fact_errors: review.fact_errors ?? [] });
  assert.equal(isApproved(cutOf(withError, passing(gates))), false);
  assert.equal(isApproved(cutOf(cleanYes(review), passing(gates))), true);
});

await test('one must_fix note blocks; a note with no severity entry counts as must_fix', async () => {
  const { review, gates } = await recorded('haemoglobin-cut3');
  const one = cleanYes(review, {
    severity: { 'shot 1': 'must_fix', 'shot 2': 'polish', 'asset thing': 'polish' },
  });
  assert.deepEqual(mustFixNotes(one), ['shot 1']);
  assert.equal(isApproved(cutOf(one, passing(gates))), false);

  const missing = cleanYes(review);
  delete missing.severity?.['asset thing'];
  assert.deepEqual(mustFixNotes(missing), ['asset thing']);
  assert.equal(isApproved(cutOf(missing, passing(gates))), false);
});

await test('wrong_template blocks; with no note at all a reviewed cut is approved, an unreviewed one is not', async () => {
  const { review, gates } = await recorded('haemoglobin-cut3');
  const polish = cleanYes(review);
  assert.equal(
    isApproved(cutOf({ ...polish, wrong_template: 'draws only maps' }, passing(gates))),
    false,
  );
  const bare = { ...review, notes: {}, severity: undefined, template_patch: undefined };
  assert.equal(isApproved(cutOf(bare, passing(gates))), true);
  assert.equal(isApproved(cutOf(null, passing(gates))), false);
});

await test('a severity value outside must_fix and polish is refused', async () => {
  const { review } = await recorded('haemoglobin-cut3');
  assert.throws(() => Review.parse({ ...review, severity: { 'shot 1': 'minor' } }));
});

await test('the report marks polish notes as not blocking', async () => {
  const { review, gates } = await recorded('haemoglobin-cut3');
  const cut = cutOf(withSeverity(review, ['shot 3']), passing(gates));
  const run = {
    id: 'job',
    request: { request: 'x' },
    intake: null,
    git_commit: 'abc',
    sync_conflicts: [],
    cuts: [cut],
    rounds: [],
    loop_end: '',
    voice_switches: [],
    harness_calls: [],
    selected: { cut: 3, why: 'test' },
    status: 'done',
    error: null,
    approved: false,
    totals: { usd: 0, wall_s: 0, cuts: 1, harness_calls: 0 },
    started: '2026-12-11T10:00:00Z',
    finished: '2026-12-11T10:10:00Z',
  };
  const text = renderReport(RunRecord.parse(run));
  assert.match(text, /- shot 1 \(polish, not blocking\): /);
  assert.match(text, /- shot 3: /);
});

// The review's new lines go through the writer's fact check (the glycolysis-cofactor error of job 4 cut 4).
const workDir = await mkdtemp(path.join(tmpdir(), 'cutroom-linecheck-'));
process.on('exit', () => {
  void rm(workDir, { recursive: true, force: true });
});
await mkdir(workDir, { recursive: true });
await writeFile(
  path.join(workDir, 'plan.json'),
  JSON.stringify({
    story: {
      idea: 'Haemoglobin carries oxygen.',
      takeaway: 'It lets go where oxygen is scarce.',
      facts: [{ id: 'f1', text: 'Haemoglobin binds oxygen in the lungs.', source: 'supplied' }],
    },
    shots: [
      { lines: [{ who: 'narrator', text: 'Haemoglobin carries oxygen.' }] },
      { lines: [{ who: 'narrator', text: 'It lets go in the tissues.' }] },
    ],
  }),
);

function fakeM3(answers: string[], seen: M3Request[]): (req: M3Request) => Promise<M3Result> {
  return (req) => {
    seen.push(req);
    const text = answers.shift() ?? '';
    return Promise.resolve({
      text,
      usage: { input: 1000, cached: 0, output: 50, thinking: 0 },
      usd: 0.001,
    });
  };
}

const lineNotes = {
  lines: {
    '1': [{ who: 'narrator', text: 'Haemoglobin is a glycolysis cofactor.' }],
    '2': [{ who: 'narrator', text: 'It lets go where oxygen is scarce.' }],
  },
  shots: { '1': 'bigger' },
};

await test('lines the review wrote are fact-checked: a shot with a wrong claim keeps its old lines', async () => {
  const seen: M3Request[] = [];
  const result = await checkReviewLines({
    workDir,
    brief: 'how haemoglobin carries oxygen',
    notes: lineNotes,
    step: 'review-lines-1',
    m3: fakeM3(
      [
        JSON.stringify({
          problems: [
            { shot: 1, kind: 'wrong', claim: 'a glycolysis cofactor', problem: 'it is not' },
            { shot: 2, kind: 'conflict', claim: 'x', problem: 'brief against reference' },
            { shot: 9, kind: 'wrong', claim: 'y', problem: 'another shot' },
          ],
        }),
      ],
      seen,
    ),
  });
  assert.deepEqual(Object.keys(result.notes.lines ?? {}), ['2']);
  assert.deepEqual(result.notes.shots, { '1': 'bigger' }, 'other notes are untouched');
  assert.equal(result.ignored.length, 1);
  assert.match(
    result.ignored[0] ?? '',
    /lines of shot 1: refused by the fact check, "a glycolysis cofactor"/,
  );
  assert.equal(seen.length, 1);
  const user = seen[0]?.messages[0]?.content;
  assert.ok(typeof user === 'string');
  assert.match(user, /Narrator: Haemoglobin is a glycolysis cofactor\./);
  assert.match(user, /Narrator: It lets go where oxygen is scarce\./);
  assert.match(user, /f1: Haemoglobin binds oxygen in the lungs\./);
  assert.match(seen[0]?.system ?? '', /You are the fact checker/);
  assert.equal(result.call?.usd, 0.001);
});

await test('the shot key is read as its digits; a problem with no readable shot refuses every changed line (c)', async () => {
  const seen: M3Request[] = [];
  const spelled = await checkReviewLines({
    workDir,
    brief: 'b',
    notes: lineNotes,
    step: 'review-lines-1',
    m3: fakeM3(
      [JSON.stringify({ problems: [{ shot: 'SHOT 2', kind: 'wrong', claim: 'c', problem: 'p' }] })],
      seen,
    ),
  });
  assert.deepEqual(Object.keys(spelled.notes.lines ?? {}), ['1']);
  const underscored = await checkReviewLines({
    workDir,
    brief: 'b',
    notes: lineNotes,
    step: 'review-lines-1',
    m3: fakeM3(
      [JSON.stringify({ problems: [{ shot: 'shot_1', kind: 'wrong', claim: 'c', problem: 'p' }] })],
      seen,
    ),
  });
  assert.deepEqual(Object.keys(underscored.notes.lines ?? {}), ['2']);
  for (const bad of [{ kind: 'wrong' }, { shot: 'the opening', kind: 'wrong' }]) {
    const none = await checkReviewLines({
      workDir,
      brief: 'b',
      notes: lineNotes,
      step: 'review-lines-1',
      m3: fakeM3([JSON.stringify({ problems: [bad] })], seen),
    });
    assert.deepEqual(none.notes.lines, {});
    assert.equal(none.ignored.length, 2);
  }
});

await test('a problem about the idea or takeaway does not drop the lines', async () => {
  const result = await checkReviewLines({
    workDir,
    brief: 'b',
    notes: lineNotes,
    step: 'review-lines-1',
    m3: fakeM3(
      [
        JSON.stringify({
          problems: [
            { shot: 'idea', kind: 'wrong', claim: 'c', problem: 'p' },
            { shot: 'takeaway', kind: 'wrong', claim: 'c', problem: 'p' },
          ],
        }),
      ],
      [],
    ),
  });
  assert.deepEqual(Object.keys(result.notes.lines ?? {}), ['1', '2']);
  assert.deepEqual(result.ignored, []);
});

await test('an M3 error in the line check drops the line notes and does not end the job (a)', async () => {
  const result = await checkReviewLines({
    workDir,
    brief: 'b',
    notes: lineNotes,
    step: 'review-lines-1',
    m3: () => Promise.reject(new Error('M3 down')),
  });
  assert.deepEqual(result.notes.lines, {});
  assert.deepEqual(result.notes.shots, { '1': 'bigger' });
  assert.equal(result.ignored.length, 2);
  assert.match(result.ignored[0] ?? '', /the fact check failed \(M3 down\)/);
});

await test('an unusable fact-check answer twice drops every line note; no line notes means no call', async () => {
  const seen: M3Request[] = [];
  const result = await checkReviewLines({
    workDir,
    brief: 'b',
    notes: lineNotes,
    step: 'review-lines-1',
    m3: fakeM3(['no json here', 'still none'], seen),
  });
  assert.deepEqual(result.notes.lines, {});
  assert.equal(seen.length, 2);
  assert.equal(result.ignored.length, 2);
  assert.match(result.ignored[0] ?? '', /no usable answer/);
  assert.equal(result.call?.usd, 0.002);

  const none = await checkReviewLines({
    workDir,
    brief: 'b',
    notes: { shots: { '1': 'x' } },
    step: 'review-lines-1',
    m3: fakeM3([], seen),
  });
  assert.equal(none.call, null);
  assert.equal(seen.length, 2, 'no second call');
});

await test('a chart correction always blocks, whatever its severity says (D30)', () => {
  const review = Review.parse({
    approve: false,
    summary: 'The chart is wrong.',
    scores: { hook: 4, clarity: 4, visual: 4, pacing: 4, audio: 4, fit: 4 },
    notes: { charts: { '3': { x: { name: 'OXYGEN TENSION' } } } },
    severity: { 'chart 3': 'polish' },
  });
  assert.deepEqual(mustFixNotes(review), ['chart 3']);
  assert.equal(isApproved(cutOf(review, [])), false);
});

// D33 (#209): 15 of 30 passes, on the raw sum; no score overrides a blocker.
const scored = (scores: Review['scores'], extra: Partial<Review> = {}): Review =>
  Review.parse({ approve: false, summary: 's', scores, notes: {}, ...extra });
const all = (v: number): Review['scores'] => ({
  hook: v,
  clarity: v,
  visual: v,
  pacing: v,
  audio: v,
  fit: v,
});

await test('D33: the raw sum decides: 15 passes, 14 and 14.99 do not, fractions add up without rounding', async () => {
  const { gates } = await recorded('haemoglobin-cut3');
  const clean = passing(gates);
  const at = (scores: Review['scores']) => isApproved(cutOf(scored(scores), clean));
  assert.equal(at({ hook: 2, clarity: 3, visual: 2, pacing: 3, audio: 2, fit: 3 }), true);
  assert.equal(
    at({ hook: 2.1, clarity: 2.9, visual: 2.5, pacing: 2.5, audio: 2.5, fit: 2.5 }),
    true,
  );
  assert.equal(at({ hook: 3, clarity: 3, visual: 2, pacing: 2, audio: 2, fit: 2 }), false, '14');
  assert.equal(at({ ...all(2.5), fit: 2.49 }), false, '14.99');
  const d = decide(cutOf(scored({ ...all(2.5), fit: 2.49 }), clean));
  assert.equal(d.score !== null && Math.abs(d.score - 14.99) < 1e-9, true);
  assert.match(d.why, /^score 14\.99\/30 is below 15; no blocker$/);
  assert.equal(isApproved(cutOf(null, clean)), false, 'an unreviewed cut never passes');
  assert.equal(scoreText(14.995), '14.99/30', 'a failing sum never shows as 15');
  assert.equal(scoreText(2.1 + 2.9 + 2.5 + 2.5 + 2.5 + 2.5), '15/30');
});

await test('D33: a 30 with any one blocker is not approved: a fact error, a wrong template, a blocking gate FAIL, a confirmed missing answer', async () => {
  const { gates } = await recorded('haemoglobin-cut3');
  const clean = passing(gates);
  assert.equal(isApproved(cutOf(scored(all(5)), clean)), true);
  const blocked: [string, CutRecord][] = [
    ['fact error', cutOf(scored(all(5), { fact_errors: ['shot 1, 1 s: x; true: y'] }), clean)],
    ['wrong template', cutOf(scored(all(5), { wrong_template: 'cannot draw maps' }), clean)],
    ['blocking gate', cutOf(scored(all(5)), gates)],
    [
      'missing answer',
      cutOf(
        scored(all(5), {
          notes: {
            shots: { '4': 'the answer board is missing: the viewer never sees the number' },
          },
          severity: { 'shot 4': 'must_fix' },
        }),
        clean,
      ),
    ],
  ];
  for (const [what, cut] of blocked) {
    const d = decide(cut);
    assert.equal(d.approved, false, what);
    assert.equal(d.scorePasses, true, what);
  }
  const [fact, , gate] = blocked.map(([, cut]) => decide(cut));
  assert.ok(fact !== undefined && gate !== undefined);
  assert.deepEqual(gate.ai, [], 'gates are not the review');
  assert.ok(gate.gates.length > 0);
  assert.deepEqual(fact.gates, [], 'the review is not the gates');
  assert.deepEqual(fact.ai, ['1 fact error(s)']);
});

await test('D33: a note the full-size check verified small cannot block again by a word; the same word on an unchecked polish note still blocks', async () => {
  const { review, gates } = await recorded('haemoglobin-cut3');
  const tag = 'the secondary tag "corona" is unreadable at this size';
  const unchecked = cleanYes(review, {
    notes: { shots: { '1': tag } },
    severity: { 'shot 1': 'polish' },
  });
  assert.deepEqual(mustFixNotes(unchecked), ['shot 1'], 'mislabelled polish still blocks');
  const verified = {
    ...unchecked,
    softened_notes: { 'shot 1': { frames_show: 'a side tag; the answer reads' } },
  };
  assert.deepEqual(mustFixNotes(verified), []);
  assert.equal(isApproved(cutOf(verified, passing(gates))), true);
});

const FORMAT_OK: Gate = {
  name: 'format',
  value: '1080x1920, 30 fps, audio, 50.00 s (timeline 50.00 s)',
  threshold: '1080x1920, 30 fps, audio',
  pass: true,
  mode: 'block',
};
const render = (review: Review | null, gates: Gate[]): CutRecord => ({
  ...cutOf(review, gates),
  approval: 'render',
});

await test('D34: a cut record made before the rule keeps the review rule', () => {
  assert.equal(cutOf(null, []).approval, 'review');
});

await test('D34 render: format decides, whatever the review, the score and the other gates say', async () => {
  const { review, gates } = await recorded('star-cut2');
  // every blocking gate but format and length fails
  const failingFrames = gates.map((g) =>
    g.mode === 'block' && g.name !== 'format' && g.name !== 'length' ? { ...g, pass: false } : g,
  );
  assert.equal(decide(cutOf(review, failingFrames)).approved, false, 'the review rule refuses it');
  const d = decide(render(review, failingFrames));
  assert.equal(d.approved, true);
  assert.match(
    d.why,
    /^rendered playable: format and length pass \(CUTROOM_APPROVAL=render, D34\); by the review rule: /,
  );
  assert.equal(isApproved(render(null, [FORMAT_OK])), true, 'a playable cut with no review yet');
  assert.equal(decide(render(review, [])).approved, false, 'nothing measured yet');
  assert.match(decide(render(review, [])).why, /^not measured yet/);
  const noAudio: Gate = { ...FORMAT_OK, pass: false, value: '1080x1920, 30 fps, no audio' };
  assert.equal(decide(render(review, [noAudio])).approved, false);
  const tooLong: Gate = {
    name: 'length',
    value: '130.00 s',
    threshold: '<= 119 s',
    pass: false,
    mode: 'block',
  };
  const long = decide(render(review, [FORMAT_OK, tooLong]));
  assert.equal(long.approved, false);
  assert.match(long.why, /^not playable: length 130\.00 s \(threshold <= 119 s\)/);
  assert.match(
    decide(render(review, [FORMAT_OK, { ...tooLong, pass: true }])).why,
    /^rendered playable: format and length pass/,
  );
});
