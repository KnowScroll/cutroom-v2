import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { numbersNotInSource } from '../engine/writer.mjs';
import type { Config, VoiceModelKey } from './config.ts';
import {
  EngineCrashError,
  EngineLockedError,
  parseOutputs,
  runCut,
  type CutResult,
  type RunCutOptions,
  type Spent,
  type StillsResult,
  type VoiceRefused,
} from './engine.ts';
import { basicGates, shippedFailing } from './gates/basic.ts';
import {
  FRAME_GATES,
  frameGates,
  frameSetup,
  measureFrames,
  readShots,
  type FrameGateName,
  type FrameSetup,
} from './gates/frames.ts';
import { researchOf } from './contract.ts';
import { runIntake } from './intake.ts';
import type { M3Request, M3Result } from './minimax.ts';
import {
  appendEvent,
  appendIndex,
  blockingFails,
  claimJob,
  createJob,
  decide,
  factErrors,
  gateValue,
  intakeOf,
  isApproved,
  mustFixNotes,
  noteText,
  PASS_SCORE,
  readJob,
  runDir,
  scoreSum,
  scoreText,
  setJobStage,
  setJobStatus,
  writeReport,
  writeRunRecord,
  type CutRecord,
  type FixRound,
  type HarnessCall,
  type Intake,
  type Job,
  type JobRequest,
  type NoteTargets,
  type Review,
  type ReviewNotes,
  type RunRecord,
  type TemplatePatch,
  type VoiceSwitch,
  type Gate,
} from './record.ts';
import { checkReviewLines } from './linecheck.ts';
import { pidAlive } from './proc.ts';
import { reviewCut } from './review.ts';
import { readLoop, writeLoop, type LoopState } from './loop.ts';
import {
  PATCHABLE_SECTIONS,
  RERUN_FROM,
  applyPatches,
  findAppliedPatch,
  invalidateCheckpoints,
  recordNextCut,
  revertPatch,
  syncTemplates,
  type PatchResult,
  type PatchableSection,
  type RejectedPatch,
} from './templates.ts';

const repoRoot = path.resolve(import.meta.dirname, '..');

/** D20: the first cut plus at most this many fix rounds (at most 4 cuts per job). */
export const MAX_FIX_ROUNDS = 3;

export interface JobOptions {
  config: Config;
  request: JobRequest;
  m3: (req: M3Request) => Promise<M3Result>;
  /** The template originals, synced into `<var>/templates` at job start (design §5.2). Default `<repo>/templates`. */
  originalsDir?: string;
  /** An existing job folder (queued, or running when a restart resumes it) instead of a new one; `request` is its request. */
  jobId?: string;
  /** Extra environment for the engine process. */
  engineEnv?: Readonly<Record<string, string>>;
  /** Milliseconds between tries while another process holds the engine lock (default 2000). */
  lockPollMs?: number;
  /** One line per step for the person watching the CLI. */
  log?: (line: string) => void;
}

/** What `make --stills` returns when the run stopped at its stills: the job is `waiting` until `cutroom continue <id>`. */
export interface StillsWaiting {
  kind: 'stills';
  id: string;
  folder: string;
  files: string[];
  sheet: string;
  /** Spent so far, the intake included (the continuation counts it in the job's total). */
  usd: number;
}

const STILLS_APPROVED = 'stills-approved.json';

interface Refusal {
  model: VoiceModelKey;
  status: number;
  message: string;
}

function gitCommit(): string {
  const r = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
    windowsHide: true,
  });
  return r.status === 0 ? r.stdout.trim() : 'unknown';
}

function sha256(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

/**
 * Design §6.5, below 0 when `a` ranks before `b`: approved first, then the fewest fact errors (a factual error blocks
 * like a gate, and a wrong cut never beats a correct one; job 5: counting them only as yes or no let cut 4, with 3, tie
 * cut 2, with 1), then within the length cap (a cut over it never beats one within it), then fewest blocking FAILs, then
 * fewest must-fix notes, then the highest score sum (an unreviewed cut has none).
 */
function compareCuts(a: CutRecord, b: CutRecord, byReview = false): number {
  const mustFix = (c: CutRecord): number => (c.review === null ? 0 : mustFixNotes(c.review).length);
  // byReview: rank by the review rule whatever the cut's own (D34): a template patch is graded on quality, not on whether
  // the reel plays, since a kept patch changes later jobs that may run under the review rule
  const approved = (c: CutRecord): boolean =>
    byReview ? decide({ ...c, approval: 'review' }).approved : isApproved(c);
  const keys = (c: CutRecord): number[] => [
    approved(c) ? 0 : 1,
    factErrors(c).length,
    c.gates.some((g) => g.name === 'length' && !g.pass) ? 1 : 0,
    blockingFails(c),
    mustFix(c),
    -(scoreSum(c) ?? 0),
  ];
  const ka = keys(a);
  const kb = keys(b);
  for (let i = 0; i < ka.length; i++) {
    const d = (ka[i] ?? 0) - (kb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Design §6.5: the order of compareCuts, then the later cut. */
export function bestCut(cuts: readonly CutRecord[]): CutRecord | undefined {
  let best: CutRecord | undefined;
  for (const c of cuts) {
    if (best === undefined) {
      best = c;
      continue;
    }
    const d = compareCuts(c, best);
    if (d < 0 || (d === 0 && c.n > best.n)) best = c;
  }
  return best;
}

function describe(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// The engine's work-folder plan.json (planJson in engine/asset_reel.mjs): the shots and assets the notes may name.
// simple: made by code, and why (simpleShot, simpleAsset, simpleKit and keepKit there).
const Simple = z.object({ why: z.string() }).optional();
const WorkPlan = z.object({
  assets: z.array(z.object({ id: z.string(), simple: Simple })),
  shots: z.array(
    z.object({
      lines: z.array(z.unknown()),
      idea: z.string().optional(),
      see: z.string().optional(),
      cue: z.object({ show: z.string().optional() }).optional(),
      simple: Simple,
    }),
  ),
  simple_kit: z.string().optional(),
  simple_places: z.array(z.object({ name: z.string(), why: z.string() })).optional(),
});
type WorkPlan = z.infer<typeof WorkPlan>;

async function readWorkPlan(workDir: string): Promise<WorkPlan> {
  const file = path.join(workDir, 'plan.json');
  const parsed = WorkPlan.safeParse(JSON.parse(await readFile(file, 'utf8')));
  if (!parsed.success) throw new Error(`${file}: ${parsed.error.message}`);
  return parsed.data;
}

/** What the work plan says is a simple version made by code (D31). */
function simplifiedIn(plan: WorkPlan): CutRecord['simplified'] {
  return [
    ...plan.shots.flatMap((s, i) =>
      s.simple === undefined ? [] : [{ what: `shot ${String(i + 1)}`, why: s.simple.why }],
    ),
    ...plan.assets.flatMap((a) =>
      a.simple === undefined ? [] : [{ what: `asset ${a.id}`, why: a.simple.why }],
    ),
    ...(plan.simple_kit === undefined ? [] : [{ what: 'kit', why: plan.simple_kit }]),
    ...(plan.simple_places ?? []).map((p) => ({ what: `place ${p.name}`, why: p.why })),
  ];
}

const lineKey = (l: unknown): string => {
  const x = l as { who?: unknown; text?: unknown };
  const text = typeof x.text === 'string' ? x.text : '';
  return `${typeof x.who === 'string' ? x.who : ''}|${text.toLowerCase().replace(/\s+/g, ' ').trim()}`;
};

/** True when the review's lines for a shot are the shot's current lines (speaker and words; job 5 shot 8 repeated them). */
function sameLines(notes: unknown, current: readonly unknown[] | undefined): boolean {
  if (!Array.isArray(notes) || current === undefined || notes.length !== current.length)
    return false;
  return notes.every((l, idx) => lineKey(l) === lineKey(current[idx]));
}

/**
 * Keeps the notes on a shot or asset the work plan.json has (the engine skips the others in silence) and drops empty
 * ones; returns what was dropped.
 */
export function checkNotes(
  notes: ReviewNotes,
  plan: WorkPlan,
): { notes: ReviewNotes; ignored: string[] } {
  const ignored: string[] = [];
  const isShot = (k: string) => /^\d+$/.test(k) && Number(k) >= 1 && Number(k) <= plan.shots.length;
  const ids = plan.assets.map((a) => a.id);
  const keep = <T>(
    notesOf: Record<string, T> | undefined,
    what: string,
    known: (k: string) => boolean,
    empty: (v: T) => boolean,
  ): Record<string, T> => {
    const out: Record<string, T> = {};
    for (const [k, v] of Object.entries(notesOf ?? {})) {
      if (!known(k)) ignored.push(`${what} ${k}: not in the work plan.json`);
      else if (empty(v)) ignored.push(`${what} ${k}: empty note`);
      else if (what === 'lines of shot' && sameLines(v, plan.shots[Number(k) - 1]?.lines))
        ignored.push(`${what} ${k}: the new lines repeat the current lines`);
      else out[k] = v;
    }
    return out;
  };
  const charts = keep(
    notes.charts,
    'chart of shot',
    isShot,
    (v) => v.x === undefined && v.y === undefined && v.dot === undefined && v.lines === undefined,
  );
  return {
    notes: {
      lines: keep(notes.lines, 'lines of shot', isShot, (v) => v.length === 0),
      assets: keep(
        notes.assets,
        'asset',
        (k) => ids.includes(k),
        (v) => v.trim() === '',
      ),
      shots: keep(notes.shots, 'shot', isShot, (v) => v.trim() === ''),
      // only when there is one: a notes record without charts stays as it was
      ...(Object.keys(charts).length > 0 ? { charts } : {}),
    },
    ignored,
  };
}

/**
 * D33: only what blocks the cut reaches a paid fix: the must-fix notes left after the full-size check (mustFixNotes) and
 * every chart correction. A polish note stays in the review, its record and the report, and is listed here as not sent, so
 * no small or medium request rides along with a necessary repair.
 */
/**
 * D33: the words of what each frame gate measures. A polish note is a frame gate's repair only when it speaks of that
 * (run 20261218-184711: a "brighten the line" note rode along as a balance repair).
 */
const GATE_WORDS: Record<FrameGateName, RegExp> = {
  balance:
    /\b(balance|cent(re|er|red|ered)|empty|space|lower|upper|half|left|right|move|shift|position|scale|span)\b/i,
  flat: /\b(flat|plain|bare|empty|blank|nothing|detail|fill)\b/i,
  blank: /\b(blank|empty|nothing|bare|plain)\b/i,
  frame0: /\b(first frame|frame 0|opening|opens|empty|blank|nothing)\b/i,
  same_view: /\b(same view|view|angle|camera|still|static|hold|change)\b/i,
  static_band: /\b(static|still|band|frozen|motion|move|moving|animate)\b/i,
  alive: /\b(alive|still|static|frozen|motion|move|moving|animate)\b/i,
  black_area: /\b(black|dark)\b/i,
};
const speaksOf = (text: string, gate: FrameGateName): boolean =>
  text.toLowerCase().includes(gate) ||
  text.toLowerCase().includes(gate.replace('_', ' ')) ||
  GATE_WORDS[gate].test(text);

export function blockingNotes(
  review: Review,
  cut?: Pick<CutRecord, 'gates'>,
): { notes: ReviewNotes; ignored: string[]; gateRepair: string[] } {
  const must = new Set(mustFixNotes(review));
  // A frame gate measures the whole reel, so only the review's notes can repair it (addBlockingShots covers
  // shipped_failing alone). When it fails and no blocking shot or asset note is left, the shot and asset notes that speak
  // of what it measures are its repair, whatever their severity: a FAIL must not lose its only fix to the filter, and a
  // cosmetic note does not ride along.
  const frameFails = (cut?.gates ?? [])
    .filter((g) => g.mode === 'block' && !g.pass)
    .map((g) => g.name)
    .filter((n): n is FrameGateName => (FRAME_GATES as readonly string[]).includes(n));
  const visualBlocking = [...must].some((k) => /^(shot|asset) /.test(k));
  const repair = frameFails.length > 0 && !visualBlocking;
  const ignored: string[] = [];
  const gateRepair: string[] = [];
  const pick = <T>(
    kind: string,
    label: string,
    from: Record<string, T> | undefined,
  ): Record<string, T> => {
    const out: Record<string, T> = {};
    for (const [k, v] of Object.entries(from ?? {})) {
      if (must.has(`${kind} ${k}`)) out[k] = v;
      else if (
        repair &&
        (kind === 'shot' || kind === 'asset') &&
        frameFails.some((g) => speaksOf(noteText(review.notes, `${kind} ${k}`), g))
      ) {
        out[k] = v;
        gateRepair.push(`${kind} ${k}`);
      } else ignored.push(`${label} ${k}: polish, not sent (it does not block the cut)`);
    }
    return out;
  };
  const { notes } = review;
  return {
    notes: {
      lines: pick('lines', 'lines of shot', notes.lines),
      assets: pick('asset', 'asset', notes.assets),
      shots: pick('shot', 'shot', notes.shots),
      ...(notes.charts === undefined ? {} : { charts: notes.charts }),
    },
    ignored,
    gateRepair: gateRepair.map(
      (k) => `${k}: sent as the repair of the blocking gate FAIL ${frameFails.join(', ')}`,
    ),
  };
}

/**
 * D33: the blocking frame gates that failed with the very same measured value in this cut and in the cut a notes round
 * made it from, although that round sent a shot or asset note aimed at the gate (the review's own note speaks of what the
 * gate measures):
 * notes cannot move them (run 20261218-184711: balance 0.44 / 0.39 in all 4 cuts while shots 2, 6, 3 were redrawn for
 * it). Only a template patch could; otherwise the loop stops and says so. A round that redrew only for something else
 * proves nothing about the gate.
 */
export function stuckGates(cut: CutRecord, previous: CutRecord | null): Gate[] {
  if (previous === null) return [];
  // the review's own words for each shot or asset the round sent: code adds words of its own to what it sends (a fact
  // error's values, "this shot still fails a blocking check"), and those must not count as aimed at a gate; nor does a
  // polish note the round did not send (only must-fix notes and a gate's repair are sent, as blockingNotes picks them)
  const own = previous.review === null ? null : blockingNotes(previous.review, previous).notes;
  const sent = [
    ...Object.keys(cut.notes_applied?.shots ?? {}).map((k) => own?.shots?.[k] ?? ''),
    ...Object.keys(cut.notes_applied?.assets ?? {}).map((k) => own?.assets?.[k] ?? ''),
  ];
  const isFrame = (n: string): n is FrameGateName => (FRAME_GATES as readonly string[]).includes(n);
  return cut.gates.filter(
    (g) =>
      g.mode === 'block' &&
      !g.pass &&
      isFrame(g.name) &&
      sent.some((text) => speaksOf(text, g.name as FrameGateName)) &&
      previous.gates.some(
        (p) =>
          p.name === g.name &&
          p.mode === 'block' &&
          !p.pass &&
          JSON.stringify(p.value) === JSON.stringify(g.value),
      ),
  );
}

/** D33: the template sections whose patch can change what a gate measures; a gate missing here no patch can move. */
const PATCH_SECTIONS: Record<string, readonly string[]> = {
  music_fit: ['sound'],
  voice_over_music: ['sound'],
  length: ['story', 'plan'],
  ...Object.fromEntries(
    FRAME_GATES.map((g) => [g, ['plan', 'look', 'motion', 'assets', 'shots']] as const),
  ),
};

export interface Recurring {
  why: string;
  /** The sections a patch may change to address it; 'any' for the kit (#201: only a template round draws it again). */
  sections: readonly string[] | 'any';
}

/**
 * D33: a template patch is never a fix on its own. It is applied only for a blocker that comes back whatever the notes do:
 * a kit that ships failing (no notes round draws the kit again, #201), or a blocking gate that failed in the cut before
 * too and that a patch of some section can move (PATCH_SECTIONS). A shot or asset that fails again is D31's (made
 * simple), a voice_pitch FAIL the voice switch's. Null: none.
 */
export function recurringBlocker(cut: CutRecord, prior: CutRecord | null): Recurring | null {
  const kit = cut.shipped_failing.find((f) => f.step === 'kit');
  if (kit !== undefined) return { why: 'the kit ships failing', sections: 'any' };
  if (prior === null || prior.review === null) return null;
  const failing = (c: CutRecord): string[] =>
    c.gates.filter((g) => g.mode === 'block' && !g.pass).map((g) => g.name);
  const before = failing(prior);
  const again = failing(cut).filter((n) => before.includes(n) && PATCH_SECTIONS[n] !== undefined);
  if (again.length === 0) return null;
  return {
    why: `the blocking gate ${again.join(', ')} failed in cut ${String(prior.n)} too`,
    sections: [...new Set(again.flatMap((n) => PATCH_SECTIONS[n] ?? []))],
  };
}

const STOP = new Set(
  'that this with from have show shows shown then than into their there which while when only same each real true false value values about shot shots'.split(
    ' ',
  ),
);

/** The words a claim is about: 4 letters or more (or any number), lower case, without filler. */
function subjectWords(text: string): Set<string> {
  const words =
    text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N},.]*[\p{L}\p{N}]|[\p{L}\p{N}]/gu) ?? [];
  return new Set(words.filter((w) => (w.length >= 4 || /\d/.test(w)) && !STOP.has(w)));
}

/**
 * Copies each of the review's fact errors ("shot <n>, <seconds>: <the false claim>; true: <what is true>") into the notes
 * of the shot it names, so the next round's coder sees the true value (job 3: the same wrong numbers survived 3 rounds
 * because only the shot's layout note reached the coder). The text goes into that shot's existing note text, so the
 * engine's notes file (design §4.1) keeps its shape. The note says what the review claims, not that it is binding; a number
 * of the true value that the reference and brief do not state is flagged (the engine's \`numbers: reference\` would reject
 * it on screen). Shots are named only before the first ":" ("shot 7, 1.59-8.36:"), extra ones after "and", "&" or
 * "shot". An error naming no shot goes to every shot whose lines or picture share at least two of its subject words, one
 * of them a number or a capitalised name; there is no
 * plan-level note in the contract, so an error that matches no shot is returned in `unrouted`.
 */
export function addFactErrors(
  notes: ReviewNotes,
  errors: readonly string[],
  plan: WorkPlan,
  /** The reference and brief the engine's `numbers: reference` check reads; null: not checked. */
  source: string | null = null,
): {
  notes: ReviewNotes;
  routed: Record<string, string[]>;
  unrouted: string[];
  unsourced: string[];
} {
  const shots: Record<string, string> = { ...notes.shots };
  const routed: Record<string, string[]> = {};
  const unrouted: string[] = [];
  const unsourced: string[] = [];
  const add = (k: string, text: string): void => {
    // The review's claim, not a fact: its true value is checked against the sources, as the engine checks the numbers on screen.
    const [wrong, ...rest] = text.split(/;\s*true\s*:/i);
    const truth = rest.join('; true:').trim();
    let note =
      truth === ''
        ? `The review says this is wrong: ${text}`
        : `The review says this is wrong: ${(wrong ?? '').trim()}; it says the value is ${truth}.`;
    const bad = source === null || truth === '' ? [] : numbersNotInSource(source, [truth]);
    if (bad.length > 0) {
      note += ` Show only numbers the reference states, or leave the number out (not in the reference: ${bad.join(', ')}).`;
      for (const n of bad) if (!unsourced.includes(n)) unsourced.push(n);
    }
    shots[k] = shots[k] === undefined ? note : `${shots[k]}\n${note}`;
    (routed[k] ??= []).push(text);
  };
  for (const raw of errors) {
    const text = raw.trim();
    if (text === '') continue;
    // only the part before the first ":" names shots: "shot 7, 1.59-8.36:" has a shot and its seconds
    const head = text.split(':')[0] ?? '';
    const first = /^\s*shots?\s+(\d+)(.*)$/is.exec(head);
    const keys: string[] = [];
    if (first !== null) {
      keys.push(String(Number(first[1])));
      for (const m of (first[2] ?? '').matchAll(
        /(?:\band\b|&|\bshots?\b)\s*(\d+)(?![\d.\-–]|\s*(?:s\b|sec))/gi,
      )) {
        keys.push(String(Number(m[1])));
      }
    }
    const valid = keys.filter((n) => Number(n) >= 1 && Number(n) <= plan.shots.length);
    if (valid.length > 0) {
      for (const k of new Set(valid)) add(k, text);
      continue;
    }
    const about = subjectWords(text);
    // a number or a name in capitals, so that common words ("card", "reads") alone never route an error
    const distinct = new Set(
      (text.match(/[\p{L}\p{N}][\p{L}\p{N},.]*[\p{L}\p{N}]|[\p{L}\p{N}]/gu) ?? [])
        .filter((w, idx) => /\d/.test(w) || (idx > 0 && w.length >= 4 && /^\p{Lu}/u.test(w)))
        .map((w) => w.toLowerCase()),
    );
    const need = Math.min(2, about.size);
    const hits = plan.shots
      .map((sh, idx) => {
        const own = subjectWords(
          [...sh.lines.map((l) => (l as { text?: unknown }).text), sh.idea, sh.see, sh.cue?.show]
            .filter((x): x is string => typeof x === 'string')
            .join(' '),
        );
        const shared = [...about].filter((w) => own.has(w));
        return { k: String(idx + 1), n: shared.length, d: shared.some((w) => distinct.has(w)) };
      })
      .filter((h) => need > 0 && h.n >= need && h.d);
    if (hits.length === 0) unrouted.push(text);
    for (const h of hits) add(h.k, text);
  }
  return { notes: { ...notes, shots }, routed, unrouted, unsourced };
}

/**
 * A must-fix note for every shot of the cut that failed a blocking gate (shipped_failing) and that the review left
 * without a shot note, naming the failing check, so the round redraws it (job 5: review 2 skipped shots 3 and 8, which
 * kept failing in every later cut). A shot the review wrote lines for but no shot note for gets one too.
 */
export function addBlockingShots(
  notes: ReviewNotes,
  cut: Pick<CutRecord, 'gates' | 'shipped_failing'>,
  plan: WorkPlan,
): { notes: ReviewNotes; added: string[] } {
  const shots: Record<string, string> = { ...notes.shots };
  const added: string[] = [];
  if (!cut.gates.some((g) => g.mode === 'block' && !g.pass && g.name === 'shipped_failing')) {
    return { notes, added };
  }
  for (const f of cut.shipped_failing) {
    const m = /^shot(\d+)\b/.exec(f.step);
    const k = m === null ? '' : String(Number(m[1]));
    if (k === '' || Number(k) < 1 || Number(k) > plan.shots.length) continue;
    if ((shots[k] ?? '').trim() !== '') continue;
    const reason = f.reason.length > 400 ? `${f.reason.slice(0, 400)}...` : f.reason;
    shots[k] = `This shot still fails a blocking check and cannot ship: ${reason} Fix it.`;
    added.push(k);
  }
  return { notes: { ...notes, shots }, added };
}

/**
 * The shots and assets a cut's review says must change (`shot <n>`, `asset <id>`): its must-fix notes, the shots its fact
 * errors name, and the shots that shipped failing. Not `lines <n>`: a wrong line is fixed by new words, not a new picture.
 */
function mustChange(cut: CutRecord, plan: WorkPlan): Set<string> {
  if (cut.review === null) return new Set();
  const { notes, fact_errors } = cut.review;
  const noted = mustFixNotes(cut.review).filter((k) => /^(shot|asset) /.test(k));
  const wrong = Object.keys(addFactErrors({}, fact_errors ?? [], plan).routed);
  const failing = addBlockingShots({}, cut, plan).added;
  const charts = Object.keys(notes.charts ?? {});
  return new Set([...noted, ...[...wrong, ...failing, ...charts].map((k) => `shot ${k}`)]);
}

/**
 * D31: a shot or asset gets one fix. One that the review of the cut before and this one both say must change, with a notes
 * round between them, is made simple by code (its redraw note goes); one that is simple already stays as it is.
 */
export function simplifyRepeated(
  notes: ReviewNotes,
  cut: CutRecord,
  previous: CutRecord | null,
  plan: WorkPlan,
): {
  notes: ReviewNotes;
  simplify: { shots: Record<string, string>; assets: Record<string, string> };
  must: string[];
  ignored: string[];
} {
  const shots: Record<string, string> = { ...notes.shots };
  const assets: Record<string, string> = { ...notes.assets };
  const simplify = { shots: {} as Record<string, string>, assets: {} as Record<string, string> };
  const now = mustChange(cut, plan);
  const before = previous === null ? new Set<string>() : mustChange(previous, plan);
  const ignored: string[] = [];
  const take = (
    kind: 'shot' | 'asset',
    from: Record<string, string>,
    to: Record<string, string>,
    simple: (k: string) => boolean,
  ): void => {
    for (const [k, note] of Object.entries(from)) {
      const key = `${kind} ${k}`;
      if (simple(k)) ignored.push(`${key}: already a simple one made by code`);
      else if (now.has(key) && before.has(key))
        to[k] = `two reviews asked for a must-fix change: ${note.slice(0, 200)}`;
      else continue;
      Reflect.deleteProperty(from, k);
    }
  };
  take('shot', shots, simplify.shots, (k) => plan.shots[Number(k) - 1]?.simple !== undefined);
  take(
    'asset',
    assets,
    simplify.assets,
    (k) => plan.assets.find((a) => a.id === k)?.simple !== undefined,
  );
  const left = [
    ...Object.keys(shots).map((k) => `shot ${k}`),
    ...Object.keys(assets).map((k) => `asset ${k}`),
  ];
  return {
    notes: { ...notes, shots, assets },
    simplify,
    must: left.filter((k) => now.has(k)),
    ignored,
  };
}

function noteCount(notes: ReviewNotes): number {
  return (
    Object.keys(notes.lines ?? {}).length +
    Object.keys(notes.assets ?? {}).length +
    Object.keys(notes.shots ?? {}).length +
    Object.keys(notes.charts ?? {}).length
  );
}

function noteList(notes: ReviewNotes): string[] {
  return [
    ...Object.keys(notes.lines ?? {}).map((k) => `lines of shot ${k}`),
    ...Object.keys(notes.assets ?? {}).map((k) => `asset ${k}`),
    ...Object.keys(notes.shots ?? {}).map((k) => `shot ${k}`),
    ...Object.keys(notes.charts ?? {}).map((k) => `chart of shot ${k}`),
  ];
}

/** The parts of the work folder a notes round can change: each shot's lines, and the code of each shot and asset. */
interface Snapshot {
  lines: string[];
  code: Map<string, string>;
}

async function snapshot(workDir: string): Promise<Snapshot> {
  const plan = await readWorkPlan(workDir);
  const code = new Map<string, string>();
  for (const name of (await readdir(workDir)).sort()) {
    if (/^(shot_\d+|asset_.+)\.js$/.test(name)) {
      code.set(name, sha256(await readFile(path.join(workDir, name))));
    }
  }
  return { lines: plan.shots.map((s) => JSON.stringify(s.lines)), code };
}

// A noted shot or asset whose redraw fails the engine's checks three times keeps its old code, and a line note
// naming no cast member is skipped: so what changed is read from the files, not assumed from the notes.
function compare(
  before: Snapshot,
  after: Snapshot,
  notes: ReviewNotes,
): { changed: NoteTargets; unchanged: NoteTargets } {
  const changed: NoteTargets = { lines: [], shots: [], assets: [] };
  after.lines.forEach((l, i) => {
    if (l !== before.lines[i]) changed.lines.push(i + 1);
  });
  for (const [name, sha] of after.code) {
    if (before.code.get(name) === sha) continue;
    const shot = /^shot_(\d+)\.js$/.exec(name)?.[1];
    if (shot !== undefined) changed.shots.push(Number(shot));
    else changed.assets.push(name.slice('asset_'.length, -'.js'.length));
  }
  changed.shots.sort((a, b) => a - b);
  return {
    changed,
    unchanged: {
      lines: Object.keys(notes.lines ?? {})
        .map(Number)
        .filter((k) => !changed.lines.includes(k)),
      shots: Object.keys(notes.shots ?? {})
        .map(Number)
        .filter((k) => !changed.shots.includes(k)),
      assets: Object.keys(notes.assets ?? {}).filter((id) => !changed.assets.includes(id)),
    },
  };
}

interface Round {
  record: FixRound;
  notes: ReviewNotes | null;
  patches: TemplatePatch[] | null;
  before: Snapshot | null;
}

// Resume helpers (design §8): the planned round and the job's own start.
/** Waits ms; a SIGINT/SIGTERM meanwhile exits at once (the job stays running and resumes at the next start). */
async function sleepOrExit(ms: number): Promise<void> {
  const bye = (signal: NodeJS.Signals): void => {
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };
  process.on('SIGINT', bye);
  process.on('SIGTERM', bye);
  try {
    await new Promise((r) => setTimeout(r, ms));
  } finally {
    process.off('SIGINT', bye);
    process.off('SIGTERM', bye);
  }
}

function snapshotToJson(s: Snapshot): { lines: string[]; code: Record<string, string> } {
  return { lines: s.lines, code: Object.fromEntries(s.code) };
}

/** The planned round a loop state holds; its record is the one in `rounds`, so later updates reach both. */
function restoreRound(state: LoopState): Round | null {
  if (state.made === null) return null;
  const { n, notes, patches, before } = state.made;
  const record = state.rounds.find((r) => r.n === n);
  if (record === undefined) throw new Error(`loop state: no record of round ${String(n)}`);
  return {
    record,
    notes,
    patches,
    before:
      before === null ? null : { lines: before.lines, code: new Map(Object.entries(before.code)) },
  };
}

/**
 * Design §5.3 when a job ends: every patch it applied whose next cut was not better, or was never reviewed (the job
 * failed first), goes out of the working copy, latest first so each finds its own result there. Not sooner: the job's
 * later cuts resume from checkpoints built with the patch. A patch that a kept later patch builds on stays (logged).
 */
async function revertUnkept(
  workingDir: string,
  cuts: readonly CutRecord[],
  rounds: readonly FixRound[],
  event: (stage: string, name: string, data: unknown) => Promise<void>,
  log: (line: string) => void,
): Promise<void> {
  for (const r of [...rounds].reverse()) {
    const p = r.patch;
    if (p === null || p.kept === true) continue;
    // round n patches the template cut n was made with
    const kind = cuts.find((c) => c.n === r.n)?.template;
    if (kind === undefined) throw new Error(`round ${String(r.n)} has no cut ${String(r.n)}`);
    const res = await revertPatch(workingDir, kind, p.k);
    p.reverted = res !== 'changed';
    const why =
      p.kept === false
        ? `cut ${String(r.cut)} was not better than cut ${String(r.n)}`
        : `cut ${String(r.cut)} was never reviewed`;
    await event('round', p.reverted ? 'patch.reverted' : 'patch.not_reverted', {
      k: p.k,
      round: r.n,
      why: p.reverted ? why : `${why}, but a later patch builds on it; left in the working copy`,
    });
    if (p.reverted) log(`template patch ${String(p.k)} reverted: ${why}`);
  }
}

/** A new job, or the queued / running job `options.jobId` names (a running one is a resume). */
async function openJob(
  varDir: string,
  options: JobOptions,
): Promise<{ id: string; started: string }> {
  let id: string;
  if (options.jobId === undefined) {
    id = (await createJob(varDir, options.request)).id;
  } else {
    id = options.jobId;
    const job = await readJob(varDir, id);
    if (job.status === 'running') {
      await claimJob(varDir, id);
      return { id, started: job.started ?? '' };
    }
  }
  const running = await setJobStatus(varDir, id, 'running', { stage: 'sync' });
  return { id, started: running.started ?? '' };
}

interface RoundInput {
  n: number;
  job: string;
  request: string;
  kind: string;
  workingDir: string;
  runDir: string;
  workDir: string;
  cut: CutRecord;
  review: Review;
  voice: { from: string; to: string } | null;
  /** The intake fit of the template cut n was made with: a patch may not widen a template to a request it does not fit. */
  fit: Intake['fit'];
  /** Notes rounds since the last template round: a template round's rerun drops their changes. */
  notesRounds: readonly number[];
  /** The cut before, when a notes round made this one from it: a must-fix note both reviews give makes the shot simple (D31). */
  previous: CutRecord | null;
  /** The cut before, whatever made this one: a blocking gate that fails in both may earn a template patch (D33). */
  prior: CutRecord | null;
  event: (stage: string, name: string, data: unknown) => Promise<void>;
  /** The counted M3 client (the fact check of the review's new lines is one call). */
  m3: (req: M3Request) => Promise<M3Result>;
}

const isPatchable = (s: string): s is PatchableSection =>
  (PATCHABLE_SECTIONS as readonly string[]).includes(s);

function newRound(i: RoundInput): FixRound {
  return {
    n: i.n,
    cut: i.n + 1,
    kind: 'notes',
    intake: null,
    notes_file: null,
    ignored_notes: [],
    gate_repair: [],
    simplified: [],
    patch: null,
    rejected_patches: [],
    drops_rounds: [],
    voice: i.voice,
    changed: null,
    unchanged: null,
  };
}

/**
 * Design §5.3 round rules for a review's patches, before any is applied: none when the template does not fit the
 * request or the review calls it the wrong template (a patch would widen what it is for); and a look/shots patch must
 * not re-roll the writer, so writer-section patches (story, plan, sound) wait when production patches come with them.
 */
function screenPatches(
  patches: readonly TemplatePatch[],
  i: RoundInput,
): { keep: TemplatePatch[]; rejected: RejectedPatch[] } {
  if (i.review.wrong_template !== undefined || i.fit !== 'good') {
    const why =
      i.review.wrong_template !== undefined
        ? 'the review found the template wrong for this request'
        : `the intake fit is "${i.fit}"`;
    return {
      keep: [],
      rejected: patches.map((patch) => ({
        patch,
        reason: `${why}: a patch may not widen what the template is for`,
      })),
    };
  }
  const section = (p: TemplatePatch): string => p.section.trim().toLowerCase();
  const rerunFrom = (p: TemplatePatch): string | undefined => {
    const s = section(p);
    return isPatchable(s) ? RERUN_FROM[s] : undefined;
  };
  // sections read before the production plan (design §5.4): their checkpoints are the writer's
  const writer = (p: TemplatePatch): boolean => {
    const from = rerunFrom(p);
    return from !== undefined && from !== 'plan.json';
  };
  if (!patches.some((p) => rerunFrom(p) === 'plan.json')) {
    return { keep: [...patches], rejected: [] };
  }
  return {
    keep: patches.filter((p) => !writer(p)),
    rejected: patches.filter(writer).map((patch) => ({
      patch,
      reason: `a look/shots patch must not re-roll the writer: the ${section(patch)} patch waits for a round of its own`,
    })),
  };
}

/**
 * Resume (design §8): a patch this job already applied for this round (history entry, working copy at its result) is
 * taken as it is, never applied twice; the caller still invalidates the checkpoints, which finishes a round that
 * stopped between the patch and the deletion.
 */
async function appliedOrApply(
  i: RoundInput,
  patches: readonly TemplatePatch[],
): Promise<PatchResult> {
  const prior = await findAppliedPatch(i.workingDir, i.kind, i.job, i.n);
  if (prior !== null) {
    const sections = prior.patches.map((p) => p.section.trim().toLowerCase()).filter(isPatchable);
    return { k: prior.k, applied: prior.patches, rejected: prior.rejected, sections };
  }
  return applyPatches(i.workingDir, i.kind, patches, {
    job: i.job,
    cut: i.n,
    round: i.n,
    request: i.request,
    gates: i.cut.gates,
    scores: i.review.scores,
  });
}

/**
 * Round n after a review that found the template cannot show the subject (design §6.1, once per job): intake again
 * without that template, a new brief.txt, and every checkpoint from the facts on deleted, so the next cut is made from
 * the start with the new template. The review's notes and patches were for the old template: none is passed on.
 */
async function planIntakeRound(
  i: RoundInput,
  why: string,
  intakeOpts: {
    seconds: number | undefined;
    maxSeconds: number | undefined;
    originalsDir: string;
    m3: (req: M3Request) => Promise<M3Result>;
  },
): Promise<Round> {
  const record = newRound(i);
  record.kind = 'intake';
  const result = await runIntake({
    request: i.request,
    seconds: intakeOpts.seconds,
    maxSeconds: intakeOpts.maxSeconds,
    exclude: { template: i.kind, why },
    templatesDir: i.workingDir,
    originalsDir: intakeOpts.originalsDir,
    m3: intakeOpts.m3,
  });
  record.intake = result.intake;
  await writeFile(path.join(i.runDir, 'brief.txt'), result.brief);
  const inv = await invalidateCheckpoints(i.workDir, ['story']);
  record.drops_rounds = [...i.notesRounds];
  record.ignored_notes = noteList(i.review.notes).map((t) => `${t}: skipped by the intake round`);
  record.rejected_patches = screenPatches(i.review.template_patch ?? [], i).rejected;
  await i.event('round', 'intake.again', {
    round: i.n,
    from: i.kind,
    why,
    intake: result.intake,
    deleted: inv.deleted,
  });
  return { record, notes: null, patches: null, before: null };
}

/**
 * #155: a chart the review found wrong (a chart note, or a fact error that speaks of the chart) is no longer the chart the engine
 * keeps as judged right: chart-ok.json goes when it is that shot's, in a notes round and a template round alike. The reviewer's
 * reasons are left in chart-wrong.json ({"<shot>": text}) for the next plan request; the engine removes the file once a plan is made.
 */
async function forgetCharts(i: RoundInput): Promise<void> {
  const why = new Map<string, string[]>();
  for (const [k, note] of Object.entries(i.review.notes.charts ?? {})) {
    why.set(k, [`a reviewer asked for this chart to be changed: ${JSON.stringify(note)}`]);
  }
  const errors = i.review.fact_errors ?? [];
  const routed =
    errors.length > 0 ? addFactErrors({}, errors, await readWorkPlan(i.workDir)).routed : {};
  for (const [k, texts] of Object.entries(routed)) {
    const mine = texts.filter((t) => /\b(chart|graph|axis|axes)\b/i.test(t));
    if (mine.length > 0) why.set(k, [...(why.get(k) ?? []), ...mine]);
  }
  if (why.size === 0) return;
  const ok = path.join(i.workDir, 'chart-ok.json');
  const saved: unknown = await readFile(ok, 'utf8').then(
    (t) => JSON.parse(t) as unknown,
    () => null,
  );
  const shot = (saved as { shot?: unknown } | null)?.shot;
  if (typeof shot === 'number' && why.has(String(shot + 1))) await rm(ok, { force: true });
  await writeFile(
    path.join(i.workDir, 'chart-wrong.json'),
    JSON.stringify(Object.fromEntries([...why].map(([k, t]) => [k, t.join(' ')])), null, 2),
    'utf8',
  );
  await i.event('round', 'chart.forgotten', { round: i.n, shots: [...why.keys()] });
}

/**
 * Round n after the review of cut n (design §6.1, D33): a valid template patch for a blocker that came back
 * (recurringBlocker) makes a template round (patch, invalidate, rerun with no notes); otherwise the blockers alone make a
 * notes round (notes-<n+1>.json for --apply-notes: must-fix notes, fact errors, chart corrections, shipped-failing
 * shots; polish notes are not sent); a voice_pitch switch alone makes a voice round. `none`: no valid fix (why), the loop
 * stops.
 */
async function planRound(i: RoundInput): Promise<Round | { none: string }> {
  const record = newRound(i);
  await forgetCharts(i);
  const patches = i.review.template_patch ?? [];
  // D33: filter to the blockers before any paid step (the line check, the engine); the full review stays in the record
  const blocking = blockingNotes(i.review, i.cut);
  const reject = async (list: FixRound['rejected_patches']): Promise<void> => {
    record.rejected_patches.push(...list);
    for (const r of list) await i.event('round', 'patch.rejected', { round: i.n, ...r });
  };
  // a template round from these patches, or null when none of them can be applied after all
  const templateRound = async (keep: TemplatePatch[]): Promise<Round | null> => {
    const res = await appliedOrApply(i, keep);
    await reject(res.rejected);
    if (res.k === null) return null;
    const inv = await invalidateCheckpoints(i.workDir, res.sections);
    record.kind = 'template';
    record.patch = { k: res.k, from: inv.from, deleted: inv.deleted, kept: null, reverted: false };
    record.drops_rounds = [...i.notesRounds];
    // a round is never both (§6.1): the patch makes the shots regenerate anyway
    record.ignored_notes = noteList(i.review.notes).map(
      (t) => `${t}: skipped by the template round`,
    );
    record.gate_repair = [];
    await i.event('round', 'patch.applied', {
      round: i.n,
      k: res.k,
      applied: res.applied,
      sections: res.sections,
      from: inv.from,
      deleted: inv.deleted,
    });
    if (record.drops_rounds.length > 0) {
      await i.event('round', 'patch.drops_notes', {
        round: i.n,
        rounds: record.drops_rounds,
        why: `checkpoints from ${inv.from} are rebuilt from the patched template, so the line changes and redraws of these notes rounds are gone`,
      });
    }
    if (record.ignored_notes.length > 0) {
      await i.event('round', 'notes.skipped', { round: i.n, notes: record.ignored_notes });
    }
    return { record, notes: null, patches: res.applied, before: null };
  };
  // patches held back for a local fix: applied after all when the notes round turns out to have nothing to send
  let deferred: TemplatePatch[] = [];
  let deferredWhy = '';
  const stuck = stuckGates(i.cut, i.previous);
  if (patches.length > 0) {
    const screened = screenPatches(patches, i);
    const recurring = recurringBlocker(i.cut, i.prior);
    // the simplest local fix first: while this round has a blocking note, fact error or failing shot to send, a patch
    // waits. Polish notes sent only as a frame gate's repair do not count: once that gate is back, the patch is the next step
    const localFix =
      noteCount(blockingNotes(i.review).notes) > 0 ||
      (i.review.fact_errors ?? []).length > 0 ||
      addBlockingShots({}, i.cut, await readWorkPlan(i.workDir)).added.length > 0;
    const why = (patch: TemplatePatch): string | null => {
      if (recurring === null) {
        return 'a template patch is applied only for a blocker that came back (a kit that ships failing, or a blocking gate that failed in the cut before too); this one gets a local fix';
      }
      if (recurring.sections === 'any') return null;
      const section = patch.section.trim().toLowerCase();
      return recurring.sections.includes(section)
        ? null
        : `${recurring.why}, which a patch of the ${section} section cannot change`;
    };
    const fit = screened.keep.filter((patch) => why(patch) === null);
    // a gate the notes could not move takes a fitting patch now: no local fix can make this cut pass
    const waits =
      localFix && stuck.length === 0 && recurring !== null && recurring.sections !== 'any';
    await reject([
      ...screened.rejected,
      ...screened.keep.flatMap((patch) => {
        const reason = why(patch);
        return reason === null ? [] : [{ patch, reason }];
      }),
    ]);
    // a start of this job that died inside this round may have applied a held-back patch already: that round is the
    // template round, whatever the notes would make of it now (the line check is a model call and may answer otherwise)
    const before = waits ? await findAppliedPatch(i.workingDir, i.kind, i.job, i.n) : null;
    if (waits && before === null) {
      deferred = fit;
      deferredWhy = `${recurring.why}, but this round has a local fix to send first`;
    } else if (fit.length > 0) {
      const round = await templateRound(fit);
      if (round !== null) return round;
    }
  }

  // #201: notes never draw the kit again, so a cut made from them fails shipped_failing as this one does (run 20261216-191701 paid for three such cuts)
  const kit = i.cut.shipped_failing.find((f) => f.step === 'kit');
  if (kit !== undefined) {
    return {
      none: `the kit ships failing and no note can change it, so a later cut would fail the same gate: ${kit.reason.slice(0, 200)}`,
    };
  }

  if (stuck.length > 0) {
    const what = stuck.map((g) => `${g.name} ${JSON.stringify(g.value)}`).join(', ');
    return {
      none: `the blocking gate ${what} measured the same after the notes round that made this cut, so notes cannot move it and no patch that could applies (for the template's gate calibration, D23, D24)`,
    };
  }
  if (blocking.gateRepair.length > 0) {
    await i.event('round', 'notes.gate_repair', { round: i.n, notes: blocking.gateRepair });
  }
  const checked = checkNotes(blocking.notes, await readWorkPlan(i.workDir));
  // D26: lines the review wrote are fact-checked like the writer's own before they are applied
  const lineChecked = await checkReviewLines({
    workDir: i.workDir,
    brief: await readFile(path.join(i.runDir, 'brief.txt'), 'utf8'),
    notes: checked.notes,
    step: `review-lines-${String(i.n)}`,
    m3: i.m3,
  });
  checked.notes = lineChecked.notes;
  checked.ignored.push(...lineChecked.ignored);
  const reference = await readFile(path.join(i.workDir, 'reference.txt'), 'utf8').catch(() => '');
  const brief = await readFile(path.join(i.runDir, 'brief.txt'), 'utf8');
  const facts = addFactErrors(
    checked.notes,
    i.review.fact_errors ?? [],
    await readWorkPlan(i.workDir),
    `${reference}\n${brief}`,
  );
  checked.notes = facts.notes;
  checked.ignored.push(...facts.unrouted.map((t) => `fact error not copied to any shot: ${t}`));
  if (facts.unsourced.length > 0) {
    checked.ignored.push(
      `fact error numbers not in the reference or brief: ${facts.unsourced.join(', ')}`,
    );
  }
  const gated = addBlockingShots(checked.notes, i.cut, await readWorkPlan(i.workDir));
  checked.notes = gated.notes;
  if (gated.added.length > 0) {
    await i.event('round', 'notes.blocking_added', { round: i.n, shots: gated.added });
  }
  const repeated = simplifyRepeated(
    checked.notes,
    i.cut,
    i.previous,
    await readWorkPlan(i.workDir),
  );
  checked.notes = repeated.notes;
  checked.ignored.push(...repeated.ignored);
  record.simplified = [
    ...Object.keys(repeated.simplify.shots).map((k) => `shot ${k}`),
    ...Object.keys(repeated.simplify.assets).map((k) => `asset ${k}`),
  ];
  if (record.simplified.length > 0) {
    await i.event('round', 'notes.simplified', { round: i.n, ...repeated.simplify });
  }
  record.ignored_notes = [...blocking.ignored, ...checked.ignored];
  record.gate_repair = blocking.gateRepair;
  if (blocking.ignored.length > 0) {
    await i.event('round', 'notes.polish_not_sent', { round: i.n, notes: blocking.ignored });
  }
  if (checked.ignored.length > 0) {
    await i.event('round', 'notes.ignored', { round: i.n, notes: checked.ignored });
  }
  if (noteCount(checked.notes) + record.simplified.length > 0) {
    await reject(deferred.map((patch) => ({ patch, reason: deferredWhy })));
    const before = await snapshot(i.workDir);
    const file = path.join(i.runDir, `notes-${String(i.n + 1)}.json`);
    // a JS string written as utf8 has no BOM, which the engine's JSON.parse would reject
    const order = {
      ...checked.notes,
      ...(repeated.must.length > 0 ? { must: repeated.must } : {}),
      ...(record.simplified.length > 0 ? { simplify: repeated.simplify } : {}),
    };
    await writeFile(file, `${JSON.stringify(order, null, 2)}\n`, 'utf8');
    record.notes_file = file;
    await i.event('round', 'notes.written', { round: i.n, file, notes: checked.notes });
    return { record, notes: checked.notes, patches: null, before };
  }
  if (deferred.length > 0) {
    // the local fix it waited for came to nothing (a note on a shot already simple, a fact error no shot carries, a line
    // that changes nothing): the patch is this round's fix after all
    const round = await templateRound(deferred);
    if (round !== null) return round;
  }
  if (i.voice !== null) {
    record.kind = 'voice';
    return { record, notes: null, patches: null, before: null };
  }
  const why = [
    patches.length > 0
      ? `${String(record.rejected_patches.length)} patch(es) rejected`
      : (i.review.unusable_patches?.length ?? 0) > 0
        ? `${String(i.review.unusable_patches?.length)} patch(es) unusable`
        : 'no patch',
    ...(blocking.ignored.length > 0
      ? [`${String(blocking.ignored.length)} polish note(s) not sent`]
      : []),
    checked.ignored.length > 0
      ? `${String(checked.ignored.length)} note(s) not usable`
      : blocking.ignored.length > 0
        ? 'no blocking note'
        : 'no notes',
    ...(i.review.wrong_template === undefined
      ? []
      : ['the review calls the template wrong, which no note can change']),
  ];
  const d = decide(i.cut);
  const unrepaired = i.cut.gates.filter((g) => g.mode === 'block' && !g.pass).map((g) => g.name);
  if (unrepaired.length > 0)
    why.push(`no repair for the blocking gate FAIL ${unrepaired.join(', ')}`);
  // D33: below 15 with nothing to repair, no cut is bought for the score alone
  const low = d.scorePasses
    ? ''
    : `score ${scoreText(d.score)} is below ${String(PASS_SCORE)} and nothing that blocks can be repaired: `;
  return { none: `${low}${why.join(', ')}` };
}

/**
 * One job (design §6.1): sync the templates, intake, then cut 1 and up to MAX_FIX_ROUNDS fix rounds, each cut gated and
 * reviewed; stop on an approved cut, on no valid fix, or when the rounds run out; select the best cut (§6.5); write
 * run.json, report.md and an index line. A failed job gets the same record and report, covering the cuts so far.
 * Returns the finished record; the job folder is `runDir(varDir, record.id)`.
 */
export async function runJob(
  options: JobOptions & { request: { stills?: false | undefined } },
): Promise<RunRecord>;
export async function runJob(options: JobOptions): Promise<RunRecord | StillsWaiting>;
export async function runJob(options: JobOptions): Promise<RunRecord | StillsWaiting> {
  const { config, m3 } = options;
  const varDir = config.varDir;
  const originalsDir = options.originalsDir ?? path.join(repoRoot, 'templates');
  const workingDir = path.join(varDir, 'templates');
  const log = options.log ?? (() => undefined);
  // Durations come from the monotonic clock: WSL steps its wall clock by seconds, also backwards (#38).
  const t0 = performance.now();
  const { id, started } = await openJob(varDir, options);
  const dir = runDir(varDir, id);
  let earlierS = 0; // seconds of the starts before this one (resume)
  const event = (stage: string, name: string, data: unknown = null): Promise<void> =>
    appendEvent(varDir, id, stage, name, data);
  const stage = async (s: string): Promise<void> => {
    await setJobStage(varDir, id, s);
  };

  const calls: HarnessCall[] = [];
  let reportedProvider: string | null = null; // who served a call, when the service says (OpenRouter)
  const counted = async (req: M3Request): Promise<M3Result> => {
    const res = await m3(req);
    reportedProvider ??= res.provider ?? null;
    calls.push({
      step: req.step,
      tokens_in: res.usage.input + res.usage.cached,
      tokens_out: res.usage.output,
      usd: res.usd,
    });
    return res;
  };

  // design §8: a busy engine lock means wait, not fail; the job stays running and nothing is spent
  const runWaiting = async <T>(cut: number, go: () => Promise<T>): Promise<T> => {
    let waited = false;
    for (;;) {
      try {
        return await go();
      } catch (e) {
        if (!(e instanceof EngineLockedError)) throw e;
        if (!waited) {
          waited = true;
          await event('engine', 'engine.wait', { cut, holder_pid: e.holderPid });
          log(`waiting for the engine lock (pid ${String(e.holderPid)})`);
        }
        await sleepOrExit(options.lockPollMs ?? 2000);
      }
    }
  };

  let intake: Intake | null = null;
  const cuts: CutRecord[] = [];
  const rounds: FixRound[] = [];
  const switches: VoiceSwitch[] = [];
  let syncConflicts: string[] = [];
  let loopEnd: string;
  let error: string | null = null;
  // Spent by invocations of a cut that was never written (refused voices, a crash); counted in the totals.
  let pending: Spent | undefined;

  // design §6.7: only a refusal rules a model out (for this job); a voice_pitch switch moves on to a model no cut
  // has used yet, and the job fails only when every model is ruled out
  const refusals: Refusal[] = [];
  const ruledOut = new Set<VoiceModelKey>();
  const tried = new Set<VoiceModelKey>();
  let current: VoiceModelKey | undefined; // the model of the last cut made
  let made: Round | null = null; // the round that makes the next cut
  let notesRounds: number[] = [];
  let reasked = false;
  // Resume (design §8): what a restarted job keeps is written after each step that cannot be redone for free.
  const save = async (): Promise<void> => {
    if (intake === null) throw new Error('loop state saved before intake');
    await writeLoop(dir, {
      intake,
      sync_conflicts: syncConflicts,
      elapsed_s: earlierS + (performance.now() - t0) / 1000,
      cuts,
      rounds,
      voice_switches: switches,
      harness_calls: calls,
      refusals,
      ruled_out: [...ruledOut],
      tried: [...tried],
      current: current ?? null,
      pending: pending ?? null,
      notes_rounds: notesRounds,
      made:
        made === null
          ? null
          : {
              n: made.record.n,
              notes: made.notes,
              patches: made.patches,
              before: made.before === null ? null : snapshotToJson(made.before),
            },
      reasked,
    });
  };

  try {
    const state = await readLoop(dir);
    if (state === null) {
      await event('sync', 'job.start', { request: options.request });
      const sync = await syncTemplates(originalsDir, workingDir);
      syncConflicts = sync.conflicts;
      for (const e of sync.events) await event('sync', `sync.${e.action}`, e);
      for (const c of sync.conflicts) log(`sync conflict: ${c}`);

      await stage('intake');
      const result = await runIntake({
        request: options.request.request,
        template: options.request.template,
        seconds: options.request.seconds,
        maxSeconds: options.request.max_seconds,
        templatesDir: workingDir,
        originalsDir,
        m3: counted,
      });
      intake = result.intake;
      await writeFile(path.join(dir, 'brief.txt'), result.brief);
      await event('intake', 'intake.done', intake);
      log(`intake: ${intake.template} (fit ${intake.fit}), ${String(intake.seconds)} s`);
      await save();
    } else {
      ({ intake, sync_conflicts: syncConflicts } = state);
      earlierS = state.elapsed_s;
      cuts.push(...state.cuts);
      rounds.push(...state.rounds);
      switches.push(...state.voice_switches);
      calls.push(...state.harness_calls);
      refusals.push(...state.refusals);
      state.ruled_out.forEach((m) => ruledOut.add(m));
      state.tried.forEach((m) => tried.add(m));
      current = state.current ?? undefined;
      pending = state.pending ?? undefined;
      notesRounds = state.notes_rounds;
      reasked = state.reasked;
      made = restoreRound(state);
      await event('sync', 'job.resume', { cuts: cuts.length, rounds: rounds.length });
      log(`resuming after ${String(cuts.length)} cut(s)`);
    }
    const firstIntake = intake;
    const briefFile = path.join(dir, 'brief.txt');
    // the caller's facts and the research flag, by file (never on the command line); rewritten from job.json on a resume
    const factsFile =
      options.request.facts === undefined ? undefined : path.join(dir, 'facts.json');
    if (factsFile !== undefined) {
      await writeFile(
        factsFile,
        JSON.stringify(
          { research: researchOf(options.request), facts: options.request.facts },
          null,
          2,
        ),
      );
    }
    // ## checks may not be patched (D16), so a template's setup holds for every cut made with it (recomputed on resume
    // and after an intake round); a bad gate line stops the job before the engine spends anything on that template
    const setups = new Map<string, FrameSetup>();
    const framesFor = async (k: string): Promise<FrameSetup> => {
      const known = setups.get(k);
      if (known !== undefined) return known;
      const s = frameSetup(await readFile(path.join(workingDir, `${k}.md`), 'utf8'));
      setups.set(k, s);
      await event('gates', 'gates.setup', s);
      return s;
    };
    // one intake round per job (design §6.1), and none when the caller named the template
    const reintakeLeft = (): boolean =>
      options.request.template === undefined && !rounds.some((r) => r.kind === 'intake');

    const untried = (): VoiceModelKey | undefined =>
      config.voiceModels.find((m) => !tried.has(m) && !ruledOut.has(m));
    const chooseVoice = (pitchSwitch: boolean): VoiceModelKey | undefined => {
      const first = config.voiceModels.find((m) => !ruledOut.has(m));
      if (pitchSwitch) return untried() ?? first;
      return current !== undefined && !ruledOut.has(current) ? current : first;
    };
    // Resume: a cut without a review goes on with its gates and review; a finished cut with the next round planned
    // goes to the engine; a finished cut alone goes on with the end check and the round.
    const last = cuts.at(-1);
    const startN =
      last === undefined
        ? 1
        : last.review === null || made === null || made.record.cut !== last.n + 1
          ? last.n
          : last.n + 1;
    const workDir = path.join(dir, 'reel-work');
    for (let n = startN; ; n++) {
      await stage(`cut-${String(n)}`);
      const cutIntake = intakeOf({ intake: firstIntake, rounds }, n) ?? firstIntake;
      const kind = cutIntake.template;
      const seconds = cutIntake.seconds;
      const frames = await framesFor(kind);
      const resumed = cuts.find((c) => c.n === n);
      let record: CutRecord;
      let cut: CutResult | undefined;
      let voiceKey: VoiceModelKey;
      if (resumed !== undefined) {
        if (current === undefined) throw new Error(`cut ${String(n)} resumed with no voice model`);
        record = resumed;
        voiceKey = current;
      } else {
        // the working copy the engine reads for this cut
        const templateSha = sha256(await readFile(path.join(workingDir, `${kind}.md`)));
        const notesFile = made?.record.notes_file ?? undefined;
        const pitchSwitch = made !== null && made.record.voice !== null;

        // the voice fallback of design §6.7 (trigger 1: the engine's voice refusal; the same cut reruns, not a round)
        // --stills (#146): the first cut stops at its stills, once; `cutroom continue` writes the marker that lets it go on
        const stopAtStills =
          options.request.stills === true &&
          n === 1 &&
          !(await access(path.join(dir, STILLS_APPROVED)).then(
            () => true,
            () => false,
          ));
        let written: { cut: CutResult; model: VoiceModelKey } | null = null;
        while (written === null) {
          const model = chooseVoice(pitchSwitch);
          if (model === undefined) {
            throw new Error(
              `every voice model was refused: ${refusals.map((r) => `${r.model} (HTTP ${String(r.status)}: ${r.message})`).join('; ')}`,
            );
          }
          await event('engine', 'engine.start', {
            cut: n,
            voice_model: model,
            notes: notesFile ?? null,
            template_sha: templateSha,
          });
          log(
            `engine: cut ${String(n)} with voice ${model}${notesFile === undefined ? '' : ', notes'}`,
          );
          const cutOptions: RunCutOptions = {
            config,
            runDir: dir,
            briefFile,
            ...(factsFile === undefined ? {} : { factsFile }),
            template: kind,
            seconds,
            cut: n,
            voiceModel: model,
            ...(notesFile === undefined ? {} : { notesFile }),
            ...(pending === undefined ? {} : { earlier: pending }),
            env: { CUTROOM_TEMPLATE_DIR: workingDir, ...options.engineEnv },
          };
          const run: CutResult | StillsResult | VoiceRefused = stopAtStills
            ? await runWaiting(n, () => runCut({ ...cutOptions, until: 'stills' }))
            : await runWaiting(n, () => runCut(cutOptions));
          if (run.kind === 'stills') {
            // the run waits for a person: the voice is cached and the checkpoints hold the rest, so the continuation
            // (same voice, `pending` as its earlier spend) buys nothing again
            pending = run.spent;
            current = model;
            tried.add(model);
            await save();
            // the whole spend so far: the engine's (run.spent) and the harness's own calls (the intake)
            const usd = run.spent.usd + calls.reduce((a, c) => a + c.usd, 0);
            await event('engine', 'stills.ready', {
              cut: n,
              files: run.files,
              sheet: run.sheet,
              usd,
            });
            await setJobStatus(varDir, id, 'waiting', { stage: 'stills' });
            log(`stills ready: ${run.sheet}`);
            return {
              kind: 'stills',
              id,
              folder: dir,
              files: run.files,
              sheet: run.sheet,
              usd,
            };
          }
          if (run.kind === 'voice_refused') {
            refusals.push(run);
            ruledOut.add(model);
            pending = run.spent;
            const next = chooseVoice(pitchSwitch);
            await event('engine', 'voice.refused', { cut: n, ...run });
            if (next !== undefined) {
              const sw = {
                cut: n,
                from: model,
                to: next,
                reason: `HTTP ${String(run.status)}: ${run.message}`,
              };
              switches.push(sw);
              await event('engine', 'voice.switch', sw);
              log(`voice ${model} refused (HTTP ${String(run.status)}); trying ${next}`);
            }
            await save();
            continue;
          }
          written = { cut: run, model };
        }
        cut = written.cut;
        reportedProvider ??= cut.llmProvider;
        voiceKey = written.model;
        pending = undefined;
        tried.add(voiceKey);
        current = voiceKey;
        await event('engine', 'engine.end', {
          cut: n,
          voice_model: voiceKey,
          voice_model_id: cut.voiceModelId,
          film_s: cut.filmS,
          wall_s: cut.wallS,
          usd: cut.totalUsd,
        });

        record = {
          n,
          dir: cut.dir,
          template: kind,
          template_sha: templateSha,
          voice_model: `${voiceKey} (${cut.voiceModelId})`,
          film_s: cut.filmS,
          wall_s: cut.wallS,
          engine_cost: cut.cost,
          gates: [],
          review: null,
          notes_applied: made?.notes ?? null,
          patch_applied: made?.patches ?? null,
          engine_rejections: [
            ...cut.failingSteps.map((f) => `shipped failing: ${f.step}: ${f.reason}`),
            ...cut.rejections,
          ],
          kit_holes: cut.kitHoles,
          shipped_failing: [],
          simplified: simplifiedIn(await readWorkPlan(workDir)),
          credits: await readFile(cut.creditsPath, 'utf8'),
          approval: config.approval,
        };
        cuts.push(record);
        if (record.simplified.length > 0) {
          await event('engine', 'engine.simplified', { cut: n, simplified: record.simplified });
          log(`made simple by code: ${record.simplified.map((s) => s.what).join(', ')}`);
        }
        if (made !== null && made.before !== null && made.notes !== null) {
          const cmp = compare(made.before, await snapshot(workDir), made.notes);
          made.record.changed = cmp.changed;
          made.record.unchanged = cmp.unchanged;
          await event('round', 'notes.result', { round: made.record.n, ...cmp });
        }
        await save();
      }

      let review: Review;
      if (record.review !== null) {
        review = record.review;
      } else {
        // a cut resumed before its review: its outputs are on disk
        cut ??= await parseOutputs(dir, n, path.join(dir, `engine-${String(n)}.log`));
        await stage('gates');
        const measures = await measureFrames(cut.reelPath, frames.band, await readShots(cut.dir));
        const prev = cuts.find((c) => c.n === n - 1);
        record.shipped_failing = await shippedFailing(
          cut,
          prev === undefined ? null : { dir: prev.dir, failing: prev.shipped_failing },
        );
        record.gates = [
          ...(await basicGates(cut, record.shipped_failing, options.request.max_seconds)),
          ...frameGates(measures, frames.settings, frames.light),
        ];
        await event('gates', 'gates.done', { cut: n, gates: record.gates, frames: measures });
        log(
          `gates: ${record.gates.map((g) => `${g.name} ${g.pass ? 'pass' : 'FAIL'}${g.mode === 'info' ? ' (info)' : ''}`).join(', ')}`,
        );

        await stage(`review-${String(n)}`);
        const reviewed = await reviewCut({
          cut,
          failing: record.shipped_failing,
          gates: record.gates,
          templatesDir: workingDir,
          template: kind,
          outDir: dir,
          m3: counted,
        });
        review = reviewed.review;
        record.review = review;
        reasked = reviewed.reasked;
        await save();
        await event('review', 'review.done', {
          cut: n,
          approve: review.approve,
          reasked: reviewed.reasked,
          scores: review.scores,
          summary: review.summary,
        });
        if (reviewed.restated.length > 0) {
          await event('review', 'review.fact_error_restated', {
            cut: n,
            errors: reviewed.restated,
            why: 'the true part restated the claim; the review was asked once more and its second answer kept',
          });
        }
        if ((review.unusable_patches?.length ?? 0) > 0) {
          await event('review', 'review.patch_unusable', {
            cut: n,
            patches: review.unusable_patches,
            why: 'set aside as unusable: not applied (a template patch does not block a cut, D30)',
          });
        }
        const droppedNotes = Object.keys(review.dropped_notes ?? {});
        if (droppedNotes.length > 0) {
          await event('review', 'review.notes_dropped', { cut: n, notes: review.dropped_notes });
        }
        if (review.dropped_shapes !== undefined) {
          await event('review', 'review.shapes_dropped', {
            cut: n,
            shapes: review.dropped_shapes,
          });
        }
        if (review.softened_notes !== undefined) {
          await event('review', 'review.notes_softened', { cut: n, notes: review.softened_notes });
        }
        const d = decide(record);
        log(
          `review ${String(n)}: ${d.approved ? 'approved' : 'not approved'} (${d.why})${droppedNotes.length > 0 ? ` (dropped, the frames contradict them: ${droppedNotes.join(', ')})` : ''}`,
        );
      }
      // recordNextCut rewrites the entry's `next`, so a resume may repeat it
      const patched = made?.record.patch ?? null;
      const asked = cuts.find((c) => c.n === made?.record.n);
      if (patched !== null && asked !== undefined) {
        await recordNextCut(workingDir, kind, patched.k, {
          cut: n,
          gates: record.gates,
          scores: review.scores,
        });
        // design §5.3: a patch stays only if the cut it made ranks better than the cut that asked for it; one that
        // does not is undone when the job ends (revertUnkept), since this job's later cuts resume from its checkpoints
        patched.kept = compareCuts(record, asked, true) < 0;
        await event('round', 'patch.graded', {
          k: patched.k,
          cut: n,
          than: asked.n,
          better: patched.kept,
        });
        await save();
      }

      const decision = decide(record);
      if (decision.approved) {
        loopEnd = `cut ${String(n)} approved (${decision.why})`;
        break;
      }
      if (n > MAX_FIX_ROUNDS) {
        loopEnd = `the ${String(MAX_FIX_ROUNDS)} fix rounds are used up; the fixes of cut ${String(n)} are recorded, not applied`;
        break;
      }

      await stage(`round-${String(n)}`);
      const pitch = record.gates.find((g) => g.name === 'voice_pitch');
      // the voice cannot be fixed by notes (§6.7 trigger 2): switch only to a model no cut has used and none refused
      const next = untried();
      const pitchFails = pitch !== undefined && pitch.mode === 'block' && !pitch.pass;
      if (pitchFails && next === undefined) {
        await event('round', 'voice.none_left', {
          cut: n,
          voice_model: voiceKey,
          tried: [...tried],
          ruled_out: [...ruledOut],
        });
      }
      const roundInput: RoundInput = {
        n,
        job: id,
        request: options.request.request,
        kind,
        workingDir,
        runDir: dir,
        workDir,
        cut: record,
        review,
        m3: counted,
        voice: pitchFails && next !== undefined ? { from: voiceKey, to: next } : null,
        fit: cutIntake.fit,
        notesRounds,
        previous: notesRounds.includes(n - 1) ? (cuts.find((c) => c.n === n - 1) ?? null) : null,
        prior: cuts.find((c) => c.n === n - 1) ?? null,
        event,
      };
      const wrongTemplate = review.wrong_template;
      if (wrongTemplate !== undefined && !reintakeLeft()) {
        await event('round', 'intake.not_again', {
          cut: n,
          why: wrongTemplate,
          because:
            options.request.template === undefined
              ? 'this job already had its intake round'
              : 'the caller named the template',
        });
      }
      const planned =
        wrongTemplate !== undefined && reintakeLeft()
          ? await planIntakeRound(roundInput, wrongTemplate, {
              seconds: options.request.seconds,
              maxSeconds: options.request.max_seconds,
              originalsDir,
              m3: counted,
            })
          : await planRound(roundInput);
      if ('none' in planned) {
        loopEnd = `no valid fix after cut ${String(n)} (${planned.none})${reasked ? '; the review was asked again (it approved against a blocking gate FAIL or a fact error)' : ''}`;
        await event('round', 'round.none', { cut: n, why: planned.none });
        break;
      }
      made = planned;
      rounds.push(made.record);
      if (made.record.voice !== null && pitch !== undefined) {
        const sw = {
          cut: n + 1,
          from: made.record.voice.from,
          to: made.record.voice.to,
          reason: `voice_pitch FAIL on cut ${String(n)} (${gateValue(pitch.value)} st, needs >= ${String(pitch.threshold)})`,
        };
        switches.push(sw);
        await event('round', 'voice.switch', sw);
      }
      if (made.record.kind === 'notes') notesRounds.push(n);
      if (made.record.kind === 'template' || made.record.kind === 'intake') notesRounds = [];
      await save();
      await event('round', 'round.planned', made.record);
      const to = made.record.intake === null ? '' : ` -> ${made.record.intake.template}`;
      log(
        `round ${String(n)}: ${made.record.kind}${to}${made.record.voice === null ? '' : `, voice ${made.record.voice.from} -> ${made.record.voice.to}`}`,
      );
    }
  } catch (e) {
    error = describe(e);
    if (e instanceof EngineCrashError) pending = e.spent;
    loopEnd = `stopped by an error after ${String(cuts.length)} cut(s)`;
    await event('error', 'job.error', { error });
    log(`error: ${error}`);
  }
  try {
    await revertUnkept(workingDir, cuts, rounds, event, log);
  } catch (e) {
    const why = `template patch revert failed: ${describe(e)}`;
    error ??= why;
    await event('error', 'job.error', { error: why });
    log(`error: ${why}`);
  }
  await event('done', 'loop.end', { reason: loopEnd, cuts: cuts.length, rounds: rounds.length });

  const last = cuts.at(-1);
  const chosen = last !== undefined && isApproved(last) ? last : bestCut(cuts);
  // D34: under render a cut that plays is approved even unreviewed, but a job that failed (its review call errored) does
  // not offer it as approved; under review the run's verdict is as before
  const approved =
    chosen !== undefined && isApproved(chosen) && !(error !== null && chosen.approval === 'render');
  const finished = new Date();
  const harnessUsd = calls.reduce((a, c) => a + c.usd, 0);
  const engineUsd =
    cuts.reduce((a, c) => a + Object.values(c.engine_cost).reduce((b, p) => b + p.usd, 0), 0) +
    (pending?.usd ?? 0);
  const run: RunRecord = {
    id,
    request: options.request,
    intake,
    git_commit: gitCommit(),
    sync_conflicts: syncConflicts,
    cuts,
    rounds,
    loop_end: loopEnd,
    voice_switches: switches,
    harness_calls: calls,
    llm: {
      model: config.llm.model,
      provider: config.llm.provider ?? reportedProvider,
    },
    selected:
      chosen === undefined
        ? null
        : { cut: chosen.n, why: selectionWhy(chosen, cuts.length, approved) },
    status: error === null ? 'done' : 'failed',
    error,
    approved,
    totals: {
      usd: engineUsd + harnessUsd,
      wall_s: earlierS + (performance.now() - t0) / 1000,
      cuts: cuts.length,
      harness_calls: calls.length,
    },
    started,
    finished: finished.toISOString(),
  };
  await writeRunRecord(varDir, run);
  await writeReport(varDir, run);
  await appendIndex(varDir, run);
  await event('done', 'selection', run.selected);
  if (error === null) await setJobStatus(varDir, id, 'done', { stage: 'done' });
  else await setJobStatus(varDir, id, 'failed', { stage: 'failed', error });
  return run;
}

const CONTINUE_CLAIM = 'continue.claim';

/**
 * One `continue` per run: the claim file is created with `wx`, so of two processes started together only one gets
 * it. A claim whose process is gone (a crash) is replaced; an empty one is a writer in the middle of creating it
 * unless it is old.
 */
async function claimContinue(dir: string, id: string): Promise<void> {
  const file = path.join(dir, CONTINUE_CLAIM);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await writeFile(file, String(process.pid), { flag: 'wx' });
      return;
    } catch (e) {
      if (!(e instanceof Error && 'code' in e && e.code === 'EEXIST')) throw e;
    }
    const owner = Number((await readFile(file, 'utf8').catch(() => '')).trim());
    const fresh =
      Date.now() -
        (await stat(file).then(
          (s) => s.mtimeMs,
          () => 0,
        )) <
      10_000;
    if ((owner > 0 && pidAlive(owner)) || (!(owner > 0) && fresh)) {
      throw new Error(`job ${id} is already being continued by another process`);
    }
    await rm(file, { force: true }); // left by a process that died
  }
  throw new Error(`job ${id}: could not take the continue claim`);
}

/**
 * `cutroom continue <id>`: finishes a run that stopped at its stills. The marker keeps a crash from stopping it
 * there again; the engine takes the script, voice, plan, kit, assets and shots from its checkpoints and the voice
 * cache, so nothing paid for is bought again. Only one process continues a run (the claim file), and it never takes
 * a `running` job that is alive. Throws unless the job is `waiting`, or a continued run whose process died (then it
 * is taken over, by the same rule the worker uses for orphans).
 */
export async function continueStills(
  options: Omit<JobOptions, 'request' | 'jobId'> & { id: string },
): Promise<RunRecord> {
  const { id, ...rest } = options;
  const varDir = options.config.varDir;
  const dir = runDir(varDir, id);
  const eligible = async (): Promise<Job> => {
    const job = await readJob(varDir, id);
    const died = job.status === 'running' && (job.owner === null || !pidAlive(job.owner.pid));
    const continued = await access(path.join(dir, STILLS_APPROVED)).then(
      () => true,
      () => false,
    );
    if (job.status === 'waiting' || (died && continued)) return job;
    throw new Error(`job ${id} is ${job.status}, not waiting for its stills`);
  };
  await eligible();
  await claimContinue(dir, id);
  const job = await eligible(); // the state may have changed while the claim was taken
  await writeFile(
    path.join(dir, STILLS_APPROVED),
    `${JSON.stringify({ approved: new Date().toISOString() })}\n`,
  );
  const run = await runJob({ ...rest, request: job.request, jobId: id });
  if ('kind' in run) throw new Error(`job ${id} stopped at its stills again`);
  return run;
}

function selectionWhy(chosen: CutRecord, cuts: number, approved: boolean): string {
  const d = decide(chosen);
  if (approved) return `approved (${d.why})`;
  const fails = blockingFails(chosen);
  const wrong = factErrors(chosen).length;
  const mustFix = chosen.review === null ? 0 : mustFixNotes(chosen.review).length;
  const sum = scoreSum(chosen);
  const review =
    chosen.review === null
      ? 'not reviewed'
      : chosen.review.approve
        ? 'review approve overruled by the score, the gates, its fact errors or its must-fix notes'
        : 'review wants fixes';
  return `best of ${String(cuts)} cut(s) by fewest fact errors, then fewest blocking gate FAILs, then fewest must-fix notes, then highest score sum, then the later cut: ${String(wrong)} fact error(s), ${String(fails)} blocking gate FAIL(s), ${String(mustFix)} must-fix note(s), score sum ${sum === null ? 'none' : String(sum)}, ${review}; not approved: ${d.why}`;
}
