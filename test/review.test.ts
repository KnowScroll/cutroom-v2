import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { z } from 'zod';
import { runCut, type CutResult } from '../src/engine.ts';
import { createM3 } from '../src/minimax.ts';
import {
  CutRecord,
  isApproved,
  mustFixNotes,
  type Review,
  type Gate,
  type ShippedStep,
} from '../src/record.ts';
import { rereviewCut } from '../src/rereview.ts';
import { reviewCut, type ReviewResult } from '../src/review.ts';
import { startFakeMiniMax, type Step } from './fixtures/fake-minimax.ts';

const root = await mkdtemp(path.join(tmpdir(), 'cutroom-review-'));
process.on('exit', () => {
  rmSync(root, { recursive: true, force: true });
});

const templatesDir = path.join(root, 'templates');
await mkdir(templatesDir);
await writeFile(
  path.join(templatesDir, '_base.md'),
  '# base\n\nintro text\n\n## story\nBASE STORY\n\n## look\nBASE LOOK\n',
);
await writeFile(
  path.join(templatesDir, 'alpha.md'),
  '# alpha\n\n## about\nALPHA ABOUT\n\n## look\nALPHA LOOK\n\n## checks\nALPHA CHECKS\n\n## director\nALPHA DIRECTOR\n',
);
const guide = [
  'REEL TEMPLATE "alpha". Follow these directions exactly; they override any general habit.',
  '## ABOUT\nALPHA ABOUT',
  '## LOOK\nBASE LOOK\n\nALPHA LOOK',
  '## STORY\nBASE STORY',
  '## DIRECTOR\nALPHA DIRECTOR',
].join('\n\n');

/** A cut from the fake engine (shot2 shipped failing), with the plan, sheet and reference a real cut has. */
async function fakeCut(): Promise<CutResult> {
  const varDir = path.join(root, 'var');
  const runDir = path.join(varDir, 'runs', 'job1');
  await mkdir(runDir, { recursive: true });
  const briefFile = path.join(runDir, 'brief.txt');
  await writeFile(briefFile, 'how big is the Sun');
  const r = await runCut({
    config: { varDir, engineEntry: path.join(import.meta.dirname, 'fixtures', 'fake-engine.mjs') },
    runDir,
    briefFile,
    template: 'alpha',
    seconds: 45,
    cut: 1,
    voiceModel: 'heygen',
    env: { FAKE_ENGINE_FAILING_SHOT: '1' },
  });
  if (r.kind !== 'cut') throw new Error('the fake engine refused the voice');
  // The fake engine's plan.json has no shots or story; a real one has both (engine produce()).
  await writeFile(
    path.join(r.dir, 'plan.json'),
    JSON.stringify({
      brief: 'how big is the Sun',
      seconds: 45,
      story: {
        question: 'How big is the Sun?',
        answer: 'About 109 Earths wide',
        payoff: 'f2',
        facts: [
          { id: 'f1', text: 'The Sun is a star.', source: 'reference' },
          { id: 'f2', text: "The Sun's diameter is about 109 times Earth's.", source: 'reference' },
          {
            id: 'f3',
            text: 'About 1.3 million Earths fit inside the Sun.',
            source: 'derived',
            calc: '109 * 109 * 109',
          },
        ],
      },
      assets: [{ id: 'sun' }, { id: 'earth' }],
      shots: [
        { point: 'The Sun is big.', idea: 'STAGE: sun R 280 at x 540.' },
        { point: 'It is 109 Earths wide.', idea: 'A row of Earths crosses the Sun.' },
      ],
    }),
  );
  // a real timeline: the cue word of each shot, and the voice's word times (shot 2's cue is never said)
  const words = [
    { w: 'How', start: 0.1, end: 0.15 },
    { w: 'big', start: 0.18, end: 0.25 },
    { w: 'is', start: 0.27, end: 0.32 },
    { w: 'it?', start: 0.33, end: 0.4 },
  ];
  await writeFile(
    path.join(r.dir, 'timeline.json'),
    JSON.stringify({
      total: 1,
      shots: [
        {
          start: 0,
          dur: 0.5,
          cue: 'big',
          lines: [{ who: 'narrator', text: 'How big is it?', start: 0.1, end: 0.4, words }],
        },
        { start: 0.5, dur: 0.5, cue: 'sun', lines: [] },
      ],
    }),
  );
  // the writer's two fact checks (engine/writer.mjs story.review): the revision's check is the last one
  await writeFile(
    path.join(r.workDir, 'script.json'),
    JSON.stringify({
      title: 'Big',
      review: {
        factcheck: { problems: [{ shot: 1, claim: 'old claim', problem: 'p', fix: 'f' }] },
        factcheck2: {
          problems: [
            {
              shot: 2,
              claim: 'It is a hundred Earths wide.',
              problem: 'The reference says 109.',
              fix: 'It is one hundred and nine Earths wide.',
            },
          ],
        },
        revised: true,
      },
    }),
  );
  const sheet = spawnSync('ffmpeg', [
    ...['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=400x300:d=0.1'],
    ...['-frames:v', '1', path.join(r.dir, 'assets.jpg')],
  ]);
  assert.equal(sheet.status, 0, 'ffmpeg made the asset sheet');
  await writeFile(
    path.join(r.workDir, 'reference.txt'),
    '### Sun\nThe Sun is the star at the centre.\n',
  );
  return r;
}
const cut = await fakeCut();

const gates: Gate[] = [
  {
    name: 'format',
    value: '1080x1920 30 fps',
    threshold: '1080x1920 30 fps',
    pass: true,
    mode: 'block',
  },
  { name: 'shipped_failing', value: 1, threshold: 0, pass: false, mode: 'block' },
  { name: 'same_view', value: 20.5, threshold: 14, pass: false, mode: 'info' },
  { name: 'alive', value: { gap_s: 1.2, still: 0.1 }, threshold: null, pass: true, mode: 'info' },
];

const valid = {
  approve: false,
  summary: 'The Sun reads, the Earth row does not.',
  scores: { hook: 3, clarity: 2, visual: 3, pacing: 4, audio: 4, fit: 3 },
  notes: {
    lines: { '1': [{ who: 'narrator', text: 'How many Earths fit across the Sun?' }] },
    assets: { earth: 'Draw the continents; the disc reads as a ball.' },
    shots: { '2': '0.1-0.4 s: the Earth row runs off the right edge; shrink it to fit x 60-1020.' },
  },
  template_patch: [
    {
      section: 'shots',
      op: 'append',
      text: 'Keep every row inside x 60-1020.',
      reason: 'rows run off the edge on any topic',
    },
  ],
};
const approved = { ...valid, approve: true, summary: 'Ready.', notes: {} };

const fakeRecord = {
  n: 1,
  dir: 'reel-v1',
  template: 'alpha',
  template_sha: 'a',
  voice_model: 'heygen',
  film_s: 1,
  wall_s: 1,
  engine_cost: {},
  gates: [],
  review: null,
  notes_applied: null,
  patch_applied: null,
  engine_rejections: [],
  credits: '',
};

const usage = { input_tokens: 9000, output_tokens: 400 };
const answer = (o: unknown): Step => ({ kind: 'stream', chunks: [JSON.stringify(o)], usage });

const Block = z.object({
  type: z.string(),
  text: z.string().optional(),
  source: z.object({ data: z.string() }).optional(),
});
const Body = z.object({
  system: z.string(),
  messages: z.array(z.object({ role: z.string(), content: z.union([z.string(), z.array(Block)]) })),
});
type Block = z.infer<typeof Block>;

// what the job passes for cut 1: the steps its own log names
const ownFailing: ShippedStep[] = cut.failingSteps.map((f) => ({ ...f, cut: cut.cut }));

async function review(
  script: Step[],
  g: readonly Gate[] = gates,
  which: CutResult = cut,
  failing: readonly ShippedStep[] = ownFailing,
  noteCheck?: Step,
): Promise<{
  result: ReviewResult | Error;
  bodies: z.infer<typeof Body>[];
  noteChecks: z.infer<typeof Body>[];
  outDir: string;
}> {
  const outDir = await mkdtemp(path.join(root, 'out-'));
  const fake = await startFakeMiniMax(script, noteCheck);
  try {
    const m3 = createM3({ apiKey: 'k', endpoint: fake.url, retryWaitsMs: [5] });
    let result: ReviewResult | Error;
    try {
      result = await reviewCut({
        cut: which,
        failing,
        gates: g,
        templatesDir,
        template: 'alpha',
        outDir,
        m3,
      });
    } catch (e) {
      result = e instanceof Error ? e : new Error(String(e));
    }
    const read = (rs: readonly { body: unknown }[]) => rs.map((r) => Body.parse(r.body));
    return { result, bodies: read(fake.requests), noteChecks: read(fake.noteChecks), outDir };
  } finally {
    await fake.close();
  }
}

function ok(result: ReviewResult | Error): ReviewResult {
  if (result instanceof Error) throw result;
  return result;
}

function packet(body: z.infer<typeof Body>): Block[] {
  const first = body.messages[0]?.content;
  assert.ok(Array.isArray(first), 'the packet is a list of blocks');
  return first;
}

const lastUser = (body: z.infer<typeof Body>): string => {
  const last = body.messages.at(-1);
  assert.equal(last?.role, 'user');
  assert.ok(typeof last.content === 'string', 'a follow-up is plain text');
  return last.content;
};

await test('the packet: asset sheet, one strip per shot, every gate line, facts, rejections, template', async () => {
  const { result, bodies, outDir } = await review([answer(valid)]);
  const r = ok(result);
  assert.equal(bodies.length, 1);
  const [body] = bodies;
  assert.ok(body !== undefined);
  const blocks = packet(body);
  const text = blocks.map((b) => b.text ?? '').join('\n');

  assert.match(
    text,
    /Brief: how big is the Sun\nTarget length: 45 s\. This cut: 1\.0 s, 2 shots\./,
  );
  assert.match(
    text,
    /question the reel answers: "How big is the Sun\?"; its answer: "About 109 Earths wide"/,
  );
  assert.match(text, /Asset ids: sun, earth/);

  const images = blocks.filter((b) => b.type === 'image');
  assert.equal(images.length, 5, 'one asset sheet, and per shot a strip and a full-size frame');
  const sheet = (await readFile(path.join(cut.dir, 'assets.jpg'))).toString('base64');
  assert.equal(blocks[1]?.source?.data, sheet, 'the sheet comes right after the opening text');
  const size = (file: string): string =>
    String(
      spawnSync('ffprobe', [
        ...['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height'],
        ...['-of', 'csv=p=0', file],
      ]).stdout,
    ).trim();
  // shot 1 says its cue word, so its strip has two more frames: the cue and 0.8 s later; shot 2's cue is never said
  for (const [shot, strip] of [
    [1, '1350,480'],
    [2, '810,480'],
  ] as const) {
    const at = blocks.findIndex((b) => b.text?.startsWith(`Shot ${String(shot)} (`) === true);
    assert.ok(at > 0, `shot ${String(shot)} has its text`);
    const file = path.join(outDir, 'review-1', `shot${String(shot)}.jpg`);
    assert.equal(blocks[at + 1]?.source?.data, (await readFile(file)).toString('base64'));
    assert.equal(size(file), strip, 'its 270x480 frames side by side');
    const full = path.join(outDir, 'review-1', `shot${String(shot)}-full.jpg`);
    assert.match(blocks[at + 2]?.text ?? '', /full size, to read every label and number/);
    assert.equal(blocks[at + 3]?.source?.data, (await readFile(full)).toString('base64'));
    assert.equal(size(full), '1080,1920', 'the full-size frame keeps the reel resolution');
  }
  assert.match(
    text,
    /Shot 1 \(0\.5 s, 0\.0-0\.5 s of the reel\)\. Point: The Sun is big\. Plan storyboard \(what the plan asked for; it may be outdated, judge the frames\): STAGE/,
  );
  assert.match(text, /narrator: "How big is it\?" \(0\.1-0\.4 s\)/);
  // the cue time is the voice's time of the word "big"; cue + 0.8 s is past the shot, so it is the shot's last frame
  assert.match(
    text,
    /This shot has cue word "big" at 0\.18 s\. 5 separate vertical frames, left to right, at 0\.10 s \(20%\), 0\.18 s \(cue "big"\), 0\.28 s \(55%\), 0\.46 s \(92%\), 0\.47 s \(cue \+ 0\.8 s\):/,
  );
  assert.match(text, /Shot 1 at 0\.47 s \(cue \+ 0\.8 s\), full size/);
  assert.match(text, /its cue word "sun" is never said in its lines\. 3 separate vertical frames/);
  assert.match(text, /Shot 2 at 0\.28 s \(55%\), full size/);

  assert.match(text, /- PASS format \[block\]: 1080x1920 30 fps/);
  assert.match(text, /- FAIL shipped_failing \[block\]: 1 \(threshold 0\)/);
  assert.match(text, /- FAIL same_view \[info\]: 20\.5 \(threshold 14\)/);
  assert.match(text, /- PASS alive \[info\]: gap_s 1\.2, still 0\.1 \(threshold null\)/);
  assert.match(text, /\(the payoff: f2\)/);
  assert.match(text, /- f2 \[reference\]: The Sun's diameter is about 109 times Earth's\.\n/);
  assert.match(
    text,
    /A "calc" is the arithmetic the writer did for a derived fact; it can be wrong/,
  );
  assert.match(
    text,
    /- f3 \[derived\]: About 1\.3 million Earths fit inside the Sun\. \[calc: 109 \* 109 \* 109\]/,
  );
  // the revision's fact check is the last one the writer ran
  assert.match(
    text,
    /The writer's last fact check flagged these claims.*\n- shot 2: "It is a hundred Earths wide\.": The reference says 109\. \(its fix: "It is one hundred and nine Earths wide\."\)/,
  );
  assert.ok(!text.includes('old claim'), "the first check's flags were revised");
  assert.match(text, /- shipped failing: shot2: after kit\.bg you paint/);
  assert.ok(!text.includes('unchanged since'), "this cut's own failing step");
  assert.match(text, /- kit attempt 1: rejected: makeKit failed/);
  assert.equal(blocks.at(-1)?.text?.endsWith('Return only the JSON object.'), true);

  const prompt = await readFile(
    path.join(import.meta.dirname, '..', 'src', 'prompts', 'review.txt'),
    'utf8',
  );
  assert.ok(body.system.startsWith(prompt.trim()), 'the review prompt comes first');
  assert.ok(
    body.system.includes(`Judge the cut against the template it was made with:\n\n${guide}\n\n`),
  );
  assert.ok(!body.system.includes('ALPHA CHECKS'), 'only the guide sections');
  assert.ok(
    body.system.endsWith(
      'REFERENCE (Wikipedia). It wins over your memory: every name, position, size, proportion, shape, date and step in your lines and asset descriptions must agree with it, and a procedure uses its real steps in its order.\n### Sun\nThe Sun is the star at the centre.',
    ),
  );

  assert.deepEqual(r.review, valid);
  assert.equal(r.reasked, false);
  assert.deepEqual(
    r.calls.map((c) => [c.step, c.tokens_in, c.tokens_out]),
    [
      ['review-1', 9000, 400],
      ['review-1-notes', 0, 0],
    ],
  );
  assert.ok(r.usd > 0);
});

await test('the notes are saved unchanged in review-<n>.json', async () => {
  const { result, outDir } = await review([answer(valid)]);
  const r = ok(result);
  assert.equal(r.file, path.join(outDir, 'review-1.json'));
  const saved = JSON.parse(await readFile(r.file, 'utf8')) as unknown;
  assert.deepEqual(saved, valid);
});

await test('a score outside 1-5 is rejected: one retry, then an error', async () => {
  const bad = { ...valid, scores: { ...valid.scores, hook: 6 } };
  const once = await review([answer(bad), answer(valid)]);
  assert.deepEqual(ok(once.result).review, valid);
  assert.equal(once.bodies.length, 2);
  const retry = once.bodies[1];
  assert.ok(retry !== undefined);
  assert.equal(retry.messages[1]?.content, JSON.stringify(bad));
  assert.match(lastUser(retry), /^Not usable: .*scores\.hook/s);

  const zero = { ...valid, scores: { ...valid.scores, audio: 0 } };
  const twice = await review([answer(zero)]);
  assert.ok(twice.result instanceof Error);
  assert.match(twice.result.message, /no usable answer twice: .*scores\.audio/s);
  assert.equal(twice.bodies.length, 2);
  assert.ok(!existsSync(path.join(twice.outDir, 'review-1.json')), 'nothing saved');
});

await test('an answer M3 closed one brace early is read (runs 20261220-014730, -020330)', async () => {
  const { template_patch, ...head } = valid;
  const early = `${JSON.stringify(head)},"template_patch":${JSON.stringify(template_patch)}}`;
  const once = await review([{ kind: 'stream', chunks: [early], usage }]);
  assert.deepEqual(ok(once.result).review, valid);
  assert.equal(once.bodies.length, 1, 'read at once, no second request');
  const spaced = `${JSON.stringify(head)} \n,"template_patch":${JSON.stringify(template_patch)}}`;
  assert.deepEqual(
    ok((await review([{ kind: 'stream', chunks: [spaced], usage }])).result).review,
    valid,
  );

  // a closing brace with no comma after it is another slip: still refused, and the spot is shown
  const extra = `${JSON.stringify(valid)}}`;
  const twice = await review([{ kind: 'stream', chunks: [extra], usage }]);
  assert.ok(twice.result instanceof Error);
  assert.match(twice.result.message, /no usable answer twice: .*The JSON breaks here/s);
});

await test('an unknown note key is rejected, and so is a note outside notes', async () => {
  const music = { ...valid, notes: { ...valid.notes, music: 'louder' } };
  const once = await review([answer(music), answer(valid)]);
  assert.deepEqual(ok(once.result).review, valid);
  assert.equal(once.bodies.length, 2);
  assert.ok(once.bodies[1] !== undefined);
  assert.match(lastUser(once.bodies[1]), /"music"/);

  const loose = { ...approved, approve: false, shots: { '1': 'bigger' } };
  const twice = await review([answer(loose)]);
  assert.ok(twice.result instanceof Error);
  assert.match(twice.result.message, /"shots"/);
  assert.equal(twice.bodies.length, 2);
});

await test('a note on a shot or asset the cut does not have is rejected', async () => {
  const shot3 = { ...valid, notes: { shots: { '3': 'bigger' } } };
  const moon = { ...valid, notes: { assets: { moon: 'rounder' } } };
  const { result, bodies } = await review([answer(shot3), answer(moon)]);
  assert.ok(result instanceof Error);
  assert.equal(bodies.length, 2);
  assert.ok(bodies[1] !== undefined);
  assert.match(lastUser(bodies[1]), /shot "3", but the shots are 1 to 2/);
  assert.match(result.message, /asset "moon", but the assets are: sun, earth/);
});

await test('approve with a blocking FAIL gives exactly one re-ask', async () => {
  const still = await review([answer(approved), answer(approved)]);
  const r = ok(still.result);
  assert.equal(still.bodies.length, 2);
  assert.equal(r.reasked, true);
  assert.equal(r.review.approve, true, 'the second answer is kept as given');
  assert.equal(r.calls.length, 2);
  assert.ok(still.bodies[1] !== undefined);
  const ask = lastUser(still.bodies[1]);
  assert.match(ask, /approve is not allowed/);
  assert.match(ask, /- FAIL shipped_failing \[block\]: 1 \(threshold 0\)/);
  assert.ok(!ask.includes('same_view'), 'only blocking FAILs');

  const fixed = await review([answer(approved), answer(valid)]);
  assert.equal(fixed.bodies.length, 2);
  assert.deepEqual(ok(fixed.result).review, valid);
});

await test('approve with only an info FAIL is not asked again', async () => {
  const infoOnly = gates.filter((g) => g.name !== 'shipped_failing');
  const { result, bodies } = await review([answer(approved)], infoOnly);
  assert.equal(bodies.length, 1);
  const r = ok(result);
  assert.equal(r.reasked, false);
  assert.equal(r.review.approve, true);
});

await test('a failing step carried from an earlier cut is named with the cut it failed in', async () => {
  const carried: ShippedStep[] = [
    { step: 'shot2', reason: 'after kit.bg you paint a solid rectangle', cut: 1 },
  ];
  const { result, bodies } = await review([answer(valid)], gates, { ...cut, cut: 2 }, carried);
  ok(result);
  const [body] = bodies;
  assert.ok(body !== undefined);
  const text = packet(body)
    .map((b) => b.text ?? '')
    .join('\n');
  assert.match(
    text,
    /- shipped failing: shot2: after kit\.bg you paint a solid rectangle \(this code is unchanged since cut 1, where it failed\)/,
  );
});

await test('fact errors and a wrong_template verdict are read; an approve that lists fact errors is asked again', async () => {
  const infoOnly = gates.filter((g) => g.name !== 'shipped_failing');
  const wrong = {
    ...valid,
    fact_errors: ['shot 2, 0.1 s: "a hundred Earths wide"; true: 109'],
    wrong_template: 'the template draws only flat maps',
  };
  const saved = await review([answer(wrong)], infoOnly);
  assert.deepEqual(ok(saved.result).review, wrong);
  assert.equal(saved.bodies.length, 1);

  const approving = { ...approved, fact_errors: wrong.fact_errors };
  const asked = await review([answer(approving), answer(wrong)], infoOnly);
  assert.equal(asked.bodies.length, 2);
  const r = ok(asked.result);
  assert.equal(r.reasked, true);
  assert.deepEqual(r.review, wrong);
  const [, again] = asked.bodies;
  assert.ok(again !== undefined);
  const ask = lastUser(again);
  assert.match(ask, /approve is not allowed: you listed fact errors:\n- shot 2, 0\.1 s/);
  assert.ok(!ask.includes('[block] gates FAIL'), 'no blocking gate FAILs here');
});

await test('severity is read; a severity key that names no note is an unusable answer, asked once more', async () => {
  const withSeverity = {
    ...valid,
    severity: { 'lines 1': 'must_fix', 'asset earth': 'polish', 'shot 2': 'polish' },
  };
  const good = await review([answer(withSeverity)]);
  assert.deepEqual(ok(good.result).review.severity, withSeverity.severity);

  const bad = { ...valid, severity: { 'shot 7': 'polish' } };
  const retried = await review([answer(bad), answer(withSeverity)]);
  assert.equal(retried.bodies.length, 2);
  const [, again] = retried.bodies;
  assert.ok(again !== undefined);
  assert.match(lastUser(again), /severity names "shot 7", which is not a note/);
  assert.deepEqual(ok(retried.result).review.severity, withSeverity.severity);
});

await test('severity keys are read case-insensitively, with shots and shot_ variants (e)', async () => {
  const loose = {
    ...valid,
    severity: { 'LINES 1': 'Must_Fix', 'Asset Earth': ' polish ', shots_2: 'POLISH' },
  };
  const r = await review([answer(loose)]);
  assert.equal(r.bodies.length, 1, 'no retry');
  assert.deepEqual(ok(r.result).review.severity, {
    'lines 1': 'must_fix',
    'asset earth': 'polish',
    'shot 2': 'polish',
  });
});

await test('two severity keys that collapse to one: must_fix wins', async () => {
  for (const order of [
    { 'Shot 2': 'must_fix', shot_2: 'polish' },
    { shot_2: 'polish', 'Shot 2': 'must_fix' },
  ]) {
    const r = await review([answer({ ...valid, severity: order })]);
    assert.equal(ok(r.result).review.severity?.['shot 2'], 'must_fix');
  }
});

await test('approve false with only polish notes is not asked again: code decides (D30)', async () => {
  const taste = {
    ...valid,
    notes: { shots: { '2': 'a nicer composition' } },
    template_patch: undefined,
    severity: { 'shot 2': 'polish' },
  };
  const r = await review([answer(taste)], []);
  assert.equal(r.bodies.length, 1);
  assert.equal(r.noteChecks.length, 0, 'no must-fix note, so nothing to check');
  assert.equal(ok(r.result).reasked, false);
  assert.equal(isApproved(CutRecord.parse({ ...fakeRecord, review: ok(r.result).review })), true);
});

await test('must-fix notes are checked once, all in one call, with full-size frames; a contradicted one is dropped (D30)', async () => {
  const check = (checks: unknown): Step => answer({ checks });
  const sent = { ...valid, notes: { ...valid.notes, lines: undefined }, template_patch: undefined };
  const contradicted = { key: 'shot 2', verdict: 'contradicted', frames_show: 'the row fits' };
  const r = await review(
    [answer(sent)],
    [],
    cut,
    [],
    check([contradicted, { key: 'asset earth', verdict: 'true', frames_show: 'a plain ball' }]),
  );
  const done = ok(r.result);
  assert.equal(r.noteChecks.length, 1, 'one call for both notes');
  const [body] = r.noteChecks;
  assert.ok(body !== undefined);
  const blocks = packet(body);
  const text = blocks.map((b) => b.text ?? '').join('\n');
  assert.match(text, /NOTE "shot 2": 0\.1-0\.4 s: the Earth row runs off/);
  assert.match(text, /NOTE "asset earth"/);
  assert.match(text, /Shot 2 at 0\.10 s:/, 'the times the note names');
  assert.match(text, /Shot 2 at 0\.40 s:/);
  const frame = path.join(r.outDir, 'review-1', 'shot2-0.10s.jpg');
  const data = (await readFile(frame)).toString('base64');
  assert.ok(blocks.some((b) => b.source?.data === data));
  assert.deepEqual(done.review.notes.shots, {});
  assert.deepEqual(
    done.review.notes.assets,
    valid.notes.assets,
    'a note the frames bear out stays',
  );
  assert.deepEqual(mustFixNotes(done.review), ['asset earth']);
  assert.deepEqual(Object.keys(done.review.dropped_notes ?? {}), ['shot 2']);
  const saved = JSON.parse(await readFile(done.file, 'utf8')) as { dropped_notes?: unknown };
  assert.deepEqual(saved.dropped_notes, done.review.dropped_notes);

  // a real but small flaw stays as a polish note and no longer blocks; one whose words name a blocking defect still does
  const small = ok(
    (
      await review(
        [answer(sent)],
        [],
        cut,
        [],
        check([
          { key: 'asset earth', verdict: 'small', frames_show: 'it is drawn, a little plain' },
        ]),
      )
    ).result,
  ).review;
  assert.equal(small.severity?.['asset earth'], 'polish');
  assert.deepEqual(small.notes.assets, valid.notes.assets);
  assert.deepEqual(Object.keys(small.softened_notes ?? {}), ['asset earth']);
  assert.deepEqual(mustFixNotes(small), ['shot 2']);

  for (const [what, checks] of [
    ['unclear', [{ ...contradicted, verdict: 'unclear' }]],
    ['no reason given', [{ ...contradicted, frames_show: ' ' }]],
    ['another key', [{ ...contradicted, key: 'shot 1' }]],
    ['unusable', 'yes'],
  ] as const) {
    const kept = ok((await review([answer(sent)], [], cut, [], check(checks))).result).review;
    assert.deepEqual(mustFixNotes(kept), ['shot 2', 'asset earth'], what);
    assert.equal(kept.dropped_notes, undefined, what);
  }
});

await test('fact errors, changed lines and gate FAILs are never dropped by the check (D30)', async () => {
  const sent = { ...valid, fact_errors: ['shot 2: the line says 100 Earths; true: 109'] };
  const all = ['shot 2', 'lines 1', 'asset earth', 'fact error 1', 'shipped_failing'];
  const r = await review(
    [answer(sent)],
    gates,
    cut,
    ownFailing,
    answer({ checks: all.map((key) => ({ key, verdict: 'contradicted', frames_show: 'fine' })) }),
  );
  const done = ok(r.result).review;
  assert.deepEqual(done.fact_errors, sent.fact_errors);
  assert.deepEqual(mustFixNotes(done), ['lines 1']);
  const [body] = r.noteChecks;
  assert.ok(body !== undefined);
  assert.doesNotMatch(JSON.stringify(body.messages), /100 Earths|How many Earths fit/);
  assert.equal(isApproved(CutRecord.parse({ ...fakeRecord, gates, review: done })), false);
});

await test('rereviewCut reviews a recorded cut again into review-<n>-rerun.json and never overwrites', async () => {
  const runDir = path.dirname(cut.dir);
  const record = {
    n: 1,
    dir: cut.dir,
    template: 'alpha',
    template_sha: 'abc',
    voice_model: 'heygen',
    film_s: 1,
    wall_s: 1,
    engine_cost: {},
    gates,
    review: valid,
    notes_applied: null,
    patch_applied: null,
    engine_rejections: ['shot 1: a validator rejected it'],
    kit_holes: [
      'shot 5, 4.6 s into the shot, the kit\'s background "active_tissue" leaves from y 1518 to y 1920 unpainted',
    ],
    credits: '',
  };
  await writeFile(
    path.join(runDir, 'run.json'),
    JSON.stringify({
      id: 'job1',
      request: { request: 'how big is the Sun' },
      intake: null,
      git_commit: 'abc',
      sync_conflicts: [],
      cuts: [record],
      voice_switches: [],
      harness_calls: [],
      selected: { cut: 1, why: 'x' },
      status: 'done',
      error: null,
      approved: false,
      totals: { usd: 0, wall_s: 0, cuts: 1, harness_calls: 0 },
      started: '2026-12-11T10:00:00Z',
      finished: '2026-12-11T10:10:00Z',
    }),
  );
  const polish = {
    ...valid,
    approve: true,
    severity: { 'lines 1': 'polish', 'asset earth': 'polish', 'shot 2': 'polish' },
  };
  const fake = await startFakeMiniMax([answer(polish)]);
  try {
    const m3 = createM3({ apiKey: 'k', endpoint: fake.url, retryWaitsMs: [5] });
    const done = await rereviewCut({ runDir, cut: 1, templatesDir, m3 });
    assert.equal(done.file, path.join(runDir, 'review-1-rerun.json'));
    assert.equal(done.blockingFails, 1, 'the recorded shipped_failing still blocks');
    assert.equal(done.approved, false);
    assert.deepEqual(done.restated, [], 'passed through from the review');
    assert.deepEqual(done.mustFix, ['lines 1'], 'lines are always must_fix; a patch is not');
    assert.equal(typeof done.score, 'number');
    assert.match(
      done.why,
      /^score 19\/30 passes 15; review: must-fix: lines 1; blocking gate FAIL: shipped_failing/,
    );
    assert.ok(existsSync(path.join(runDir, 'review-1-rerun', 'shot1.jpg')), 'frames from the reel');
    assert.ok(!existsSync(path.join(runDir, 'review-1.json')), 'no original review was touched');
    const [body] = fake.requests.map((r) => Body.parse(r.body));
    assert.ok(body !== undefined);
    const text = packet(body)
      .map((b) => b.text ?? '')
      .join('\n');
    assert.match(text, /- shot 1: a validator rejected it/);
    assert.match(
      text,
      /The kit leaves these places unpainted[^\n]*\n- shot 5, 4\.6 s into the shot, the kit's background "active_tissue"/,
    );
    assert.doesNotMatch(
      text,
      /shipped failing: .*active_tissue/,
      'a kit hole is information, not a shipped failure',
    );
    assert.match(text, /FAIL shipped_failing \[block\]/);

    await assert.rejects(rereviewCut({ runDir, cut: 1, templatesDir, m3 }), /never overwritten/);
    await assert.rejects(rereviewCut({ runDir, cut: 9, templatesDir, m3 }), /has no cut 9/);
  } finally {
    await fake.close();
  }
});

await test('D34: a re-review keeps the rule the cut was made under', async () => {
  const runDir = path.dirname(cut.dir);
  const run = JSON.parse(await readFile(path.join(runDir, 'run.json'), 'utf8')) as {
    cuts: object[];
  };
  run.cuts = run.cuts.map((c) => ({ ...c, approval: 'render' }));
  await writeFile(path.join(runDir, 'run.json'), JSON.stringify(run));
  await rm(path.join(runDir, 'review-1-rerun.json'));
  await rm(path.join(runDir, 'review-1-rerun'), { recursive: true });
  const fake = await startFakeMiniMax([answer({ ...valid, approve: false })]);
  try {
    const m3 = createM3({ apiKey: 'k', endpoint: fake.url, retryWaitsMs: [5] });
    const done = await rereviewCut({ runDir, cut: 1, templatesDir, m3 });
    assert.equal(done.blockingFails, 1, 'shipped_failing is still reported');
    assert.equal(done.approved, true, 'the cut plays: format passes');
    assert.match(
      done.why,
      /^rendered playable: format passes \(CUTROOM_APPROVAL=render, D34\); by the review rule: /,
    );
  } finally {
    await fake.close();
  }
});

await test('a fact error whose true part restates the claim is asked once more; the second answer is kept as given (#122)', async () => {
  const infoOnly = gates.filter((g) => g.name !== 'shipped_failing');
  const restating = {
    ...valid,
    fact_errors: [
      "shot 2, 0.1-3.3 s: the line says Earth's farthest distance is 94,500,000 miles; true: 94,500,000 miles",
    ],
  };
  const same = await review([answer(restating), answer(restating)], infoOnly);
  const r = ok(same.result);
  assert.equal(same.bodies.length, 2, 'asked once, never twice');
  assert.deepEqual(r.restated, restating.fact_errors);
  assert.deepEqual(r.review.fact_errors, restating.fact_errors, 'never dropped in code');
  assert.deepEqual(r.review.first_fact_errors, restating.fact_errors);
  const saved = JSON.parse(await readFile(r.file, 'utf8')) as { first_fact_errors?: string[] };
  assert.deepEqual(saved.first_fact_errors, restating.fact_errors, 'kept in review-<n>.json');

  // the second answer changes the error: the first answer's list is still in the record
  const fixed = { ...valid, fact_errors: ['shot 2, 0.1 s: the line says 100 Earths; true: 109'] };
  const second = await review([answer(restating), answer(fixed)], infoOnly);
  assert.deepEqual(ok(second.result).review.fact_errors, fixed.fact_errors);
  assert.deepEqual(ok(second.result).review.first_fact_errors, restating.fact_errors);
  const [, again] = same.bodies;
  assert.ok(again !== undefined);
  assert.match(lastUser(again), /fact error 1: shot 2, 0\.1-3\.3 s/);
  assert.match(lastUser(again), /restates the claim/);
  assert.match(lastUser(again), /Remove it only if nothing shown or said is wrong/);
  assert.doesNotMatch(lastUser(again), /or remove it\./);

  const real = { ...valid, fact_errors: ['shot 2, 0.1 s: the frame shows 1.17 m; true: 11.7 m'] };
  const fine = await review([answer(real)], infoOnly);
  assert.equal(fine.bodies.length, 1);
  assert.deepEqual(ok(fine.result).restated, []);
  assert.equal(ok(fine.result).review.first_fact_errors, undefined, 'only kept after a re-ask');
});

// Job 6 (20261213-141647): the review twice returned template_patch entries without "reason" and the job died (#129).
const patchOf = (o: Record<string, unknown>): Record<string, unknown> => ({
  section: 'shots',
  op: 'append',
  text: 'Keep every row inside x 60-1020.',
  ...o,
});

await test('a missing, null or blank reason gets a default and the entry stays, with no second ask (#129)', async () => {
  const sent = {
    ...valid,
    template_patch: [patchOf({}), patchOf({ reason: null }), patchOf({ reason: '  ' })],
  };
  const { result, bodies } = await review([answer(sent)]);
  const r = ok(result);
  assert.equal(bodies.length, 1);
  assert.deepEqual(
    r.review.template_patch?.map((p) => p.reason),
    ['no reason given', 'no reason given', 'no reason given'],
  );
  assert.equal(r.review.unusable_patches, undefined);
  const named = await review([answer({ ...valid, template_patch: [patchOf({ reason: 'edge' })] })]);
  assert.equal(ok(named.result).review.template_patch?.[0]?.reason, 'edge');
});

await test('an unusable patch entry is never asked again: recorded at once, the rest of the review kept (#129)', async () => {
  const P = patchOf({});
  const cases: [string, unknown[]][] = [
    ['replace without old', [patchOf({ op: 'replace' })]],
    ['blank text on an append', [patchOf({ text: '' })]],
    ['blank section', [patchOf({ section: ' ' })]],
    ['unknown op', [patchOf({ op: 'delete' })]],
    ['not an object', ['x']],
    ['one usable, one not', [P, patchOf({ op: 'replace' })]],
  ];
  for (const [what, entries] of cases) {
    const sent = { ...approved, template_patch: entries };
    const { result, bodies } = await review([answer(sent)], [], cut, []);
    const r = ok(result);
    assert.equal(bodies.length, 1, `${what}: one call`);
    assert.equal(r.review.approve, true, what);
    assert.equal(r.review.unusable_patches?.length, 1, what);
    assert.equal(r.review.template_patch?.length, entries.length - 1, what);
    assert.deepEqual(mustFixNotes(r.review), [], what);
  }
});

await test('a template_patch that is not a list is one unusable entry, never a refusal; null and blank are absent (#129)', async () => {
  for (const sent of ['fix the look', 5, true, false]) {
    const { result, bodies } = await review(
      [answer({ ...approved, template_patch: sent })],
      [],
      cut,
      [],
    );
    const r = ok(result);
    assert.equal(bodies.length, 1, String(sent));
    assert.deepEqual(r.review.template_patch, [], String(sent));
    assert.deepEqual(r.review.unusable_patches?.[0]?.entry, sent);
    assert.deepEqual(mustFixNotes(r.review), [], String(sent));
  }
  for (const sent of [null, '', '  ']) {
    const r = ok(
      (await review([answer({ ...approved, template_patch: sent })], [], cut, [])).result,
    );
    assert.equal(r.review.unusable_patches, undefined);
    assert.deepEqual(mustFixNotes(r.review), []);
    assert.equal(isApproved(CutRecord.parse({ ...fakeRecord, review: r.review })), true);
  }
});

await test('a replace with empty text is a deletion and is usable; a single object is a list of one (#129)', async () => {
  const del = patchOf({ op: 'replace', old: 'x', text: '' });
  const r = ok((await review([answer({ ...valid, template_patch: [del] })])).result);
  assert.equal(r.review.unusable_patches, undefined);
  assert.equal(r.review.template_patch?.[0]?.text, '');
  const one = ok((await review([answer({ ...valid, template_patch: patchOf({}) })])).result);
  assert.equal(one.review.template_patch?.length, 1);
  assert.equal(one.review.unusable_patches, undefined);
});

await test('a patch entry does not use the one retry: a later flaw is still asked once and the patch record is kept (#129)', async () => {
  const bad = { ...approved, template_patch: [patchOf({ op: 'replace' })] };
  const broken = '{"approve": tru';
  const q = await review([
    answer({ ...valid, template_patch: [patchOf({ op: 'replace' })] }),
    { kind: 'stream', chunks: [broken], usage },
  ]);
  const r = ok(q.result);
  assert.equal(
    q.bodies.length,
    1,
    'accepted on the first answer, as base accepted a replace without old',
  );
  assert.equal(r.review.unusable_patches?.length, 1);
  // another flaw on the first answer still gets its retry; the second answer's own patch entries are recorded
  const flawed = { ...bad, scores: { ...bad.scores, hook: 9 } };
  const t = ok((await review([answer(flawed), answer(bad)], [], cut, [])).result);
  assert.equal(t.review.unusable_patches?.length, 1);
  assert.deepEqual(mustFixNotes(t.review), []);
});

await test('a malformed approve, scores, notes or fact_errors is still refused, even beside a tolerated patch (#129)', async () => {
  const lenient = [patchOf({})];
  for (const [what, body, why] of [
    ['approve', { ...valid, approve: 'yes' }, /approve/],
    ['scores', { ...valid, scores: { ...valid.scores, hook: 9 } }, /scores\.hook/],
    ['notes', { ...valid, notes: { shots: { '9': 'x' } } }, /shots are 1 to 2/],
    ['notes type', { ...valid, notes: { shots: { '1': 5 } } }, /notes/],
    ['fact_errors', { ...valid, fact_errors: 'one' }, /fact_errors/],
  ] as const) {
    const sent = { ...body, template_patch: lenient };
    const { result } = await review([answer(sent)]);
    assert.ok(result instanceof Error, what);
    assert.match(result.message, new RegExp(`no usable answer twice: .*${why.source}`, 's'), what);
  }
});

await test('null or blank optional fields are absent, never a refusal (#129)', async () => {
  const sent = {
    ...valid,
    template_patch: null,
    severity: null,
    notes: { ...valid.notes, lines: { '1': [{ who: 'narrator', text: 'x', tone: null }] } },
  };
  const r = ok((await review([answer(sent)])).result);
  assert.equal(r.review.template_patch, undefined);
  assert.equal(r.review.notes.lines?.['1']?.[0]?.tone, undefined);
});

// #155: a shot that declares a chart is reviewed with the plain sentences the chart says, and the review may correct the declaration
await test('a chart is reviewed as sentences beside its shot; the rule and the correction notes appear only for a cut with a chart', async () => {
  const none = await review([answer(approved)]);
  assert.doesNotMatch(none.bodies[0]?.system ?? '', /Charts: a shot that declares a chart/);
  assert.doesNotMatch(
    packet(none.bodies[0] as z.infer<typeof Body>)
      .map((b) => b.text ?? '')
      .join('\n'),
    /The chart this shot declares says/,
  );

  const file = path.join(cut.dir, 'plan.json');
  const was = await readFile(file, 'utf8');
  const plan = JSON.parse(was) as { shots: object[] };
  const chart = {
    x: {
      name: 'OXYGEN PRESSURE',
      low: 'LOW',
      high: 'HIGH',
      places: [
        { name: 'LUNGS', at: 0.25 },
        { name: 'LEGS', at: 0.75 },
      ],
    },
    y: { name: 'SATURATION', low: 'EMPTY', high: 'FULL' },
    lines: [{ name: '', shape: 's-curve', mid: 0.5 }],
    dot: 'haemoglobin',
  };
  plan.shots[1] = { ...plan.shots[1], chart };
  await writeFile(file, JSON.stringify(plan));
  try {
    const fix = {
      ...valid,
      approve: false,
      fact_errors: [
        'shot 2, 0.1 s: On the chart, LEGS is nearer HIGH than LUNGS is; true: the lungs have the high pressure',
      ],
      notes: {
        charts: {
          '2': {
            x: {
              places: [
                { name: 'LUNGS', at: 0.75 },
                { name: 'LEGS', at: 0.25 },
              ],
            },
          },
        },
      },
      template_patch: [],
    };
    const { result, bodies } = await review([answer(fix)]);
    const r = ok(result);
    const body = bodies[0] as z.infer<typeof Body>;
    const text = packet(body)
      .map((b) => b.text ?? '')
      .join('\n');
    assert.match(
      text,
      /The chart this shot declares says .*:\n1\. On the chart, LEGS is nearer HIGH than LUNGS is \(/,
    );
    assert.match(text, /the line stands nearer EMPTY at LUNGS than at LEGS/);
    assert.match(body.system, /Charts: a shot that declares a chart/);
    assert.match(body.system, /"charts" goes inside "notes"/);
    assert.deepEqual(r.review.notes.charts?.['2']?.x?.places?.[0], { name: 'LUNGS', at: 0.75 });
    // a chart correction is a note: it blocks approval like any note not marked polish
    assert.deepEqual(mustFixNotes(r.review), ['chart 2']);
  } finally {
    await writeFile(file, was);
  }
});

// D32 (#193): run 20261215-184642 cut 4 was refused over the shape of a curve that was right
await test('a false complaint about the shape of the drawn curve leaves the review; any other fact error stays', async () => {
  const file = path.join(cut.dir, 'plan.json');
  const was = await readFile(file, 'utf8');
  const plan = JSON.parse(was) as { shots: object[] };
  const chart = {
    x: { name: 'OXYGEN PRESSURE', low: 'LOW', high: 'HIGH' },
    y: { name: 'SATURATION', low: 'EMPTY', high: 'FULL' },
    lines: [{ shape: 's-curve', mid: 0.5 }],
  };
  plan.shots[1] = { ...plan.shots[1], chart };
  await writeFile(file, JSON.stringify(plan));
  try {
    const shape =
      'shot 2, 0.1 s: the drawn curve lacks the sigmoidal shape; true: the curve is sigmoidal';
    const other = 'shot 2, 0.1 s: the axis says EMPTY at the top; true: the top is FULL';
    const sent = (fact_errors: string[], at?: object) => ({
      ...valid,
      approve: false,
      fact_errors,
      notes: { charts: { '2': { lines: [{ shape: 's-curve' }], ...at } } },
      severity: { 'chart 2': 'must_fix' },
      template_patch: [],
    });
    const { result, bodies } = await review([answer(sent([shape]))]);
    const r = ok(result).review;
    const text = packet(bodies[0] as z.infer<typeof Body>)
      .map((b) => b.text ?? '')
      .join('\n');
    assert.match(text, /Measured by code on the curve it draws, so certain: The line is S-shaped/);
    assert.deepEqual(r.fact_errors, []);
    assert.deepEqual(mustFixNotes(r), [], 'the correction asked for the shape it has');
    assert.deepEqual(r.dropped_shapes?.map((d) => d.what), ['fact error', 'chart 2']); // prettier-ignore
    const saved = JSON.parse(await readFile(ok(result).file, 'utf8')) as Review;
    assert.deepEqual(saved.dropped_shapes, r.dropped_shapes);

    const both = ok((await review([answer(sent([shape, other], { dot: 'blood' }))])).result).review;
    assert.deepEqual(both.fact_errors, [other]);
    assert.deepEqual(both.notes.charts, { '2': { dot: 'blood' } });
    assert.deepEqual(mustFixNotes(both), ['chart 2']);
  } finally {
    await writeFile(file, was);
  }
});

// #155: a chart note that is badly written never fails the review or costs a second call: it is dropped alone, the rest stays
await test('chart notes written loosely are read as meant; a bad one is dropped alone, never refusing the review', async () => {
  const note = { x: { places: [{ name: 'LUNGS', at: '0.75' }, { name: 'LEGS', at: 0.25 }] }, dot: null }; // prettier-ignore
  const sent = (charts: unknown, severity: Record<string, string> = {}) => ({
    ...valid,
    approve: false,
    notes: { shots: { '1': 'Move the title up.' }, charts },
    severity: { 'shot 1': 'polish', ...severity },
    template_patch: [],
  });
  // the severity key is read as the shot and lines keys are: "Chart 2", "charts 2", "chart_2"
  for (const key of ['Chart 2', 'charts 2', 'chart_2']) {
    const r = ok((await review([answer(sent({ '2': note }, { [key]: 'polish' }))])).result);
    assert.deepEqual(r.review.severity, { 'shot 1': 'polish', 'chart 2': 'polish' }, key);
    // coerced: "at": "0.75" is the number, "dot": null is no dot
    assert.deepEqual(r.review.notes.charts, { '2': { x: { places: [{ name: 'LUNGS', at: 0.75 }, { name: 'LEGS', at: 0.25 }] } } }, key); // prettier-ignore
  }
  // each of these is one call (a second answer would be asked for if the review were refused, and the fake has none)
  for (const charts of [
    null,
    'nonsense',
    { '2': null },
    { '2': { dot: null } },
    { '2': { x: { places: [{ name: 'LUNGS' }] } } }, // a place with no number spoils the note
    { '9': { dot: 'haemoglobin' } }, // a shot the cut does not have
  ]) {
    const { result, bodies } = await review([
      answer(sent(charts, { 'chart 2': 'must_fix', 'chart 9': 'must_fix' })),
    ]);
    const r = ok(result);
    assert.equal(bodies.length, 1, JSON.stringify(charts));
    assert.equal(r.review.notes.charts, undefined, JSON.stringify(charts));
    assert.deepEqual(r.review.notes.shots, { '1': 'Move the title up.' });
    assert.deepEqual(r.review.severity, { 'shot 1': 'polish' }); // the dropped note's severity goes with it
  }
  // the good note stays beside the bad one, and a corrected curve shape is taken
  const mixed = ok((await review([answer(sent({ '2': { lines: [{ shape: 'fall' }, { shape: 'wavy' }] }, '1': null, '9': { dot: 'x' } }))])).result); // prettier-ignore
  assert.deepEqual(mixed.review.notes.charts, { '2': { lines: [{ shape: 'fall' }, {}] } });
});

await test('D33: a review that sends its own softened_notes or dropped_notes has verified nothing: both are ignored and the real check runs', async () => {
  const sent = {
    ...valid,
    notes: { shots: { '2': '0.2 s: the Earth row label is unreadable.' } },
    severity: { 'shot 2': 'polish' },
    softened_notes: { 'shot 2': { frames_show: 'trust me, it is small' } },
    dropped_notes: { 'shot 2': { note: 'x', frames_show: 'y' } },
    template_patch: undefined,
  };
  const r = await review([answer(sent)], [], cut, []);
  const done = ok(r.result);
  assert.equal(done.review.softened_notes, undefined);
  assert.equal(done.review.dropped_notes, undefined);
  assert.deepEqual(mustFixNotes(done.review), ['shot 2'], 'the keyword still blocks unverified');
  assert.equal(r.noteChecks.length, 1, 'the harness checks it itself');
});

await test('D33: the reviewer prompt sets 15 of 30 and keeps taste out of must_fix; the gates of the cut reach the note check', async () => {
  const sent = { ...valid, notes: { shots: valid.notes.shots }, template_patch: undefined };
  const failing: Gate[] = [
    { name: 'static_band', value: 16, threshold: '<= 14', pass: false, mode: 'block' },
  ];
  const r = await review([answer(sent)], failing, cut, []);
  ok(r.result);
  const system = r.bodies[0]?.system ?? '';
  assert.match(system, /add up to 15 or more/);
  assert.match(system, /If you can only describe how it could look better, leave the note out/);
  assert.match(system, /You can return empty notes\. Do not fill a quota\./);
  const check = r.noteChecks[0];
  assert.ok(check !== undefined);
  assert.match(
    packet(check)
      .map((b) => b.text ?? '')
      .join('\n'),
    /FAIL static_band \[block\]: 16/,
  );
});
