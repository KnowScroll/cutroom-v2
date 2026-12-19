import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { z } from 'zod';
import { parseConfig } from '../src/config.ts';
import { runCut } from '../src/engine.ts';
import { basicGates } from '../src/gates/basic.ts';
import { MAX_FIX_ROUNDS, bestCut, runJob } from '../src/job.ts';
import { createM3 } from '../src/minimax.ts';
import {
  CutRecord,
  IndexLine,
  decide,
  gateValue,
  readEvents,
  readJob,
  readRunRecord,
  runDir,
  type JobRequest,
  type ReviewNotes,
  type ReviewScores,
  type RunRecord,
  type TemplatePatch,
} from '../src/record.ts';
import { HistoryEntry, readManifest } from '../src/templates.ts';
import { startFakeMiniMax, type Step } from './fixtures/fake-minimax.ts';

const root = await mkdtemp(path.join(tmpdir(), 'cutroom-job-'));
process.on('exit', () => {
  rmSync(root, { recursive: true, force: true });
});
const fakeEngine = path.join(import.meta.dirname, 'fixtures', 'fake-engine.mjs');
const ALPHA = '# alpha\n\n## about\nALPHA ABOUT\n\n## look\nALPHA LOOK\n';
const originalsDir = path.join(root, 'templates');
await mkdir(originalsDir);
await writeFile(path.join(originalsDir, '_base.md'), '# base\n\n## story\nBASE STORY\n');
await writeFile(path.join(originalsDir, 'alpha.md'), ALPHA);

const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const usage = { input_tokens: 1000, output_tokens: 100 };
const reply = (o: unknown): Step => ({ kind: 'stream', chunks: [JSON.stringify(o)], usage });
const intake = reply({
  template: 'alpha',
  fit: 'good',
  reason: 'fits',
  subject: 'the Sun, a star',
  subject_kind: 'data',
  covers: 'ALPHA ABOUT',
  excludes: '',
  audience: 'curious adults',
  goal: 'show the size',
  tone: 'wondering',
  seconds: 45,
});
const SCORES: ReviewScores = { hook: 4, clarity: 4, visual: 3, pacing: 4, audio: 4, fit: 4 };
const NOTES: ReviewNotes = { shots: { '2': 'Give the small circle room.' } };
const answer = (
  o: {
    approve?: boolean;
    scores?: ReviewScores;
    notes?: ReviewNotes;
    patch?: TemplatePatch[];
    facts?: string[];
    wrongTemplate?: string;
  } = {},
): Step => {
  const approve = o.approve ?? false;
  return reply({
    approve,
    summary: approve ? 'Ready.' : 'Shot 2 is cramped.',
    scores: o.scores ?? SCORES,
    notes: o.notes ?? (approve ? {} : NOTES),
    ...(o.patch === undefined ? {} : { template_patch: o.patch }),
    ...(o.facts === undefined ? {} : { fact_errors: o.facts }),
    ...(o.wrongTemplate === undefined ? {} : { wrong_template: o.wrongTemplate }),
  });
};
const review = (approve: boolean): Step => answer({ approve });
const sum = (n: number): ReviewScores => {
  // six scores summing to n (6-30)
  const base = Math.floor(n / 6);
  const extra = n - base * 6;
  const s = [0, 1, 2, 3, 4, 5].map((i) => base + (i < extra ? 1 : 0));
  return {
    hook: s[0] ?? 1,
    clarity: s[1] ?? 1,
    visual: s[2] ?? 1,
    pacing: s[3] ?? 1,
    audio: s[4] ?? 1,
    fit: s[5] ?? 1,
  };
};
const LOOK_PATCH: TemplatePatch = {
  section: 'look',
  op: 'append',
  text: 'Keep every label inside the frame.',
  reason: 'labels clip on any topic',
};

let counter = 0;
interface Ran {
  run: RunRecord;
  varDir: string;
  dir: string;
}
async function job(
  script: Step[],
  engineEnv: Record<string, string> = {},
  voices = 'heygen,minimax',
  opts: {
    varDir?: string;
    originals?: string;
    log?: (line: string) => void;
    request?: JobRequest;
    /** The language model settings (CUTROOM_LLM_MODEL, ...): the job then runs on OpenRouter with this key. */
    llmEnv?: Record<string, string>;
    /** The answer of the full-size check of must-fix notes (default: it checks nothing, so every note stays). */
    noteCheck?: Step;
    /** More settings for parseConfig, e.g. CUTROOM_APPROVAL (D34). */
    configEnv?: Record<string, string>;
  } = {},
): Promise<Ran> {
  const varDir = opts.varDir ?? path.join(root, `var${String(++counter)}`);
  const fake = await startFakeMiniMax(script, opts.noteCheck);
  try {
    const config = parseConfig({
      ...(opts.llmEnv === undefined
        ? { MINIMAX_API_KEY: 'test-key' }
        : { OPENROUTER_API_KEY: 'test-key', ...opts.llmEnv }),
      CUTROOM_VAR: varDir,
      CUTROOM_ENGINE: fakeEngine,
      CUTROOM_VOICE_MODELS: voices,
      ...opts.configEnv,
    });
    const run = await runJob({
      config,
      request: opts.request ?? { request: 'how big is the Sun' },
      m3: createM3({ apiKey: 'test-key', llm: config.llm, endpoint: fake.url }),
      originalsDir: opts.originals ?? originalsDir,
      engineEnv,
      ...(opts.log === undefined ? {} : { log: opts.log }),
    });
    if ('kind' in run) throw new Error('the job stopped at its stills');
    return { run, varDir, dir: runDir(varDir, run.id) };
  } finally {
    await fake.close();
  }
}

const Invocation = z.object({
  argv: z.array(z.string()),
  llm: z.object({ model: z.string().nullable(), provider: z.string().nullable() }).optional(),
  env: z.string().optional(),
  present: z.array(z.string()),
  notes: z.string().nullable(),
});
async function invocations(dir: string): Promise<z.infer<typeof Invocation>[]> {
  const text = await readFile(path.join(dir, 'reel-work', 'invocations.log'), 'utf8');
  return text
    .trim()
    .split('\n')
    .map((l) => Invocation.parse(JSON.parse(l)));
}
const argOf = (argv: readonly string[], name: string) => {
  const i = argv.indexOf(name);
  return i === -1 ? undefined : argv[i + 1];
};
const usdOf = (run: RunRecord) => run.harness_calls.reduce((a, c) => a + c.usd, 0);
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

await test('approve on cut 1 gives 1 cut: job.json done, run.json, report.md, brief.txt, ordered events, an index line', async () => {
  const { run, varDir, dir } = await job([intake, review(true)]);
  assert.equal((await readJob(varDir, run.id)).status, 'done');
  assert.equal((await readJob(varDir, run.id)).error, null);
  const saved = await readRunRecord(varDir, run.id);
  assert.equal(saved.status, 'done');
  assert.equal(saved.approved, true);
  assert.equal(saved.cuts.length, 1);
  assert.deepEqual(saved.rounds, []);
  assert.match(saved.loop_end, /cut 1 approved/);
  assert.deepEqual(saved.selected?.cut, 1);
  assert.equal(saved.intake?.template, 'alpha');
  assert.match(saved.git_commit, /^[0-9a-f]{40}$/);
  assert.deepEqual(saved.sync_conflicts, []);
  const cut = saved.cuts[0];
  assert.ok(cut);
  // the working copy the engine read, which the first sync copied from the original
  const working = path.join(varDir, 'templates');
  assert.equal(cut.template_sha, sha(await readFile(path.join(working, 'alpha.md'))));
  const [inv] = await invocations(dir);
  assert.equal(inv?.env, working);
  assert.match(cut.voice_model, /^heygen \(fake\/heygen\)$/);
  assert.equal(cut.film_s, 1);
  assert.equal(cut.engine_cost['plan']?.usd, 0.001);
  assert.match(cut.credits, /Voice: synthetic/);
  assert.ok(cut.engine_rejections.some((r) => r.includes('kit attempt 1')));
  // the 5 basic gates, then the 8 frame gates: all block for a template without gate lines, except black_area (information without a light field)
  assert.deepEqual(
    cut.gates.map((g) => g.name),
    [
      ...['format', 'shipped_failing', 'voice_pitch', 'music_fit', 'voice_over_music'],
      ...['same_view', 'frame0', 'blank', 'balance', 'flat', 'static_band', 'alive', 'black_area'],
    ],
  );
  assert.ok(
    cut.gates.every((g) => g.pass && g.mode === (g.name === 'black_area' ? 'info' : 'block')),
    JSON.stringify(cut.gates),
  );
  assert.equal(cut.review?.approve, true);
  assert.deepEqual(
    saved.harness_calls.map((c) => c.step),
    ['intake', 'review-1'],
  );
  assert.ok(saved.harness_calls.every((c) => c.tokens_in === 1000 && c.usd > 0));
  assert.ok(near(saved.totals.usd, 0.01 + usdOf(saved)));

  assert.match(
    await readFile(path.join(dir, 'brief.txt'), 'utf8'),
    /^how big is the Sun\n\nAudience: curious adults/,
  );
  assert.match(await readFile(path.join(dir, 'report.md'), 'utf8'), /Cut 1 of 1 \(approved\)/);
  assert.ok(existsSync(path.join(dir, 'review-1.json')));
  assert.ok(existsSync(path.join(dir, 'engine-1.log')));
  // the successful invocation's calls are set aside, so a later invocation never counts them again
  assert.ok(existsSync(path.join(dir, 'calls-1.json')));
  assert.ok(!existsSync(path.join(dir, 'reel-work', 'calls.json')));

  const names = (await readEvents(varDir, run.id)).map((e) => e.event);
  assert.deepEqual(names, [
    'job.start',
    'sync.copied',
    'sync.copied',
    'intake.done',
    'gates.setup',
    'engine.start',
    'engine.end',
    'gates.done',
    'review.done',
    'loop.end',
    'selection',
  ]);
  const lines = (await readFile(path.join(varDir, 'runs', 'index.jsonl'), 'utf8'))
    .trim()
    .split('\n');
  assert.equal(lines.length, 1);
  const line = IndexLine.parse(JSON.parse(lines[0] ?? ''));
  assert.equal(line.id, run.id);
  assert.equal(line.approved, true);
});

await test('a wrong-size video fails the format gate', async () => {
  const varDir = path.join(root, 'var-format');
  const runDirectory = path.join(varDir, 'runs', 'j');
  await mkdir(runDirectory, { recursive: true });
  const briefFile = path.join(runDirectory, 'brief.txt');
  await writeFile(briefFile, 'x');
  const r = await runCut({
    config: { varDir, engineEntry: fakeEngine },
    runDir: runDirectory,
    briefFile,
    template: 'alpha',
    seconds: 45,
    cut: 1,
    voiceModel: 'heygen',
  });
  assert.equal(r.kind, 'cut');
  assert.equal((await basicGates(r)).find((g) => g.name === 'format')?.pass, true);
  const wrong = spawnSync(
    'ffmpeg',
    [
      ...['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=640x360:r=30:d=1'],
      ...['-f', 'lavfi', '-i', 'sine=frequency=440:d=1', '-shortest', '-c:v', 'libx264'],
      ...['-pix_fmt', 'yuv420p', '-c:a', 'aac', r.reelPath],
    ],
    { encoding: 'utf8' },
  );
  assert.equal(wrong.status, 0, wrong.stderr);
  const format = (await basicGates(r)).find((g) => g.name === 'format');
  assert.equal(format?.pass, false);
  assert.match(gateValue(format.value), /640x360/);
  await writeFile(r.reelPath, 'not a video');
  const unreadable = (await basicGates(r)).find((g) => g.name === 'format');
  assert.ok(unreadable);
  assert.equal(unreadable.pass, false);
  assert.equal(unreadable.mode, 'block');
  assert.match(gateValue(unreadable.value), /^unreadable: ffprobe exited/);
});

await test('audio gates read audio.json: a null pitch and a shipped-failing shot block', async () => {
  const { run } = await job([intake, review(false)], {
    FAKE_ENGINE_NULL_PITCH: '1',
    FAKE_ENGINE_FAILING_SHOT: '1',
  });
  const gates = run.cuts[0]?.gates ?? [];
  const by = (n: string) => gates.find((g) => g.name === n);
  assert.equal(by('voice_pitch')?.pass, false);
  assert.equal(by('voice_pitch')?.value, null);
  assert.equal(by('shipped_failing')?.pass, false);
  assert.match(gateValue(by('shipped_failing')?.value ?? null), /shot2/);
  assert.equal(by('music_fit')?.pass, true);
  assert.equal(by('voice_over_music')?.pass, true);
  assert.equal(by('format')?.pass, true);
  assert.equal(run.approved, false);
  assert.equal(run.status, 'done');
});

// the reviews name shot 2 and shot 1 in turn: the same shot twice running would be made simple (#191)
const asked = (cut: number): ReviewNotes => ({
  shots: { [String(1 + (cut % 2))]: `Give it room, cut ${String(cut)}.` },
});

await test('never approving gives 4 cuts and the best by fewest FAILs, then score sum, then the later cut', async () => {
  // cut 1: 1 blocking FAIL and the top score; cuts 2 and 3: no FAIL and 24 each; cut 4: no FAIL and 20
  const { run, dir } = await job(
    [
      intake,
      answer({ scores: sum(30), notes: asked(1) }),
      answer({ scores: sum(24), notes: asked(2) }),
      answer({ scores: sum(24), notes: asked(3) }),
      answer({ scores: sum(20), notes: asked(4) }),
    ],
    { FAKE_ENGINE_FAILING_SHOT: '1' },
  );
  assert.equal(run.status, 'done');
  assert.equal(run.cuts.length, MAX_FIX_ROUNDS + 1);
  assert.deepEqual(
    run.cuts.map((c) => c.gates.filter((g) => g.mode === 'block' && !g.pass).length),
    [1, 0, 0, 0],
  );
  assert.equal(run.selected?.cut, 3);
  assert.match(run.selected.why, /best of 4 cut\(s\)/);
  assert.equal(run.approved, false);
  assert.match(
    run.loop_end,
    /fix rounds are used up; the fixes of cut 4 are recorded, not applied/,
  );
  assert.deepEqual(
    run.rounds.map((r) => [r.n, r.cut, r.kind]),
    [
      [1, 2, 'notes'],
      [2, 3, 'notes'],
      [3, 4, 'notes'],
    ],
  );
  assert.deepEqual(
    run.harness_calls.map((c) => c.step),
    [
      'intake',
      ...[1, 2, 3, 4].flatMap((n) => [`review-${String(n)}`, `review-${String(n)}-notes`]),
    ],
  );
  // every cut is reviewed; the last cut's notes are recorded but never written for a fifth cut
  assert.deepEqual(run.cuts[3]?.review?.notes, asked(4));
  assert.ok(!existsSync(path.join(dir, 'notes-5.json')));
  const inv = await invocations(dir);
  assert.equal(inv.length, 4);
  for (const n of [2, 3, 4]) {
    const argv = inv[n - 1]?.argv ?? [];
    assert.equal(argOf(argv, '--cut'), String(n));
    assert.equal(argOf(argv, '--apply-notes'), path.join(dir, `notes-${String(n)}.json`));
    const { shots } = run.cuts[n - 1]?.notes_applied ?? {};
    assert.ok(Object.keys(asked(n - 1).shots ?? {}).every((k) => shots?.[k] !== undefined));
  }
  const report = await readFile(path.join(dir, 'report.md'), 'utf8');
  assert.match(report, /Cut 3 of 4 \(not approved\)/);
  assert.match(report, /## Fix rounds/);
  assert.match(report, /round 3 -> cut 4: notes/);
});

await test('approve with a blocking FAIL is re-asked and the loop continues', async () => {
  const { run, dir } = await job([intake, review(true), answer({ notes: NOTES }), review(true)], {
    FAKE_ENGINE_FAILING_SHOT: '1',
  });
  assert.deepEqual(
    run.harness_calls.map((c) => c.step),
    ['intake', 'review-1', 'review-1', 'review-1-notes', 'review-2'],
  );
  assert.equal(run.cuts[0]?.review?.approve, false);
  assert.equal(run.rounds[0]?.kind, 'notes');
  assert.ok(existsSync(path.join(dir, 'notes-2.json')));
  assert.equal(run.cuts.length, 2);
  assert.equal(run.selected?.cut, 2);
  assert.equal(run.approved, true);
});

await test('a re-asked review that approves again with no notes still gets a note for the shot failing a blocking gate (#122)', async () => {
  const { run, dir } = await job([intake, review(true), review(true), review(true)], {
    FAKE_ENGINE_FAILING_SHOT: '1',
  });
  assert.equal(run.status, 'done');
  assert.equal(run.cuts[0]?.review?.approve, true);
  assert.equal(run.rounds[0]?.kind, 'notes');
  const notes = JSON.parse(await readFile(path.join(dir, 'notes-2.json'), 'utf8')) as {
    shots: Record<string, string>;
  };
  assert.deepEqual(Object.keys(notes.shots), ['2']);
  assert.match(notes.shots['2'] ?? '', /still fails a blocking check/);
  assert.equal(run.cuts.length, 2);
  assert.equal(run.selected?.cut, 2);
  assert.equal(run.approved, true);
});

const FLAT_FAILS = ['frame0', 'blank', 'balance', 'flat', 'alive'];
const failing = (gates: readonly { name: string; pass: boolean; mode: string }[]) =>
  gates.filter((g) => !g.pass).map((g) => `${g.name} ${g.mode}`);

await test('a blocking frame FAIL prevents approval: the review is re-asked and the loop goes on', async () => {
  const { run } = await job([intake, review(true), answer({ notes: NOTES }), review(true)], {
    FAKE_ENGINE_FLAT_FRAMES: '1',
  });
  // cut 1 is one flat colour: its frame gates FAIL at cutroom's thresholds, all block
  assert.deepEqual(
    failing(run.cuts[0]?.gates ?? []),
    FLAT_FAILS.map((n) => `${n} block`),
  );
  assert.deepEqual(
    run.harness_calls.map((c) => c.step),
    ['intake', 'review-1', 'review-1', 'review-1-notes', 'review-2'],
  );
  assert.equal(run.cuts[0]?.review?.approve, false);
  assert.equal(run.rounds[0]?.kind, 'notes');
  assert.deepEqual(failing(run.cuts[1]?.gates ?? []), []);
  assert.equal(run.selected?.cut, 2);
  assert.equal(run.approved, true);
});

// #156: the wiring from a template's `field:` line to the gate (frameSetup -> frames.light -> frameGates): a black reel blocks only where the look is light
await test("a template's light field makes a black reel FAIL black_area (block); without one it is information", async () => {
  const gateOf = async (name: string, checks: string) => {
    const originals = path.join(root, `templates-black-${name}`);
    await mkdir(originals);
    await writeFile(path.join(originals, '_base.md'), '# base\n\n## story\nBASE STORY\n');
    await writeFile(path.join(originals, 'alpha.md'), `${ALPHA}\n## checks\n${checks}\n`);
    const { run } = await job([intake, review(true)], { FAKE_ENGINE_BLACK_FRAMES: '1' }, 'heygen', {
      originals,
    });
    return run.cuts[0]?.gates.find((g) => g.name === 'black_area');
  };
  const light = await gateOf('light', 'captions: words\nfield: #f3ead6');
  assert.deepEqual([light?.mode, light?.pass], ['block', false]);
  const dark = await gateOf('dark', 'captions: words\nfield: #0b1030');
  assert.deepEqual([dark?.mode, dark?.pass], ['info', false]);
  const none = await gateOf('none', 'captions: words');
  assert.deepEqual([none?.mode, none?.pass], ['info', false]);
});

await test('a blocking frame FAIL with an approving review is never approved', async () => {
  const { run, dir } = await job([intake, review(true)], { FAKE_ENGINE_FLAT_FRAMES: '1' });
  assert.equal(run.cuts.length, 1);
  assert.equal(run.cuts[0]?.review?.approve, true);
  assert.equal(run.approved, false);
  assert.match(run.selected?.why ?? '', /5 blocking gate FAIL\(s\), .*review approve overruled/);
  assert.match(await readFile(path.join(dir, 'report.md'), 'utf8'), /FAIL frame0 \[block\]/);
});

await test("a template's gate lines set the frame gates (off, info, threshold) and its captions the band", async () => {
  const originals = path.join(root, 'templates-gates');
  await mkdir(originals);
  await writeFile(path.join(originals, '_base.md'), '# base\n\n## story\nBASE STORY\n');
  const checks = [
    'captions: select',
    'gate blank: off',
    'gate flat: info',
    '- gate alive: info',
    'gate frame0: >= 0',
    'gate balance: lower half >= 0, centre 0-1',
  ];
  await writeFile(path.join(originals, 'alpha.md'), `${ALPHA}\n## checks\n${checks.join('\n')}\n`);
  const { run, varDir } = await job(
    [intake, review(true)],
    { FAKE_ENGINE_FLAT_FRAMES: '1' },
    'heygen',
    {
      originals,
    },
  );
  const gates = run.cuts[0]?.gates ?? [];
  const by = (n: string) => gates.find((g) => g.name === n);
  assert.equal(by('blank'), undefined);
  assert.deepEqual(failing(gates), ['flat info', 'alive info']);
  assert.deepEqual(by('frame0'), {
    name: 'frame0',
    value: 0,
    threshold: '>= 0',
    pass: true,
    mode: 'block',
  });
  assert.equal(by('balance')?.threshold, 'lower half >= 0, centre 0-1');
  assert.equal(by('same_view')?.mode, 'block');
  assert.equal(by('same_view')?.threshold, '<= 14 s');
  // only info gates FAIL, so the approve stands
  assert.equal(run.approved, true);
  const setup = (await readEvents(varDir, run.id)).find((e) => e.event === 'gates.setup');
  assert.deepEqual(setup?.data, {
    captions: 'select',
    light: false,
    band: { top: 300, bottom: 430 },
    settings: {
      blank: { mode: 'off' },
      flat: { mode: 'info' },
      alive: { mode: 'info' },
      frame0: { mode: 'block', limits: [0] },
      balance: { mode: 'block', limits: [0, 0, 1] },
    },
  });
});

await test('a bad gate line fails the job before the engine runs', async () => {
  const originals = path.join(root, 'templates-bad-gate');
  await mkdir(originals);
  await writeFile(path.join(originals, '_base.md'), '# base\n\n## story\nBASE STORY\n');
  await writeFile(path.join(originals, 'alpha.md'), `${ALPHA}\n## checks\ngate format: info\n`);
  const { run, dir } = await job([intake], {}, 'heygen', { originals });
  assert.equal(run.status, 'failed');
  assert.match(run.error ?? '', /"gate format: info": no frame gate "format"/);
  assert.equal(run.cuts.length, 0);
  assert.ok(!existsSync(path.join(dir, 'reel-work')));
});

await test('synth music (no fit verdict) fails the music_fit gate, not the job', async () => {
  const { run } = await job([intake, review(true)], { FAKE_ENGINE_SYNTH: '1' });
  assert.equal(run.status, 'done');
  const gate = run.cuts[0]?.gates.find((g) => g.name === 'music_fit');
  assert.ok(gate);
  assert.equal(gate.pass, false);
  assert.equal(gate.value, null);
  assert.equal(run.approved, false);
  assert.ok(run.cuts[0]?.review);
});

await test('a notes round passes checked notes and records what the engine actually changed', async () => {
  const notes: ReviewNotes = {
    lines: { '1': [{ who: 'narrator', text: 'How huge is it?' }] },
    assets: { sun: 'Add a glowing rim.' },
    shots: { '1': 'Start wider.', '2': 'Give the small circle room.' },
  };
  // shot 2's redraw fails the engine's checks three times, so it keeps its old code
  const { run, dir } = await job([intake, answer({ notes }), review(true)], {
    FAKE_ENGINE_KEEP_CODE: '2',
  });
  const file = path.join(dir, 'notes-2.json');
  const raw = await readFile(file);
  assert.equal(raw[0], '{'.charCodeAt(0), 'UTF-8 without BOM');
  assert.deepEqual(JSON.parse(raw.toString('utf8')), {
    ...notes,
    must: ['shot 1', 'shot 2', 'asset sun'],
  });
  const r = run.rounds[0];
  assert.ok(r);
  assert.equal(r.kind, 'notes');
  assert.equal(r.notes_file, file);
  assert.deepEqual(r.changed, { lines: [1], shots: [1], assets: ['sun'] });
  assert.deepEqual(r.unchanged, { lines: [], shots: [2], assets: [] });
  assert.deepEqual(run.cuts[1]?.notes_applied, notes);
  const inv = await invocations(dir);
  assert.equal(inv[1]?.notes, raw.toString('utf8'));
  assert.match(await readFile(path.join(dir, 'report.md'), 'utf8'), /noted but unchanged: shot 2/);
});

const marked = (notes: ReviewNotes, polish: string[] = []): Step =>
  reply({
    approve: false,
    summary: 'Not yet.',
    scores: SCORES,
    notes,
    severity: Object.fromEntries(
      [
        ...Object.keys(notes.shots ?? {}).map((k) => `shot ${k}`),
        ...Object.keys(notes.assets ?? {}).map((k) => `asset ${k}`),
      ].map((k) => [k, polish.includes(k) ? 'polish' : 'must_fix']),
    ),
  });
const NotesFile = z.object({
  shots: z.record(z.string(), z.string()).optional(),
  assets: z.record(z.string(), z.string()).optional(),
  must: z.array(z.string()).optional(),
  simplify: z.record(z.string(), z.record(z.string(), z.string())).optional(),
});
const notesOf = async (dir: string, n: number) =>
  NotesFile.parse(JSON.parse(await readFile(path.join(dir, `notes-${String(n)}.json`), 'utf8')));

await test('a must-fix note gets one fix; the same shot or asset refused again is made simple, and the report counts it (#191)', async () => {
  const wrong = { shots: { '1': 'The Sun is shown cold.', '2': 'A little wider.' }, assets: { sun: 'It has no light.' } }; // prettier-ignore
  const polish = ['shot 2'];
  const { run, varDir, dir } = await job([
    intake,
    marked(wrong, polish),
    marked(wrong, polish),
    marked(wrong, polish),
    review(true),
  ]);
  const first = await notesOf(dir, 2);
  assert.deepEqual(
    first.must,
    ['shot 1', 'asset sun'],
    'the engine may not keep old code for these',
  );
  assert.equal(first.simplify, undefined, 'the first time, both are fixed');
  assert.equal(first.shots?.['2'], undefined, 'a polish note is never sent (D33)');
  const second = await notesOf(dir, 3);
  assert.deepEqual(Object.keys(second.simplify?.['shots'] ?? {}), ['1']);
  assert.deepEqual(Object.keys(second.simplify?.['assets'] ?? {}), ['sun']);
  assert.deepEqual(second.shots, {}, 'a polish note never makes a shot simple, nor rides along');
  assert.deepEqual(second.assets, {});
  // the third review asks for shot 1 and the asset again, simple already, and polishes shot 2: nothing left to buy
  assert.ok(!existsSync(path.join(dir, 'notes-4.json')));
  assert.equal(run.cuts.length, 3);
  assert.match(
    run.loop_end,
    /no valid fix after cut 3 .*1 polish note\(s\) not sent, 2 note\(s\) not usable/,
  );
  assert.deepEqual(run.rounds[1]?.simplified, ['shot 1', 'asset sun']);
  assert.deepEqual(
    run.cuts.map((c) => c.simplified.map((s) => s.what)),
    [[], [], ['shot 1', 'asset sun']],
  );
  const report = await readFile(path.join(dir, 'report.md'), 'utf8');
  assert.match(
    report,
    /## Made simple by code \(selected cut\)\n\n1 simple scene\(s\), 1 simple drawing/,
  );
  assert.match(
    report,
    /- shot 1: two reviews asked for a must-fix change: The Sun is shown cold\./,
  );
  assert.match(report, /made simple: shot 1, asset sun/);
  const events = (await readEvents(varDir, run.id)).map((e) => e.event);
  assert.ok(events.includes('notes.simplified') && events.includes('engine.simplified'));
});

await test('a place of the kit made by code is named in run.json and the report, with the reason (#197)', async () => {
  const { run, dir } = await job([intake, review(true)], { FAKE_ENGINE_PLACES: 'sunset_clouds' });
  assert.deepEqual(run.cuts[0]?.simplified, [{ what: 'place sunset_clouds', why: 'it crashed' }]);
  const report = await readFile(path.join(dir, 'report.md'), 'utf8');
  assert.match(report, /0 simple scene\(s\), 1 simple drawing\(s\), place\(s\) or kit/);
  assert.match(report, /- place sunset_clouds: it crashed/);
});

await test('a different shot refused in the next review is fixed, not made simple (#191)', async () => {
  const { dir } = await job([
    intake,
    marked({ shots: { '1': 'The Sun is shown cold.' } }),
    marked({ shots: { '2': 'The ring has no name.' } }),
    review(true),
  ]);
  const second = await notesOf(dir, 3);
  assert.deepEqual(second.must, ['shot 2']);
  assert.equal(second.simplify, undefined);
  assert.deepEqual(Object.keys(second.shots ?? {}), ['2']);
});

await test('a note on an asset the work plan.json lacks is not passed on', async () => {
  const { run, varDir, dir } = await job(
    [
      intake,
      answer({ notes: { assets: { sun: 'Brighter.' }, shots: { '2': 'Wider.' } } }),
      review(true),
    ],
    { FAKE_ENGINE_WORK_ASSETS: 'moon' },
  );
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'notes-2.json'), 'utf8')), {
    lines: {},
    assets: {},
    shots: { '2': 'Wider.' },
    must: ['shot 2'],
  });
  assert.deepEqual(run.rounds[0]?.ignored_notes, ['asset sun: not in the work plan.json']);
  assert.ok((await readEvents(varDir, run.id)).some((e) => e.event === 'notes.ignored'));
});

await test('a wall clock stepped back during a job leaves its wall time the time it ran (#38)', async (t) => {
  // WSL steps its wall clock back 2-4 s in the first minute after a boot; here it goes back a minute after review 1
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const p0 = performance.now();
  const { run, varDir } = await job([intake, review(true)], {}, 'heygen', {
    log: (line) => {
      if (line.startsWith('review 1:')) t.mock.timers.setTime(Date.now() - 60_000);
    },
  });
  const ran = (performance.now() - p0) / 1000;
  assert.equal(run.status, 'done', run.error ?? '');
  assert.ok(run.totals.wall_s > 0 && run.totals.wall_s <= ran, String(run.totals.wall_s));
  assert.equal((await readRunRecord(varDir, run.id)).totals.wall_s, run.totals.wall_s);
});

// #155: the engine keeps a chart it judged right (chart-ok.json) across template rounds; a review that finds it wrong ends that
const CHART_ERROR =
  'shot 2, 0.1 s: On the chart, LEGS is nearer HIGH than LUNGS is; true: the lungs have the high pressure';
await test("a chart the review found wrong is no longer kept as right: in a template round, with the reviewer's reason for the next plan", async () => {
  const { run, dir } = await job(
    [intake, answer({ notes: NOTES, patch: [LOOK_PATCH], facts: [CHART_ERROR] }), review(true)],
    { FAKE_ENGINE_CHART_OK: '1', FAKE_ENGINE_FAILING_KIT: '1' },
  );
  assert.equal(run.status, 'done');
  assert.equal(run.rounds[0]?.kind, 'template');
  const inv = await invocations(dir);
  assert.ok(!inv[0]?.present.includes('chart-ok.json')); // the first plan makes it
  assert.ok(!inv[1]?.present.includes('chart-ok.json'), 'the template round must not keep it');
  assert.ok(inv[1]?.present.includes('chart-wrong.json'));
  const why = JSON.parse(await readFile(path.join(dir, 'reel-work', 'chart-wrong.json'), 'utf8')) as Record<string, string>; // prettier-ignore
  assert.match(why['2'] ?? '', /LEGS is nearer HIGH than LUNGS is/);
});

await test('a chart note, or a fact error that is not about a chart, in a notes round: the first forgets the chart, the second keeps it', async () => {
  const note = await job([intake, answer({ notes: { charts: { '2': { dot: 'haemoglobin' } } } }), review(true)], { FAKE_ENGINE_CHART_OK: '1' }); // prettier-ignore
  const a = await invocations(note.dir);
  assert.ok(!a[1]?.present.includes('chart-ok.json'), 'a chart note forgets the saved chart');
  assert.ok(a[1]?.present.includes('chart-wrong.json'));
  const other = await job([intake, answer({ facts: ['shot 2, 0.1 s: the Sun is 5 times bigger; true: 109 times'] }), review(true)], { FAKE_ENGINE_CHART_OK: '1' }); // prettier-ignore
  const b = await invocations(other.dir);
  assert.ok(b[1]?.present.includes('chart-ok.json'), 'a fact error about something else keeps it');
  assert.ok(!b[1]?.present.includes('chart-wrong.json'));
  // a chart error for another shot than the saved chart's leaves it
  const elsewhere = await job([intake, answer({ facts: [CHART_ERROR.replace('shot 2', 'shot 1')] }), review(true)], { FAKE_ENGINE_CHART_OK: '1' }); // prettier-ignore
  assert.ok((await invocations(elsewhere.dir))[1]?.present.includes('chart-ok.json'));
});

await test('a template round deletes the invalidated checkpoints and passes no notes', async () => {
  // round 1 notes; the frame gates fail again in cut 2, whose review has only a polish note and a look patch: round 2 is a
  // template round (dropping round 1's changes); cut 3 approved
  const { run, varDir, dir } = await job(
    [
      intake,
      answer({ notes: NOTES }),
      reply({
        approve: false,
        summary: 'Still one flat colour.',
        scores: SCORES,
        notes: NOTES,
        severity: { 'shot 2': 'polish' },
        template_patch: [LOOK_PATCH],
      }),
      review(true),
    ],
    { FAKE_ENGINE_FLAT_FRAMES: '1,2' },
  );
  assert.equal(run.status, 'done');
  assert.deepEqual(
    run.rounds.map((r) => r.kind),
    ['notes', 'template'],
  );
  const r = run.rounds[1];
  assert.ok(r);
  assert.equal(r.patch?.k, 1);
  assert.equal(r.patch.from, 'plan.json');
  for (const f of [
    'plan.json',
    'kit.js',
    'asset_sun.js',
    'asset_sun.preview',
    'shot_1.js',
    'shot_2.js',
  ]) {
    assert.ok(r.patch.deleted.includes(f), f);
  }
  for (const f of ['facts.json', 'spine.json', 'script.json', 'music.json', 'reference.txt']) {
    assert.ok(!r.patch.deleted.includes(f), f);
  }
  assert.deepEqual(r.drops_rounds, [1]);
  assert.deepEqual(r.ignored_notes, ['shot 2: skipped by the template round']);
  assert.equal(r.notes_file, null);
  assert.ok(!existsSync(path.join(dir, 'notes-3.json')));

  // the engine's third invocation: cut 3, no notes, and the deleted checkpoints were gone when it started
  const inv = (await invocations(dir))[2];
  assert.ok(inv);
  assert.equal(argOf(inv.argv, '--cut'), '3');
  assert.ok(!inv.argv.includes('--apply-notes'));
  for (const f of ['plan.json', 'kit.js', 'asset_sun.js', 'shot_1.js', 'shot_2.js']) {
    assert.ok(!inv.present.includes(f), f);
  }
  for (const f of ['facts.json', 'spine.json', 'script.json', 'music.json', 'reference.txt']) {
    assert.ok(inv.present.includes(f), f);
  }

  // the working copy is patched and marked; the original is not touched
  const working = path.join(varDir, 'templates');
  const patched = await readFile(path.join(working, 'alpha.md'), 'utf8');
  assert.match(patched, /## look\nALPHA LOOK\n- Keep every label inside the frame\.\n/);
  assert.equal(await readFile(path.join(originalsDir, 'alpha.md'), 'utf8'), ALPHA);
  assert.equal((await readManifest(working))['alpha.md']?.patched, true);
  const [, cut2, cut3] = run.cuts;
  assert.ok(cut2 && cut3);
  assert.equal(cut3.template_sha, sha(patched));
  assert.notEqual(cut3.template_sha, cut2.template_sha);
  assert.deepEqual(cut3.patch_applied, [LOOK_PATCH]);
  assert.equal(cut3.notes_applied, null);

  // the history entry gets the next cut's gates and scores once that cut is reviewed
  const entry = HistoryEntry.parse(
    JSON.parse(await readFile(path.join(working, 'history', 'alpha', '1.json'), 'utf8')),
  );
  assert.equal(entry.job, run.id);
  assert.equal(entry.cut, 2);
  assert.equal(entry.round, 2);
  assert.equal(entry.next?.cut, 3);
  assert.deepEqual(entry.next.scores, SCORES);
  // cut 3 (approved) ranks better than cut 2, which asked for the patch: it stays
  assert.equal(r.patch.kept, true);
  assert.equal(entry.reverted, false);
  const names = (await readEvents(varDir, run.id)).map((e) => e.event);
  for (const e of ['patch.applied', 'patch.drops_notes', 'notes.skipped', 'patch.graded']) {
    assert.ok(names.includes(e), e);
  }
});

await test('an invalid patch is logged and changes nothing; and no note speaks of the frame gates, so the loop ends', async () => {
  // the frame gates fail in cuts 1 and 2: cut 2's patch is checked and refused, and its polish note does not speak of
  // what the gates measure, so it is no repair (D33)
  const bad: TemplatePatch = { ...LOOK_PATCH, text: 'Draw the Sun twice as large.' };
  const { run, varDir } = await job(
    [
      intake,
      answer(),
      reply({
        approve: false,
        summary: 'Still one flat colour.',
        scores: SCORES,
        notes: NOTES,
        severity: { 'shot 2': 'polish' },
        template_patch: [bad],
      }),
    ],
    { FAKE_ENGINE_FLAT_FRAMES: '1,2' },
  );
  assert.equal(run.cuts.length, 2);
  assert.equal(run.rounds.length, 1);
  assert.match(run.loop_end, /no repair for the blocking gate FAIL .*balance/);
  const working = path.join(varDir, 'templates');
  assert.equal(await readFile(path.join(working, 'alpha.md'), 'utf8'), ALPHA);
  assert.ok(!existsSync(path.join(working, 'history')));
  const rejected = (await readEvents(varDir, run.id)).filter((e) => e.event === 'patch.rejected');
  assert.equal(rejected.length, 1);
  assert.match(JSON.stringify(rejected[0]?.data), /content words of the request/);
  assert.equal(run.approved, false);
});

await test('an invalid patch and no notes is no valid fix: the loop stops', async () => {
  const bad: TemplatePatch = { ...LOOK_PATCH, section: 'checks' };
  const { run } = await job([
    intake,
    answer({ notes: {}, patch: [bad], facts: ['the reel says x; true: y'] }),
  ]);
  assert.equal(run.cuts.length, 1);
  assert.match(
    run.loop_end,
    /no valid fix after cut 1 \(1 patch\(es\) rejected, 1 note\(s\) not usable\)/,
  );
});

await test('a patch whose next cut is not better is reverted when the job ends; its later cuts keep it', async () => {
  // the frame gates fail in cuts 1 to 3. Cut 2 (sum 24, no note) asks for a look patch for them; cut 3, made with it,
  // scores 20; a notes round makes cut 4 from cut 3's checkpoints, which were built with the patch
  const { run, varDir, dir } = await job(
    [
      intake,
      answer(),
      answer({ scores: sum(24), notes: {}, patch: [LOOK_PATCH] }),
      answer({ scores: sum(20) }),
      review(true),
    ],
    { FAKE_ENGINE_FLAT_FRAMES: '1,2,3' },
  );
  assert.equal(run.cuts.length, 4);
  const r = run.rounds[1];
  assert.equal(r?.kind, 'template');
  assert.equal(r.patch?.kept, false);
  assert.equal(r.patch.reverted, true);
  assert.equal(run.rounds[2]?.kind, 'notes');
  // cut 4 was made with the patched text its checkpoints came from, and says so
  const [, , cut3, cut4] = run.cuts;
  assert.notEqual(cut3?.template_sha, sha(ALPHA));
  assert.equal(cut4?.template_sha, cut3?.template_sha);
  const working = path.join(varDir, 'templates');
  assert.equal(await readFile(path.join(working, 'alpha.md'), 'utf8'), ALPHA);
  assert.deepEqual((await readManifest(working))['alpha.md'], {
    source_sha256: sha(ALPHA),
    working_sha256: sha(ALPHA),
    patched: false,
  });
  const entry = HistoryEntry.parse(
    JSON.parse(await readFile(path.join(working, 'history', 'alpha', '1.json'), 'utf8')),
  );
  assert.equal(entry.reverted, true);
  assert.equal(entry.next?.cut, 3);
  const events = await readEvents(varDir, run.id);
  const names = events.map((e) => e.event);
  assert.ok(
    names.indexOf('patch.reverted') > names.lastIndexOf('review.done'),
    'after the last cut',
  );
  const ev = events.find((e) => e.event === 'patch.reverted');
  assert.deepEqual(ev?.data, { k: 1, round: 2, why: 'cut 3 was not better than cut 2' });
  assert.match(
    await readFile(path.join(dir, 'report.md'), 'utf8'),
    /patch reverted: the next cut was not better/,
  );
});

await test('a patch whose next cut is never reviewed (the job fails) is reverted too', async () => {
  const { run, varDir, dir } = await job(
    [intake, answer({ scores: sum(24), patch: [LOOK_PATCH] })],
    { FAKE_ENGINE_CRASH: 'always', FAKE_ENGINE_CRASH_CUT: '2', FAKE_ENGINE_FAILING_KIT: '1' },
  );
  assert.equal(run.status, 'failed');
  assert.equal(run.cuts.length, 1);
  assert.equal(run.rounds[0]?.patch?.kept, null);
  assert.equal(run.rounds[0].patch.reverted, true);
  assert.equal(await readFile(path.join(varDir, 'templates', 'alpha.md'), 'utf8'), ALPHA);
  assert.match(
    await readFile(path.join(dir, 'report.md'), 'utf8'),
    /patch reverted: the next cut was never reviewed/,
  );
});

await test('no patch for a template the intake rated "partial": a patch may not widen it', async () => {
  const partial = reply({
    template: 'alpha',
    fit: 'partial',
    reason: 'alpha can carry it with a compromise',
    subject: 'the Sun, a star',
    subject_kind: 'data',
    covers: 'ALPHA ABOUT',
    excludes: '',
    audience: 'curious adults',
    goal: 'show the size',
    tone: 'wondering',
    seconds: 45,
  });
  const { run, varDir } = await job([partial, answer({ patch: [LOOK_PATCH] }), review(true)]);
  const r = run.rounds[0];
  assert.equal(r?.kind, 'notes');
  assert.equal(r.patch, null);
  assert.match(
    r.rejected_patches[0]?.reason ?? '',
    /the intake fit is "partial": a patch may not widen what the template is for/,
  );
  assert.equal(await readFile(path.join(varDir, 'templates', 'alpha.md'), 'utf8'), ALPHA);
});

await test('a look patch with a story patch: the look patch alone is applied and the writer is not re-rolled', async () => {
  const story: TemplatePatch = {
    section: 'story',
    op: 'append',
    text: 'Name one number per shot.',
    reason: 'scripts crowd numbers on any topic',
  };
  const { run, dir } = await job([intake, answer({ patch: [story, LOOK_PATCH] }), review(true)], {
    FAKE_ENGINE_FAILING_KIT: '1',
  });
  const r = run.rounds[0];
  assert.equal(r?.kind, 'template');
  assert.equal(r.patch?.from, 'plan.json');
  assert.deepEqual(run.cuts[1]?.patch_applied, [LOOK_PATCH]);
  assert.deepEqual(
    r.rejected_patches.map((p) => [p.patch.section, p.reason]),
    [
      [
        'story',
        'a look/shots patch must not re-roll the writer: the story patch waits for a round of its own',
      ],
    ],
  );
  const present = (await invocations(dir))[1]?.present ?? [];
  for (const f of ['facts.json', 'spine.json', 'script.json']) assert.ok(present.includes(f), f);
});

await test('a cut with a fact error never beats a correct cut (the Venus cut 1 vs cut 4 shape)', async () => {
  // cut 1 is right (sum 17); cut 4 inverted the central fact but scored 18
  const { run, dir } = await job([
    intake,
    answer({ scores: sum(17) }),
    answer({ scores: sum(16) }),
    answer({
      scores: sum(16),
      facts: ['shot 1, 0-4 s: "a day shorter than its year"; true: longer'],
    }),
    answer({
      scores: sum(18),
      facts: ['shot 1, 0-4 s: "a day shorter than its year"; true: longer'],
    }),
  ]);
  assert.equal(run.cuts.length, 4);
  assert.deepEqual(
    run.cuts.map((c) => c.gates.filter((g) => g.mode === 'block' && !g.pass).length),
    [0, 0, 0, 0],
  );
  assert.equal(run.selected?.cut, 1);
  assert.match(
    run.selected.why,
    /0 fact error\(s\), 0 blocking gate FAIL\(s\), 1 must-fix note\(s\), score sum 17/,
  );
  const report = await readFile(path.join(dir, 'report.md'), 'utf8');
  assert.match(report, /\| 4 \| alpha \| [^|]+ \| 18\/30 \| 0 \| 1 \| no \|/);
});

await test('an approve with a fact error is not approved', async () => {
  // naming no shot the work plan.json has, and sharing no words with one: no shot to copy it to (#113)
  const facts = ['"a hundred Earths"; true: 109'];
  // the re-ask approves again, with the error still listed and no notes: no valid fix
  const { run } = await job([intake, answer({ approve: true, facts })]);
  assert.equal(run.cuts[0]?.review?.approve, true);
  assert.deepEqual(
    run.harness_calls.map((c) => c.step),
    ['intake', 'review-1', 'review-1'],
  );
  assert.equal(run.approved, false);
  assert.match(run.loop_end, /no valid fix after cut 1/);
});

await test('a fact error alone starts a notes round and its true value reaches that shot (#113)', async () => {
  const fact = 'shot 2, 0.2 s: "a hundred Earths"; true: 109';
  const { run, dir } = await job([
    intake,
    answer({ approve: false, facts: [fact], notes: {} }),
    review(true),
  ]);
  const sent = JSON.parse(await readFile(path.join(dir, 'notes-2.json'), 'utf8')) as ReviewNotes;
  assert.deepEqual(Object.keys(sent.shots ?? {}), ['2']);
  assert.match(sent.shots?.['2'] ?? '', /the value is 109/);
  assert.equal(run.rounds[0]?.kind, 'notes');
});

await test('shipped_failing counts a failing shot carried forward unchanged (the Sun cuts 2-4 shape), until the second round makes it simple (#191)', async () => {
  // shot 2 ships failing in cut 1; cut 2 notes another shot, cut 3's redraw of shot 2 fails and keeps its code
  const { run } = await job(
    [
      intake,
      answer({ notes: { shots: { '1': 'Start wider.' } } }),
      answer({ notes: { shots: { '2': 'Give the small circle room.' } } }),
      answer({ notes: { shots: { '1': 'Start wider still.' } } }),
      answer(),
    ],
    { FAKE_ENGINE_FAILING_SHOT: '1', FAKE_ENGINE_KEEP_CODE: '2' },
  );
  assert.equal(run.cuts.length, 4);
  const shipped = run.cuts.map((c) => c.gates.find((g) => g.name === 'shipped_failing'));
  assert.deepEqual(
    shipped.map((g) => [g?.pass, g?.value]),
    [
      [false, 'shot2'],
      [false, 'shot2 (from cut 1)'],
      [true, 'none'],
      [true, 'none'],
    ],
  );
  assert.deepEqual(
    run.cuts.map((c) => c.shipped_failing.map((s) => `${s.step}@${String(s.cut)}`)),
    [['shot2@1'], ['shot2@1'], [], []],
  );
  // only cut 1's engine log names it
  assert.deepEqual(
    run.cuts.map((c) => c.engine_rejections.some((r) => r.startsWith('shipped failing:'))),
    [true, false, false, false],
  );
  assert.deepEqual(run.rounds[1]?.simplified, ['shot 2']);
});

await test('a kit that ships failing ends the loop after one cut: no note can change it, so no later cut could be approved (#201)', async () => {
  const { run } = await job([intake, answer()], { FAKE_ENGINE_FAILING_KIT: '1' });
  assert.equal(run.status, 'done');
  assert.equal(run.cuts.length, 1);
  assert.equal(run.approved, false);
  assert.deepEqual(run.rounds, []);
  assert.match(run.loop_end, /the kit ships failing and no note can change it.*mostly flat fill/);
});

await test('a kit that ships failing still gets a template round, which draws it again (#201)', async () => {
  const { run } = await job([intake, answer({ patch: [LOOK_PATCH] }), review(true)], {
    FAKE_ENGINE_FAILING_KIT: '1',
  });
  assert.equal(run.rounds[0]?.kind, 'template');
  assert.equal(run.cuts.length, 2);
});

await test('a carried failing shot is dropped once a cut says its kept code passes against its new lines', async () => {
  // shot 2 ships failing in cut 1; the round changes its lines, and the engine revalidates the unchanged code against them and
  // says it passes (asset_reel.mjs makeShot recheck)
  const { run } = await job(
    [
      intake,
      answer({ notes: { lines: { '2': [{ who: 'narrator', text: 'It is very big.' }] } } }),
      review(true),
    ],
    { FAKE_ENGINE_FAILING_SHOT: '1', FAKE_ENGINE_KEEP_CODE: '2', FAKE_ENGINE_LINES_KEPT: '2' },
  );
  assert.deepEqual(
    run.cuts.map((c) => c.shipped_failing.map((s) => `${s.step}@${String(s.cut)}`)),
    [['shot2@1'], []],
  );
  assert.deepEqual(
    run.cuts.map((c) => c.gates.find((g) => g.name === 'shipped_failing')?.pass),
    [false, true],
  );
});

await test('an empty or null wrong_template or fact error is no verdict: no intake round, the patch still applies', async () => {
  // M3 sends empty fields instead of leaving them out ("template_patch": [] in 16 of 18 real reviews)
  for (const [wrongTemplate, factErrors] of [
    ['', ['']],
    ['  ', ['  ']],
    [null, null],
  ] as const) {
    const { run, varDir, dir } = await job(
      [
        intake,
        reply({
          approve: false,
          summary: 'Labels clip.',
          scores: SCORES,
          notes: NOTES,
          template_patch: [LOOK_PATCH],
          wrong_template: wrongTemplate,
          fact_errors: factErrors,
        }),
        review(true),
      ],
      { FAKE_ENGINE_FAILING_KIT: '1' },
    );
    const what = JSON.stringify(wrongTemplate);
    assert.equal(run.status, 'done', run.error ?? '');
    assert.deepEqual(
      run.harness_calls.map((c) => c.step),
      ['intake', 'review-1', 'review-1-notes', 'review-2'],
      what,
    );
    assert.equal(run.rounds[0]?.kind, 'template', what);
    assert.equal(run.cuts[0]?.review?.wrong_template, undefined, what);
    assert.deepEqual(run.cuts[0]?.review?.fact_errors, factErrors === null ? undefined : [], what);
    const names = (await readEvents(varDir, run.id)).map((e) => e.event);
    assert.ok(!names.includes('intake.again') && !names.includes('intake.not_again'), what);
    assert.ok(!(await readFile(path.join(dir, 'report.md'), 'utf8')).includes('wrong template'));
    assert.equal(run.approved, true, what);
  }
});

await test('a wrong_template verdict re-runs intake once without that template, and the next cut starts over', async () => {
  const originals = path.join(root, 'templates-two');
  await mkdir(originals);
  await writeFile(path.join(originals, '_base.md'), '# base\n\n## story\nBASE STORY\n');
  await writeFile(path.join(originals, 'alpha.md'), ALPHA);
  await writeFile(
    path.join(originals, 'beta.md'),
    '# beta\n\n## about\nBETA ABOUT\n\n## look\nB\n',
  );
  const beta = reply({
    template: 'beta',
    fit: 'good',
    reason: 'beta draws it',
    subject: 'the Sun, a star',
    subject_kind: 'data',
    covers: 'BETA ABOUT',
    excludes: '',
    audience: 'curious teens',
    goal: 'see how big it is',
    tone: 'calm',
    seconds: 40,
  });
  const wrong = 'alpha draws only flat maps';
  const { run, varDir, dir } = await job(
    [
      intake,
      answer({ wrongTemplate: wrong, patch: [LOOK_PATCH] }),
      beta,
      answer({ wrongTemplate: 'beta is wrong too' }),
      review(true),
    ],
    {},
    'heygen',
    { originals },
  );
  assert.equal(run.status, 'done', run.error ?? '');
  assert.deepEqual(
    run.harness_calls.map((c) => c.step),
    ['intake', 'review-1', 'review-1-notes', 'reintake', 'review-2', 'review-2-notes', 'review-3'],
  );
  assert.deepEqual(
    run.rounds.map((r) => [r.kind, r.intake?.template ?? null]),
    [
      ['intake', 'beta'],
      ['notes', null],
    ],
  );
  assert.deepEqual(
    run.cuts.map((c) => c.template),
    ['alpha', 'beta', 'beta'],
  );
  assert.equal(run.intake?.template, 'alpha', 'run.json keeps the first intake');
  // the review's patch was for the template it found wrong
  assert.match(run.rounds[0]?.rejected_patches[0]?.reason ?? '', /found the template wrong/);
  assert.equal(await readFile(path.join(varDir, 'templates', 'alpha.md'), 'utf8'), ALPHA);
  assert.match(await readFile(path.join(dir, 'brief.txt'), 'utf8'), /Audience: curious teens/);

  const inv = await invocations(dir);
  assert.equal(argOf(inv[1]?.argv ?? [], '--template'), 'beta');
  assert.equal(argOf(inv[1]?.argv ?? [], '--seconds'), '40');
  assert.ok(!(inv[1]?.argv ?? []).includes('--apply-notes'));
  for (const f of ['facts.json', 'spine.json', 'plan.json', 'shot_1.js']) {
    assert.ok(!(inv[1]?.present ?? []).includes(f), f);
  }
  assert.ok(inv[1]?.present.includes('reference.txt'));

  const events = await readEvents(varDir, run.id);
  assert.ok(events.some((e) => e.event === 'intake.again'));
  assert.ok(events.some((e) => e.event === 'intake.not_again'));
  assert.equal(events.filter((e) => e.event === 'gates.setup').length, 2);
  const report = await readFile(path.join(dir, 'report.md'), 'utf8');
  assert.match(report, /- wrong template alpha \(review of cut 1\): alpha draws only flat maps/);
  assert.match(report, /round 1 -> cut 2: intake; intake again: template beta, fit good/);
  const line = IndexLine.parse(
    JSON.parse((await readFile(path.join(varDir, 'runs', 'index.jsonl'), 'utf8')).trim()),
  );
  assert.equal(line.template, 'beta');
});

await test('a voice_pitch FAIL switches the voice in the next round, and later cuts keep it', async () => {
  const { run, dir } = await job([intake, review(false), review(false), review(true)], {
    FAKE_ENGINE_LOW_PITCH: 'heygen',
  });
  assert.equal(run.cuts[0]?.gates.find((g) => g.name === 'voice_pitch')?.pass, false);
  const [round] = run.rounds;
  assert.ok(round);
  assert.equal(round.kind, 'notes');
  assert.deepEqual(round.voice, { from: 'heygen', to: 'minimax' });
  const argv = (await invocations(dir))[1]?.argv ?? [];
  assert.equal(argOf(argv, '--voice-model'), 'minimax');
  assert.ok(argv.includes('--apply-notes'));
  const [sw] = run.voice_switches;
  assert.equal(run.voice_switches.length, 1);
  assert.ok(sw);
  assert.equal(sw.cut, 2);
  assert.match(sw.reason, /voice_pitch FAIL on cut 1 \(3\.1 st/);
  assert.deepEqual(
    run.cuts.map((c) => c.voice_model.split(' ')[0]),
    ['heygen', 'minimax', 'minimax'],
  );
  assert.equal(run.rounds[1]?.voice, null);
  assert.equal(run.approved, true);
});

await test('a model left behind by a voice_pitch switch is not ruled out: a refused switch falls back to it', async () => {
  const { run, varDir } = await job(
    [intake, ...[1, 2, 3, 4].map((n) => answer({ notes: asked(n) }))],
    {
      FAKE_ENGINE_LOW_PITCH: 'heygen',
      FAKE_ENGINE_REFUSE: 'minimax',
    },
  );
  assert.equal(run.status, 'done', run.error ?? '');
  assert.equal(run.error, null);
  assert.equal(run.cuts.length, MAX_FIX_ROUNDS + 1);
  assert.ok(run.cuts.every((c) => c.voice_model.startsWith('heygen ')));
  assert.deepEqual(
    run.voice_switches.map((s) => [s.cut, s.from, s.to]),
    [
      [2, 'heygen', 'minimax'],
      [2, 'minimax', 'heygen'],
    ],
  );
  assert.match(run.voice_switches[1]?.reason ?? '', /HTTP 402/);
  // minimax is ruled out and heygen tried: the later pitch FAILs have no model to switch to
  assert.deepEqual(
    run.rounds.map((r) => r.voice),
    [{ from: 'heygen', to: 'minimax' }, null, null],
  );
  assert.ok((await readEvents(varDir, run.id)).some((e) => e.event === 'voice.none_left'));
});

await test('a voice_pitch FAIL with no untried model and no other fix stops the loop', async () => {
  const { run } = await job([intake, review(true)], { FAKE_ENGINE_LOW_PITCH: 'heygen' }, 'heygen');
  assert.equal(run.status, 'done');
  assert.equal(run.cuts.length, 1);
  assert.deepEqual(run.rounds, []);
  assert.equal(run.approved, false);
  assert.match(
    run.loop_end,
    /no valid fix after cut 1 \(no patch, no notes, no repair for the blocking gate FAIL voice_pitch\)/,
  );
});

await test('a voice_pitch FAIL with no other fix still makes a voice round', async () => {
  // approve, re-asked, approve again with no notes: only the voice can change
  const { run, dir } = await job([intake, review(true)], { FAKE_ENGINE_LOW_PITCH: 'heygen' });
  assert.equal(run.rounds[0]?.kind, 'voice');
  const argv = (await invocations(dir))[1]?.argv ?? [];
  assert.equal(argOf(argv, '--voice-model'), 'minimax');
  assert.ok(!argv.includes('--apply-notes'));
  assert.equal(run.cuts.length, 2);
  assert.equal(run.approved, true);
});

await test('an engine that crashes twice gives a failed job with a report', async () => {
  const { run, varDir, dir } = await job([intake], { FAKE_ENGINE_CRASH: 'always' });
  assert.equal(run.status, 'failed');
  assert.match(run.error ?? '', /twice/);
  assert.equal(run.selected, null);
  assert.ok(near(run.totals.usd, 0.84 + usdOf(run)));
  assert.equal((await readJob(varDir, run.id)).status, 'failed');
  const report = await readFile(path.join(dir, 'report.md'), 'utf8');
  assert.match(report, /job failed: engine exited with code 1 twice/);
  assert.equal(
    (await readFile(path.join(varDir, 'runs', 'index.jsonl'), 'utf8')).trim().split('\n').length,
    1,
  );
  assert.ok((await readEvents(varDir, run.id)).some((e) => e.event === 'job.error'));
});

await test('an engine crash mid-loop gives a failed job whose report covers the cuts so far', async () => {
  const { run, varDir, dir } = await job([intake, review(false)], {
    FAKE_ENGINE_CRASH: 'always',
    FAKE_ENGINE_CRASH_CUT: '3',
  });
  assert.equal(run.status, 'failed');
  assert.match(run.error ?? '', /twice/);
  assert.equal((await readJob(varDir, run.id)).status, 'failed');
  assert.equal(run.cuts.length, 2);
  assert.equal(run.rounds.length, 2);
  assert.equal(run.selected?.cut, 2);
  assert.match(run.loop_end, /stopped by an error after 2 cut/);
  // two written cuts plus the two crashed invocations of cut 3 (0.42 each, from their calls.json)
  assert.ok(near(run.totals.usd, 0.01 + 0.01 + 0.84 + usdOf(run)));
  const report = await readFile(path.join(dir, 'report.md'), 'utf8');
  assert.match(report, /job failed: engine exited with code 1 twice/);
  assert.match(report, /^\| 1 \|/m);
  assert.match(report, /^\| 2 \|/m);
  assert.doesNotMatch(report, /^\| 3 \|/m);
  assert.equal((await readRunRecord(varDir, run.id)).cuts.length, 2);
});

await test("a cut that fails before its first model call does not re-count the last cut's calls", async () => {
  const { run, dir } = await job([intake, review(false)], {
    FAKE_ENGINE_CRASH: 'always',
    FAKE_ENGINE_CRASH_CUT: '2',
    FAKE_ENGINE_CRASH_EARLY: '1',
  });
  assert.equal(run.status, 'failed');
  assert.equal(run.cuts.length, 1);
  assert.ok(near(run.totals.usd, 0.01 + usdOf(run)), String(run.totals.usd));
  assert.ok(!(await invocations(dir))[1]?.present.includes('calls.json'));
  assert.ok(existsSync(path.join(dir, 'calls-1.json')));
  assert.ok(!existsSync(path.join(dir, 'calls-2-1.json')));
});

await test('a refused first voice falls back to the second', async () => {
  const { run, varDir, dir } = await job([intake, review(true)], { FAKE_ENGINE_REFUSE: 'heygen' });
  assert.equal(run.status, 'done');
  assert.match(run.cuts[0]?.voice_model ?? '', /^minimax \(fake\/minimax\)$/);
  const sw = run.voice_switches[0];
  assert.equal(run.voice_switches.length, 1);
  assert.ok(sw);
  assert.equal(sw.from, 'heygen');
  assert.equal(sw.to, 'minimax');
  assert.match(sw.reason, /HTTP 402/);
  // The refused invocation paid for its steps before the voice was refused: that cost and time stay on the cut.
  const cut = run.cuts[0];
  assert.ok(cut);
  assert.ok(near(cut.engine_cost['earlier attempts']?.usd ?? 0, 0.42));
  assert.equal(cut.engine_cost['earlier attempts']?.tokens_in, 1_000_000);
  assert.ok(cut.wall_s > 2);
  assert.ok(near(run.totals.usd, 0.42 + 0.01 + usdOf(run)));
  assert.ok(existsSync(path.join(dir, 'calls-1-1.json')));
  assert.doesNotMatch(await readFile(path.join(dir, 'report.md'), 'utf8'), /engine rejection:/);
  const events = (await readEvents(varDir, run.id)).map((e) => e.event);
  const start = events.indexOf('engine.start');
  assert.deepEqual(events.slice(start, start + 4), [
    'engine.start',
    'voice.refused',
    'voice.switch',
    'engine.start',
  ]);
  assert.match(await readFile(path.join(dir, 'report.md'), 'utf8'), /heygen -> minimax/);
});

await test('a model that vanished (HTTP 404, a free tier that ended) is skipped and the next voice runs', async () => {
  const { run } = await job([intake, review(true)], {
    FAKE_ENGINE_REFUSE: 'heygen',
    FAKE_ENGINE_REFUSE_STATUS: '404',
  });
  assert.equal(run.status, 'done');
  assert.match(run.cuts[0]?.voice_model ?? '', /^minimax /);
  assert.equal(run.voice_switches.length, 1);
  assert.match(run.voice_switches[0]?.reason ?? '', /HTTP 404/);
});

await test('every voice refused fails the job and lists each refusal', async () => {
  const { run } = await job([intake], { FAKE_ENGINE_REFUSE: 'heygen,minimax' });
  assert.equal(run.status, 'failed');
  assert.match(run.error ?? '', /heygen \(HTTP 402/);
  assert.match(run.error ?? '', /minimax \(HTTP 402/);
  assert.equal(run.voice_switches.length, 1);
});

await test('sync at job start: a conflict is logged in events, run.json and the report', async () => {
  const originals = path.join(root, 'templates-sync');
  await mkdir(originals);
  await writeFile(path.join(originals, '_base.md'), '# base\n\n## story\nBASE STORY\n');
  await writeFile(path.join(originals, 'alpha.md'), ALPHA);
  const varDir = path.join(root, 'var-sync');
  const first = await job([intake, review(true)], {}, 'heygen', { varDir, originals });
  assert.deepEqual(first.run.sync_conflicts, []);
  // both changed: the original by a developer, the working copy outside the harness
  await writeFile(path.join(originals, 'alpha.md'), `${ALPHA}\n## shots\n- New original.\n`);
  const working = path.join(varDir, 'templates', 'alpha.md');
  await writeFile(working, `${ALPHA}\n## shots\n- Edited copy.\n`);
  const second = await job([intake, review(true)], {}, 'heygen', { varDir, originals });
  assert.equal(second.run.sync_conflicts.length, 1);
  assert.match(second.run.sync_conflicts[0] ?? '', /^alpha\.md: original changed/);
  assert.match(await readFile(working, 'utf8'), /Edited copy/);
  assert.equal(second.run.cuts[0]?.template_sha, sha(await readFile(working)));
  assert.match(
    await readFile(path.join(second.dir, 'report.md'), 'utf8'),
    /sync conflict: alpha\.md/,
  );
  assert.ok((await readEvents(varDir, second.run.id)).some((e) => e.event === 'sync.conflict'));
});

await test('cutroom make runs a job from the command line', async () => {
  const varDir = path.join(root, 'var-cli');
  const envFile = path.join(root, 'cli.env');
  await writeFile(envFile, 'MINIMAX_API_KEY=test-key\n');
  const fake = await startFakeMiniMax([
    reply({
      template: 'kurzgesagt',
      fit: 'good',
      reason: 'fits',
      subject: 'the Sun, a star',
      subject_kind: 'data',
      covers: 'sizes, distances, numbers and life stories of things in space',
      excludes: '',
      audience: 'a',
      goal: 'g',
      tone: 't',
      seconds: 45,
    }),
    review(true),
  ]);
  try {
    const child = spawn(
      process.execPath,
      ['src/cli.ts', 'make', 'how big is the Sun', '--template', 'kurzgesagt'],
      {
        env: {
          ...process.env,
          CUTROOM_ENV_FILE: envFile,
          CUTROOM_VAR: varDir,
          CUTROOM_ENGINE: fakeEngine,
          CUTROOM_VOICE_MODELS: 'heygen',
          CUTROOM_MINIMAX_URL: fake.url,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    );
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d: string) => (out += d));
    child.stderr.on('data', (d: string) => (err += d));
    const code = await new Promise<number | null>((resolve) => child.once('close', resolve));
    assert.equal(code, 0, err);
    const folder = /run folder: (.+)/.exec(out)?.[1]?.trim();
    assert.ok(folder, out);
    assert.match(out, /report: .*report\.md/);
    assert.ok(existsSync(path.join(folder, 'report.md')));
    assert.equal((await readFile(path.join(folder, 'job.json'), 'utf8')).includes('"done"'), true);
    // the CLI syncs the repo's originals into <var>/templates and the engine reads them there
    assert.ok(existsSync(path.join(varDir, 'templates', 'kurzgesagt.md')));
  } finally {
    await fake.close();
  }
});

await test('make without a request exits 2', () => {
  const r = spawnSync(process.execPath, ['src/cli.ts', 'make'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
});

const CALLER_FACTS = [
  { id: 'claim-1', text: 'The Sun is a star.' },
  { id: 'claim.2', text: "The Sun's diameter is about 109 times Earth's." },
  { id: 'a:3', text: 'Light from the Sun takes about 8 minutes to reach Earth.' },
];

await test('facts from the caller go to the engine by file, with the research flag; run.json keeps them', async () => {
  const request: JobRequest = {
    request: 'how big is the Sun',
    facts: CALLER_FACTS,
    research: false,
  };
  const { run, dir } = await job([intake, review(true)], {}, 'heygen,minimax', { request });
  const factsFile = path.join(dir, 'facts.json');
  const [first] = await invocations(dir);
  assert.equal(argOf(first?.argv ?? [], '--facts-file'), factsFile);
  assert.ok(
    !(first?.argv ?? []).some((a) => a.includes('claim-1') || a.includes('109')),
    'no fact on the command line',
  );
  assert.deepEqual(JSON.parse(await readFile(factsFile, 'utf8')), {
    research: false,
    facts: CALLER_FACTS,
  });
  const saved = await readRunRecord(path.dirname(path.dirname(dir)), run.id);
  assert.deepEqual(saved.request.facts, CALLER_FACTS);
  assert.equal(saved.request.research, false);
});

await test('no facts: no --facts-file and no facts.json (the engine researches as before)', async () => {
  const { dir } = await job([intake, review(true)]);
  const [first] = await invocations(dir);
  assert.ok(!(first?.argv ?? []).includes('--facts-file'));
  assert.equal(existsSync(path.join(dir, 'facts.json')), false);
});

await test('max_seconds caps the intake length and adds the length gate', async () => {
  const { run, dir } = await job([intake, review(true)], {}, 'heygen,minimax', {
    request: { request: 'how big is the Sun', max_seconds: 40 },
  });
  assert.equal(run.intake?.seconds, 40, 'the intake said 45');
  const [first] = await invocations(dir);
  assert.equal(argOf(first?.argv ?? [], '--seconds'), '40');
  const length = run.cuts[0]?.gates.find((g) => g.name === 'length');
  assert.equal(length?.pass, true);
  assert.equal(length.mode, 'block');
  assert.equal(length.threshold, '<= 40 s');
  const plain = await job([intake, review(true)]);
  assert.ok(!plain.run.cuts[0]?.gates.some((g) => g.name === 'length'));
});

await test('the length gate compares the larger of the mp4 duration and film_s with max_seconds', async () => {
  const varDir = path.join(root, 'var-length');
  const runDirectory = path.join(varDir, 'runs', 'j');
  await mkdir(runDirectory, { recursive: true });
  const briefFile = path.join(runDirectory, 'brief.txt');
  await writeFile(briefFile, 'x');
  const r = await runCut({
    config: { varDir, engineEntry: fakeEngine },
    runDir: runDirectory,
    briefFile,
    template: 'alpha',
    seconds: 45,
    cut: 1,
    voiceModel: 'heygen',
  });
  assert.equal(r.kind, 'cut');
  const lengthOf = async (cut: typeof r, max: number) =>
    (await basicGates(cut, [], max)).find((g) => g.name === 'length');
  assert.equal(
    (await basicGates(r)).some((g) => g.name === 'length'),
    false,
  );
  const short = await lengthOf(r, 60);
  assert.equal(short?.pass, true);
  assert.equal(short.mode, 'block');
  // film_s over the cap fails although the file is short
  assert.equal((await lengthOf({ ...r, filmS: 61 }, 60))?.pass, false);
  // a 61 s file fails although film_s says 45 s
  const long = spawnSync(
    'ffmpeg',
    [
      ...['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=1080x1920:r=30:d=61'],
      ...['-f', 'lavfi', '-i', 'sine=frequency=440:d=61', '-shortest', '-c:v', 'libx264'],
      ...['-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', r.reelPath],
    ],
    { encoding: 'utf8' },
  );
  assert.equal(long.status, 0, long.stderr);
  const over = await lengthOf({ ...r, filmS: 45 }, 60);
  assert.equal(over?.pass, false);
  assert.match(gateValue(over.value), /^61\.\d\d s \(file 61\.\d\d s, film 45\.00 s\)$/);
  assert.equal((await lengthOf({ ...r, filmS: 45 }, 61.5))?.pass, true);
  await writeFile(r.reelPath, 'not a video');
  const unreadable = await lengthOf(r, 60);
  assert.equal(unreadable?.pass, false);
  assert.match(gateValue(unreadable.value), /^unreadable: /);
});

await test('a cut over max_seconds never ranks before one within it, whatever its other gates and scores', () => {
  const gate = (name: string, pass: boolean) => ({
    name,
    value: 0,
    threshold: 0,
    pass,
    mode: 'block' as const,
  });
  const cut = (n: number, gates: ReturnType<typeof gate>[]) =>
    CutRecord.parse({
      n,
      dir: `reel-v${String(n)}`,
      template: 'alpha',
      template_sha: 'x',
      voice_model: 'heygen',
      film_s: 50,
      wall_s: 1,
      engine_cost: {},
      gates,
      review: null,
      notes_applied: null,
      patch_applied: null,
      engine_rejections: [],
      credits: '',
    });
  const within = cut(1, [
    gate('length', true),
    gate('voice_pitch', false),
    gate('music_fit', false),
  ]);
  const over = cut(2, [gate('length', false)]);
  assert.equal(bestCut([within, over])?.n, 1, 'two other FAILs still beat the length FAIL');
  assert.equal(bestCut([over, within])?.n, 1);
  const none = cut(3, [gate('voice_pitch', false), gate('music_fit', false)]);
  assert.equal(bestCut([none, over])?.n, 3, 'no length gate counts as within');
});

await test('an OpenRouter model is priced from the table, named in run.json and report.md, and reaches the engine (#135)', async () => {
  const { run, dir, varDir } = await job([intake, review(true)], {}, 'heygen,minimax', {
    llmEnv: {
      CUTROOM_LLM_MODEL: 'deepseek/deepseek-v4.1-flash-1017',
      CUTROOM_LLM_PROVIDER: 'deepseek',
    },
  });
  assert.equal(run.status, 'done');
  assert.deepEqual(run.llm, { model: 'deepseek/deepseek-v4.1-flash-1017', provider: 'deepseek' });
  assert.ok(run.harness_calls.length > 0);
  for (const c of run.harness_calls)
    assert.ok(near(c.usd, (1000 * 0.15 + 100 * 0.6) / 1e6), c.step);
  const saved = await readRunRecord(varDir, run.id);
  assert.equal(saved.llm?.model, 'deepseek/deepseek-v4.1-flash-1017');
  assert.match(
    await readFile(path.join(dir, 'report.md'), 'utf8'),
    /Model: deepseek\/deepseek-v4\.1-flash-1017 \(provider deepseek\)\./,
  );
  const first = (await invocations(dir))[0];
  assert.deepEqual(first?.llm, {
    model: 'deepseek/deepseek-v4.1-flash-1017',
    provider: 'deepseek',
  });
});

await test('the default model is MiniMax-M3 in run.json and in the engine environment (#135)', async () => {
  const { run, dir } = await job([intake, review(true)]);
  assert.deepEqual(run.llm, { model: 'MiniMax-M3', provider: null });
  assert.match(await readFile(path.join(dir, 'report.md'), 'utf8'), /Model: MiniMax-M3\./);
  assert.deepEqual((await invocations(dir))[0]?.llm, { model: 'MiniMax-M3', provider: '' });
});

await test('an original marked retired counts even when sync keeps an unmarked working copy (#136)', async () => {
  const originals = path.join(root, 'templates-retired');
  await mkdir(originals);
  await writeFile(path.join(originals, '_base.md'), '# base\n\n## story\nBASE STORY\n');
  await writeFile(path.join(originals, 'alpha.md'), ALPHA);
  await writeFile(
    path.join(originals, 'beta.md'),
    '# beta\n\n## about\nBETA ABOUT\n\n## look\nB\n\n## checks\nretired: yes\n',
  );
  // a working copy with no manifest record: the sync keeps it and only reports a conflict
  const varDir = path.join(root, 'var-retired');
  await mkdir(path.join(varDir, 'templates'), { recursive: true });
  await writeFile(
    path.join(varDir, 'templates', 'beta.md'),
    '# beta\n\n## about\nBETA ABOUT\n\n## look\nOLD\n',
  );
  const { run } = await job(
    [intake, answer({ wrongTemplate: 'alpha draws only flat maps' })],
    {},
    'heygen',
    { originals, varDir },
  );
  assert.equal(run.intake?.template, 'alpha');
  assert.equal(run.status, 'failed');
  assert.match(run.error ?? '', /every template is retired/);
});

// Job 6 (20261213-141647): the review twice sent template_patch entries without "reason" and the job died after cut 1 (#129).
const NO_REASON_ENTRY = {
  section: 'look',
  op: 'append',
  text: 'Keep every label inside the frame.',
};
const BROKEN_ENTRY = { section: 'look', op: 'append', text: '' };
const rawAnswer = (approve: boolean, patch: unknown[]): Step =>
  reply({
    approve,
    summary: approve ? 'Ready.' : 'Labels clip.',
    scores: SCORES,
    notes: approve ? {} : NOTES,
    template_patch: patch,
  });

await test("job 6's error shape (patches with no reason, twice) goes on to a fix round instead of ending the job (#129)", async () => {
  const bad = rawAnswer(false, [NO_REASON_ENTRY, { ...NO_REASON_ENTRY, section: 'motion' }]);
  const { run } = await job([intake, bad, review(true)], { FAKE_ENGINE_FAILING_KIT: '1' });
  assert.equal(run.status, 'done', run.error ?? '');
  assert.deepEqual(
    run.harness_calls.map((c) => c.step),
    ['intake', 'review-1', 'review-1-notes', 'review-2'],
    'no second ask: a missing reason is not a flaw',
  );
  assert.equal(run.cuts[0]?.review?.template_patch?.[0]?.reason, 'no reason given');
  assert.equal(run.rounds[0]?.kind, 'template');
  assert.equal(run.approved, true);
});

await test('patch entries that cannot be used are recorded at once and the fix round goes on with the notes (#129)', async () => {
  const bad = rawAnswer(false, [BROKEN_ENTRY]);
  const { run, varDir } = await job([intake, bad, review(true)]);
  assert.equal(run.status, 'done', run.error ?? '');
  assert.deepEqual(
    run.harness_calls.map((c) => c.step),
    ['intake', 'review-1', 'review-1-notes', 'review-2'],
  );
  assert.equal(run.cuts[0]?.review?.unusable_patches?.length, 1);
  assert.equal(run.cuts[0].review.template_patch?.length, 0);
  assert.equal(run.rounds[0]?.kind, 'notes');
  assert.equal(run.selected?.cut, 2);
  const names = (await readEvents(varDir, run.id)).map((e) => e.event);
  assert.ok(names.includes('review.patch_unusable'));
});

await test('an approve with only unusable patch entries is approved, and the record still names them (#129, D30)', async () => {
  const bad = rawAnswer(true, [BROKEN_ENTRY]);
  const { run, varDir } = await job([intake, bad]);
  assert.equal(run.status, 'done', run.error ?? '');
  assert.equal(run.cuts[0]?.review?.approve, true);
  assert.deepEqual(run.cuts[0].review.unusable_patches?.length, 1);
  assert.equal(run.approved, true);
  assert.match(run.loop_end, /^cut 1 approved/);
  const names = (await readEvents(varDir, run.id)).map((e) => e.event);
  assert.ok(names.includes('review.patch_unusable'));
});

// D33 (#209): 15 of 30 passes; small and medium flaws pass without a paid round; only blockers reach the engine.
const graded = (
  scores: ReviewScores,
  notes: ReviewNotes,
  severity: Record<string, 'must_fix' | 'polish'>,
  extra: Record<string, unknown> = {},
): Step =>
  reply({ approve: false, summary: 'Rough but clear.', scores, notes, severity, ...extra });
const checked = (checks: { key: string; verdict: string; frames_show?: string }[]): Step =>
  reply({
    checks: checks.map((c) => ({ frames_show: c.frames_show ?? 'what the frames show', ...c })),
  });
const FIFTEEN: ReviewScores = { hook: 2, clarity: 3, visual: 2, pacing: 3, audio: 2, fit: 3 };
const steps = (run: RunRecord): string[] => run.harness_calls.map((c) => c.step);

await test('D33: 2+3+2+3+2+3 = 15 with clean gates, the model saying no and a minor overlap is approved on cut 1, with no further call', async () => {
  const { run, dir } = await job([
    intake,
    graded(
      FIFTEEN,
      { shots: { '2': 'The tag slightly overlaps the edge of the small circle.' } },
      { 'shot 2': 'polish' },
    ),
  ]);
  assert.equal(run.approved, true);
  assert.equal(run.cuts[0]?.review?.approve, false, 'the model said no; code decides');
  assert.equal(run.cuts.length, 1);
  assert.deepEqual(run.rounds, []);
  assert.deepEqual(steps(run), ['intake', 'review-1'], 'no note check, no re-ask, no rewrite');
  assert.equal((await invocations(dir)).length, 1, 'one engine run');
  assert.ok(!existsSync(path.join(dir, 'notes-2.json')));
  assert.match(run.loop_end, /^cut 1 approved \(score 15\/30 passes 15; no blocker\)/);
  const report = await readFile(path.join(dir, 'report.md'), 'utf8');
  assert.match(report, /- Score: 15\/30, passes at 15: yes\./);
  assert.match(report, /- Reviewer blockers: none\./);
  assert.match(report, /- Measured gates \(code, independent of the review\): no blocking FAIL\./);
});

await test('D33: exactly 15 with a jarring jump cut, a repeated pose and a partly hidden secondary label passes at once: no notes, patch, rewrite or rerender', async () => {
  const { run, dir, varDir } = await job([
    intake,
    graded(
      FIFTEEN,
      {
        shots: {
          '1': '0.9 s: a jarring jump cut into the shot; ease it in.',
          '2': '1.2 s: the side tag "mantle" is partly hidden behind the core; move it up.',
        },
        assets: { sun: 'The same pose is reused in every shot; add a second pose.' },
      },
      { 'shot 1': 'polish', 'shot 2': 'polish', 'asset sun': 'polish' },
      { template_patch: [LOOK_PATCH] },
    ),
  ]);
  assert.equal(run.approved, true);
  assert.equal(run.cuts.length, 1);
  assert.deepEqual(steps(run), ['intake', 'review-1'], 'no line check, no note check');
  assert.equal((await invocations(dir)).length, 1);
  assert.ok(!existsSync(path.join(dir, 'notes-2.json')));
  assert.equal(await readFile(path.join(varDir, 'templates', 'alpha.md'), 'utf8'), ALPHA);
});

await test('D33: 16 with a medium flaw marked must_fix, then verified small at full size, is approved; its word "unreadable" cannot block again', async () => {
  const { run, dir } = await job(
    [
      intake,
      graded(
        sum(16),
        { shots: { '2': '1.4 s: the small tag "corona" is unreadable at this size.' } },
        { 'shot 2': 'must_fix' },
      ),
    ],
    {},
    'heygen,minimax',
    {
      noteCheck: checked([
        {
          key: 'shot 2',
          verdict: 'small',
          frames_show: 'a small secondary tag; the answer board reads clearly',
        },
      ]),
    },
  );
  assert.equal(run.approved, true);
  const review = run.cuts[0]?.review;
  assert.equal(review?.severity?.['shot 2'], 'polish');
  assert.ok(review.softened_notes !== undefined && 'shot 2' in review.softened_notes);
  assert.deepEqual(steps(run), ['intake', 'review-1', 'review-1-notes']);
  assert.equal(run.cuts.length, 1);
  assert.equal((await invocations(dir)).length, 1);
});

await test('D33: the sole answer confirmed unreadable blocks even when mislabelled polish; one simple fix, then a clean 15 stops at once', async () => {
  const { run, dir } = await job(
    [
      intake,
      graded(
        sum(24),
        {
          shots: {
            '2': '2.0 s: the answer board "109 Earths" is unreadable behind the Sun; move the board into the clear sky above.',
            '1': 'The opening could be punchier.',
          },
        },
        { 'shot 2': 'polish', 'shot 1': 'polish' },
      ),
      graded(FIFTEEN, {}, {}),
    ],
    {},
    'heygen,minimax',
    { noteCheck: checked([{ key: 'shot 2', verdict: 'true' }]) },
  );
  assert.deepEqual(
    run.cuts.map((c) => c.n),
    [1, 2],
  );
  const notes = JSON.parse(await readFile(path.join(dir, 'notes-2.json'), 'utf8')) as {
    shots: Record<string, string>;
  };
  assert.deepEqual(Object.keys(notes.shots), ['2'], 'only the blocker reaches the engine');
  assert.deepEqual(run.rounds[0]?.ignored_notes, [
    'shot 1: polish, not sent (it does not block the cut)',
  ]);
  assert.equal(run.approved, true);
  assert.equal(run.selected?.cut, 2, 'the later passing 15 beats the earlier 24 that was broken');
  assert.match(run.loop_end, /^cut 2 approved \(score 15\/30 passes 15/);
  assert.deepEqual(steps(run), ['intake', 'review-1', 'review-1-notes', 'review-2']);
});

await test('D33: 14 and 14.99 are never approved, even when the model says yes; with nothing to repair the job stops with that reason', async () => {
  const fractions: ReviewScores = {
    hook: 2.5,
    clarity: 2.5,
    visual: 2.5,
    pacing: 2.5,
    audio: 2.5,
    fit: 2.49,
  };
  for (const scores of [sum(14), fractions]) {
    const { run, dir } = await job([
      intake,
      reply({
        approve: true,
        summary: 'Fine.',
        scores,
        notes: { shots: { '1': 'A bigger title.' } },
        severity: { 'shot 1': 'polish' },
        template_patch: [LOOK_PATCH],
      }),
    ]);
    const s = JSON.stringify(scores);
    assert.equal(run.approved, false, s);
    assert.equal(run.cuts.length, 1, s);
    assert.deepEqual(run.rounds, [], s);
    assert.deepEqual(
      steps(run),
      ['intake', 'review-1'],
      'no cosmetic retry, no re-ask for a score',
    );
    assert.equal((await invocations(dir)).length, 1, s);
    assert.match(
      run.loop_end,
      /no valid fix after cut 1 \(score 14(\.99)?\/30 is below 15 and nothing that blocks can be repaired: 1 patch\(es\) rejected, 1 polish note\(s\) not sent, no blocking note\)/,
      s,
    );
    assert.match(
      run.selected?.why ?? '',
      /not approved: score 14(\.99)?\/30 is below 15; no blocker/,
    );
  }
});

await test('D33: one serious error with small and medium requests and an optional patch: only the serious correction reaches the engine', async () => {
  const { run, dir, varDir } = await job([
    intake,
    graded(
      sum(21),
      {
        shots: {
          '1': '0.5-2.0 s: the valve opens while the line says it closes; show it open, then closed.',
          '2': 'The ring could be thicker.',
        },
        assets: { sun: 'Add surface texture.' },
      },
      { 'shot 1': 'must_fix', 'shot 2': 'polish', 'asset sun': 'polish' },
      { template_patch: [LOOK_PATCH] },
    ),
    review(true),
  ]);
  const r = run.rounds[0];
  assert.equal(r?.kind, 'notes');
  assert.equal(r.patch, null);
  assert.match(r.rejected_patches[0]?.reason ?? '', /only for a blocker that came back/);
  const notes = JSON.parse(await readFile(path.join(dir, 'notes-2.json'), 'utf8')) as Record<
    string,
    Record<string, unknown>
  >;
  assert.deepEqual(Object.keys(notes['shots'] ?? {}), ['1']);
  assert.deepEqual(notes['assets'], {});
  assert.deepEqual(notes['lines'], {});
  assert.ok(!existsSync(path.join(varDir, 'templates', 'history')), 'no template reroll');
  assert.deepEqual(steps(run), ['intake', 'review-1', 'review-1-notes', 'review-2']);
  assert.equal(run.cuts.length, 2);
  assert.equal(run.approved, true);
});

await test('D33: a failing shot with only a polish note gets the real gate repair; the cosmetic text stays out of the notes file', async () => {
  const { run, dir } = await job(
    [
      intake,
      graded(
        sum(20),
        { shots: { '2': 'The ring could be a little thicker.' } },
        { 'shot 2': 'polish' },
      ),
      review(true),
    ],
    { FAKE_ENGINE_FAILING_SHOT: '1' },
  );
  const notes = JSON.parse(await readFile(path.join(dir, 'notes-2.json'), 'utf8')) as {
    shots: Record<string, string>;
  };
  assert.match(notes.shots['2'] ?? '', /still fails a blocking check/);
  assert.doesNotMatch(notes.shots['2'] ?? '', /thicker/);
  assert.equal(run.cuts.length, 2);
  assert.equal(run.approved, true);
});

await test('D33: a 30 with a blocking gate FAIL is not approved; a template patch alone earns no cut', async () => {
  const perfect = sum(30);
  const { run } = await job(
    [
      intake,
      reply({
        approve: false,
        summary: 'Great.',
        scores: perfect,
        notes: {},
        template_patch: [LOOK_PATCH],
      }),
    ],
    { FAKE_ENGINE_SYNTH: '1' },
  );
  assert.equal(run.approved, false);
  assert.equal(run.cuts.length, 1, 'no notes and a patch for a blocker that did not come back');
  assert.match(
    run.loop_end,
    /no valid fix after cut 1 \(1 patch\(es\) rejected, no notes, no repair for the blocking gate FAIL music_fit\)/,
  );
  assert.match(run.selected?.why ?? '', /score 30\/30 passes 15; blocking gate FAIL: music_fit/);
});

const FLAT_FIX =
  '0-1 s: the frame is one flat blue colour with nothing drawn; draw the Sun in the centre.';

await test('D33: a blocking frame gate FAIL keeps its only repair: a polish note, or a must-fix note the check called small, is sent for it', async () => {
  for (const [label, severity, check] of [
    ['polish', 'polish', undefined],
    [
      'softened',
      'must_fix',
      checked([
        { key: 'shot 1', verdict: 'small', frames_show: 'flat blue, the line still says it' },
      ]),
    ],
  ] as const) {
    const { run, dir } = await job(
      [intake, graded(sum(23), { shots: { '1': FLAT_FIX } }, { 'shot 1': severity }), review(true)],
      { FAKE_ENGINE_FLAT_FRAMES: '1' },
      'heygen,minimax',
      check === undefined ? {} : { noteCheck: check },
    );
    const notes = JSON.parse(await readFile(path.join(dir, 'notes-2.json'), 'utf8')) as {
      shots: Record<string, string>;
    };
    assert.equal(notes.shots['1'], FLAT_FIX, label);
    assert.match(
      run.rounds[0]?.gate_repair[0] ?? '',
      /^shot 1: sent as the repair of the blocking gate FAIL .*flat/,
      label,
    );
    assert.equal(run.cuts.length, 2, label);
    assert.equal(run.approved, true, label);
  }
});

await test('D33: a blocking gate FAIL with no note to repair it stops and names the gate', async () => {
  const { run } = await job([intake, graded(sum(23), {}, {})], { FAKE_ENGINE_FLAT_FRAMES: '1' });
  assert.equal(run.cuts.length, 1);
  assert.match(
    run.loop_end,
    /no valid fix after cut 1 \(no patch, no notes, no repair for the blocking gate FAIL .*flat/,
  );
});

await test('D33: a gate that failed twice gets a patch only of a section that can change it, and only when no blocking note waits', async () => {
  const SOUND_PATCH: TemplatePatch = {
    section: 'sound',
    op: 'append',
    text: 'Pick a calm track with a clear beat.',
    reason: 'the music never fits',
  };
  // music_fit fails in cuts 1 and 2: a look patch cannot change it; a sound patch can (sent alone: §5.3 keeps a writer
  // patch out of a round with a look patch)
  const MISSING = '0.4 s: the answer board is missing; draw the board with "109".';
  const look = await job(
    [
      intake,
      graded(sum(23), { shots: { '2': MISSING } }, { 'shot 2': 'must_fix' }),
      graded(sum(23), {}, {}, { template_patch: [LOOK_PATCH] }),
    ],
    { FAKE_ENGINE_SYNTH: '1,2' },
  );
  assert.equal(look.run.cuts.length, 2);
  assert.match(
    look.run.loop_end,
    /no valid fix after cut 2 \(1 patch\(es\) rejected, no notes, no repair for the blocking gate FAIL music_fit\)/,
  );
  const lookRound = await readEvents(look.varDir, look.run.id);
  assert.ok(
    lookRound.some(
      (e) =>
        e.event === 'patch.rejected' &&
        /music_fit failed in cut 1 too, which a patch of the look section cannot change/.test(
          JSON.stringify(e.data),
        ),
    ),
  );
  const sound = await job(
    [
      intake,
      graded(sum(23), { shots: { '2': MISSING } }, { 'shot 2': 'must_fix' }),
      graded(sum(23), {}, {}, { template_patch: [SOUND_PATCH] }),
      review(true),
    ],
    { FAKE_ENGINE_SYNTH: '1,2' },
  );
  assert.equal(sound.run.rounds[1]?.kind, 'template');
  assert.deepEqual(sound.run.cuts[2]?.patch_applied, [SOUND_PATCH]);
  // the same patch while a must-fix note waits: the notes go first, and the patch waits
  const waits = await job(
    [
      intake,
      graded(
        sum(23),
        { shots: { '2': '0.4 s: the answer board is missing; draw the board with "109".' } },
        { 'shot 2': 'must_fix' },
      ),
      graded(
        sum(23),
        { shots: { '1': '0.2 s: the Sun is missing; draw it.' } },
        { 'shot 1': 'must_fix' },
        { template_patch: [SOUND_PATCH] },
      ),
      review(true),
    ],
    { FAKE_ENGINE_SYNTH: '1,2' },
  );
  assert.equal(waits.run.rounds[1]?.kind, 'notes');
  assert.match(
    waits.run.rounds[1].rejected_patches[0]?.reason ?? '',
    /this round has a local fix to send first/,
  );
  assert.deepEqual(Object.keys((await notesOf(waits.dir, 3)).shots ?? {}), ['1']);
});

await test('D33: a patch held back for a local fix is applied when that fix comes to nothing (the shot is simple already)', async () => {
  // music_fit fails in cuts 1 to 3; reviews 1 to 3 say shot 1 must change, so round 2 makes it simple (D31); review 3
  // adds a sound patch: the note has nothing left to send, so the patch is round 3's fix
  const SOUND: TemplatePatch = {
    section: 'sound',
    op: 'append',
    text: 'Pick a calm track with a clear beat.',
    reason: 'the music never fits',
  };
  const missing = (patch: boolean): Step =>
    graded(
      sum(23),
      { shots: { '1': '0.2 s: the Sun is missing; draw it in the centre.' } },
      { 'shot 1': 'must_fix' },
      patch ? { template_patch: [SOUND] } : {},
    );
  const { run } = await job([intake, missing(false), missing(false), missing(true), review(true)], {
    FAKE_ENGINE_SYNTH: '1,2,3',
  });
  assert.deepEqual(
    run.rounds.map((r) => r.kind),
    ['notes', 'notes', 'template'],
  );
  assert.deepEqual(run.rounds[1]?.simplified, ['shot 1']);
  assert.deepEqual(run.cuts[3]?.patch_applied, [SOUND]);
  assert.deepEqual(run.rounds[2]?.rejected_patches, []);
  assert.equal(run.cuts.length, 4);
  assert.equal(run.approved, true);
});

await test('D33: a patch section is read as the patch code reads it ("Look" is the look section)', async () => {
  const { run } = await job(
    [
      intake,
      graded(sum(23), { shots: { '1': FLAT_FIX } }, { 'shot 1': 'polish' }),
      graded(sum(23), {}, {}, { template_patch: [{ ...LOOK_PATCH, section: 'Look' }] }),
      review(true),
    ],
    { FAKE_ENGINE_FLAT_FRAMES: '1,2' },
  );
  assert.deepEqual(
    run.rounds.map((r) => r.kind),
    ['notes', 'template'],
  );
});

await test('D33: a frame gate the notes could not move: the loop stops and names it, or a fitting patch is applied at once', async () => {
  const shot = (k: string, patch: boolean): Step =>
    graded(
      sum(23),
      {
        shots: {
          [k]: `0-1 s: shot ${k} is one flat colour with nothing drawn; draw the Sun in the centre.`,
        },
      },
      { [`shot ${k}`]: 'must_fix' },
      patch ? { template_patch: [LOOK_PATCH] } : {},
    );
  const stops = await job([intake, shot('1', false), shot('2', false)], {
    FAKE_ENGINE_FLAT_FRAMES: '1,2',
  });
  assert.equal(stops.run.cuts.length, 2, 'no third cut for notes that cannot move the gate');
  assert.match(
    stops.run.loop_end,
    /no valid fix after cut 2 \(the blocking gate .*balance .*measured the same after the notes round that made this cut/,
  );
  // the same with a look patch: a must-fix note waits behind it no more, the patch is applied in round 2
  const patched = await job([intake, shot('1', false), shot('2', true), review(true)], {
    FAKE_ENGINE_FLAT_FRAMES: '1,2',
  });
  assert.deepEqual(
    patched.run.rounds.map((r) => r.kind),
    ['notes', 'template'],
  );
  assert.equal(patched.run.approved, true);
});

await test('D33: a frame gate repair takes the polish notes that speak of what it measures, not a cosmetic one', async () => {
  const { run, dir } = await job(
    [
      intake,
      graded(
        sum(23),
        { shots: { '1': FLAT_FIX, '2': 'Use a warmer colour for the title.' } },
        { 'shot 1': 'polish', 'shot 2': 'polish' },
      ),
      review(true),
    ],
    { FAKE_ENGINE_FLAT_FRAMES: '1' },
  );
  const notes = JSON.parse(await readFile(path.join(dir, 'notes-2.json'), 'utf8')) as {
    shots: Record<string, string>;
  };
  assert.deepEqual(Object.keys(notes.shots), ['1']);
  assert.deepEqual(run.rounds[0]?.ignored_notes, [
    'shot 2: polish, not sent (it does not block the cut)',
  ]);
  assert.equal(run.approved, true);
});

await test('D33: a frame gate is not called stuck after a round that redrew only for something else', async () => {
  // round 1 sends only a fact error to shot 1; review 2 writes the first note aimed at the gates: it is sent
  const { run, dir } = await job(
    [
      intake,
      graded(
        sum(23),
        {},
        {},
        { fact_errors: ['shot 1, 0.5 s: the Sun is 50 Earths wide; true: 109 Earths wide'] },
      ),
      graded(
        sum(23),
        {
          shots: {
            '2': 'for the balance and flat gates: the frame is one flat colour; draw the Sun in the lower half.',
          },
        },
        { 'shot 2': 'must_fix' },
      ),
      review(true),
    ],
    { FAKE_ENGINE_FLAT_FRAMES: '1,2' },
  );
  assert.equal(run.cuts.length, 3);
  assert.match((await notesOf(dir, 3)).shots?.['2'] ?? '', /for the balance and flat gates/);
  assert.equal(run.approved, true);
});

await test('D33: words code adds to a sent note ("still fails a blocking check") do not make a frame gate stuck', async () => {
  // round 1 sends only code's shipped_failing note for shot 2; review 2 writes the first note aimed at the alive gate
  const { run, dir } = await job(
    [
      intake,
      graded(sum(23), {}, {}),
      graded(
        sum(23),
        { shots: { '1': 'for the alive gate: the Sun never moves; animate it.' } },
        { 'shot 1': 'must_fix' },
      ),
      review(true),
    ],
    { FAKE_ENGINE_FLAT_FRAMES: '1,2', FAKE_ENGINE_FAILING_SHOT: '1' },
  );
  assert.match((await notesOf(dir, 2)).shots?.['2'] ?? '', /still fails a blocking check/);
  assert.equal(run.cuts.length, 3);
  assert.match((await notesOf(dir, 3)).shots?.['1'] ?? '', /for the alive gate/);
  assert.equal(run.approved, true);
});

await test('D33: an unsent polish note that names a gate does not make it stuck', async () => {
  // review 1: must-fix on shot 1 (not about the gates), polish on shot 2 naming flat; shot 2 ships failing, so code sends
  // its own note to shot 2 and the polish words are not sent. Review 2 writes the first note aimed at the gates, on shot 2 (made simple, D31)
  const { run, dir } = await job(
    [
      intake,
      graded(
        sum(23),
        {
          shots: {
            '1': '0.2 s: the label covers the Sun; put the label under it.',
            '2': 'The frame is one flat colour; add a little detail.',
          },
        },
        { 'shot 1': 'must_fix', 'shot 2': 'polish' },
      ),
      graded(
        sum(23),
        {
          shots: {
            '2': 'for the flat gate: the frame is one flat colour; draw the Sun large in the centre.',
          },
        },
        { 'shot 2': 'must_fix' },
      ),
      review(true),
    ],
    { FAKE_ENGINE_FLAT_FRAMES: '1,2', FAKE_ENGINE_FAILING_SHOT: '1' },
  );
  assert.match((await notesOf(dir, 2)).shots?.['2'] ?? '', /still fails a blocking check/);
  assert.equal(run.cuts.length, 3);
  // shot 2 got a blocking note in round 1 (code's) and a must-fix again: the gate's repair goes out as its simple version
  assert.deepEqual(run.rounds[1]?.simplified, ['shot 2']);
  assert.doesNotMatch(run.loop_end, /measured the same/);
  assert.equal(run.approved, true);
});

const RENDER = { configEnv: { CUTROOM_APPROVAL: 'render' } };

await test('D34 render: a playable cut is approved whatever the review says, after one cut and no fix round', async () => {
  // the frame gates FAIL, the score is 10, shot 1 must change and a fact is wrong: D33 would refuse it on every count
  const { run } = await job(
    [
      intake,
      graded(
        sum(10),
        { shots: { '1': FLAT_FIX } },
        { 'shot 1': 'must_fix' },
        { fact_errors: ['shot 1, 0.5 s: the Sun is 50 Earths wide; true: 109 Earths wide'] },
      ),
    ],
    { FAKE_ENGINE_FLAT_FRAMES: '1' },
    undefined,
    RENDER,
  );
  assert.equal(run.cuts.length, 1);
  assert.equal(run.rounds.length, 0);
  assert.equal(run.approved, true);
  assert.equal(run.cuts[0]?.approval, 'render');
  assert.match(
    run.loop_end,
    /^cut 1 approved \(rendered playable: format passes \(CUTROOM_APPROVAL=render, D34\); by the review rule: score 10\/30 is below 15; review: 1 fact error\(s\); must-fix: shot 1; blocking gate FAIL: /,
  );
  const d = decide(CutRecord.parse(run.cuts[0]));
  // the review's findings are still reported
  assert.deepEqual(d.ai, ['1 fact error(s)', 'must-fix: shot 1']);
  assert.ok(d.gates.length > 0);
});

await test('D34 render: a job whose review call failed is not approved, though its cut plays', async () => {
  const { run } = await job(
    [intake, { kind: 'http', status: 400, body: '{"error":"bad request"}' }],
    {},
    undefined,
    RENDER,
  );
  assert.equal(run.status, 'failed');
  assert.equal(run.cuts.length, 1);
  assert.equal(run.cuts[0]?.review, null);
  assert.equal(run.approved, false);
});

await test('D34 render: a cut that is not playable is not approved and the loop goes on as before', async () => {
  const { run } = await job(
    [
      intake,
      graded(
        sum(23),
        { shots: { '1': '0.2 s: the Sun is missing; draw it in the centre.' } },
        { 'shot 1': 'must_fix' },
      ),
      review(false),
    ],
    { FAKE_ENGINE_NO_AUDIO: '1' },
    undefined,
    RENDER,
  );
  const format = run.cuts[0]?.gates.find((g) => g.name === 'format');
  assert.ok(format !== undefined);
  assert.equal(format.pass, false);
  assert.match(gateValue(format.value), /no audio/);
  assert.equal(run.cuts.length, 2);
  assert.equal(run.rounds[0]?.kind, 'notes');
  assert.equal(run.selected?.cut, 2);
  assert.equal(run.approved, true);
  assert.match(run.loop_end, /^cut 2 approved \(rendered playable/);
});

await test('D34 review (the default): the same cut as the render test is refused and repaired', async () => {
  const { run } = await job(
    [intake, graded(sum(10), { shots: { '1': FLAT_FIX } }, { 'shot 1': 'must_fix' }), review(true)],
    { FAKE_ENGINE_FLAT_FRAMES: '1' },
  );
  assert.equal(run.cuts[0]?.approval, 'review');
  assert.equal(run.cuts.length, 2);
  assert.match(run.loop_end, /^cut 2 approved \(score /);
});
