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
  Gate,
  isApproved,
  mustFixNotes,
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

await test('approve false is never approved, even when every note is polish (B1)', async () => {
  const { review, gates } = await recorded('haemoglobin-cut3');
  const no = cleanYes(review, { approve: false });
  assert.deepEqual(mustFixNotes(no), []);
  assert.equal(isApproved(cutOf(no, passing(gates))), false);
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

await test('a polish note with a defect word counts as must_fix; look-alike words do not (B3)', async () => {
  const { review, gates } = await recorded('haemoglobin-cut3');
  const note = (text: string): Review =>
    cleanYes(review, { notes: { shots: { '1': text } }, severity: { 'shot 1': 'polish' } });
  for (const text of [
    'the title is clipped at the left edge',
    'the label clipped by the frame',
    'text is cut off',
    'one label Overlaps another',
    'overlapping tags',
    'text is unreadable',
    'the shot is frozen',
    'a blank frame at the end',
    'wrong number on the gauge',
    'a wrong label under the sun',
    'a wrong place for Spain',
  ]) {
    assert.deepEqual(mustFixNotes(note(text)), ['shot 1'], text);
  }
  for (const text of [
    'show the eclipse larger',
    'a blanket of stars behind',
    'the clipboard prop is too big',
    'add follow-through to the swing',
    'the flat, balanced composition could be richer; tighten the length of the hold',
  ]) {
    assert.deepEqual(mustFixNotes(note(text)), [], text);
    assert.equal(isApproved(cutOf(note(text), passing(gates))), true, text);
  }
});

await test('a review that carries a template patch is not approved (f)', async () => {
  const { review, gates } = await recorded('haemoglobin-cut3');
  const patch = [{ section: 'look', op: 'append' as const, text: 'x', reason: 'y' }];
  const r = cleanYes(review, { template_patch: patch });
  assert.deepEqual(mustFixNotes(r), ['template patch']);
  assert.equal(isApproved(cutOf(r, passing(gates))), false);
});

await test('a review whose patch entries could not be used is not approved either (#129)', async () => {
  const { review, gates } = await recorded('haemoglobin-cut3');
  const unusable = [{ entry: { section: 'look' }, problem: 'template_patch[0]: has no text' }];
  const r = cleanYes(review, { unusable_patches: unusable });
  assert.deepEqual(mustFixNotes(r), ['template patch']);
  assert.equal(isApproved(cutOf(r, passing(gates))), false);
  assert.equal(
    isApproved(cutOf(cleanYes(review), passing(gates))),
    true,
    'the control: without them it is',
  );
  assert.equal(
    Review.parse(JSON.parse(JSON.stringify(r))).unusable_patches?.length,
    1,
    'read back from review-N.json',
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

await test('wrong_template blocks; a "no" with no note at all is not approved, a "yes" with none is', async () => {
  const { review, gates } = await recorded('haemoglobin-cut3');
  const polish = cleanYes(review);
  assert.equal(
    isApproved(cutOf({ ...polish, wrong_template: 'draws only maps' }, passing(gates))),
    false,
  );
  const bare = { ...review, notes: {}, severity: undefined, template_patch: undefined };
  assert.equal(isApproved(cutOf({ ...bare, approve: false }, passing(gates))), false);
  assert.equal(isApproved(cutOf({ ...bare, approve: true }, passing(gates))), true);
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
