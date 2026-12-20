import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { chartSentences, drawnShape, falseShapeError, sameShape } from '../engine/chart_facts.mjs';
import { CHART_SHAPES } from '../engine/plan_checks.mjs';
import type { CutResult } from './engine.ts';
import type { ContentBlock, M3Request, M3Result, Message } from './minimax.ts';
import { dropContradicted, type CheckedShot } from './notecheck.ts';
import {
  gateValue,
  noteKeys,
  Review,
  type Gate,
  type HarnessCall,
  type ShippedStep,
  type UnusablePatch,
} from './record.ts';
import { sectionsOf } from './templates.ts';

const PROMPT_FILE = new URL('./prompts/review.txt', import.meta.url);
const CHART_PROMPT_FILE = new URL('./prompts/review-chart.txt', import.meta.url);

// The engine's guide(...SECTIONS) order (engine/asset_reel.mjs), the sections fastreel's director is given.
const SECTIONS = [
  'about',
  'look',
  'motion',
  'story',
  'plan',
  'sound',
  'assets',
  'shots',
  'director',
] as const;

// Where in each shot fastreel's review() takes its three frames.
const STRIP_AT = [0.2, 0.55, 0.92] as const;
// After the cue word, the time the shot's change has to land and read (the cue-timing rule of HANDOFF T4).
const AFTER_CUE_S = 0.8;

const PlanJson = z.object({
  brief: z.string(),
  seconds: z.number(),
  story: z
    .object({
      question: z.string(),
      answer: z.string(),
      payoff: z.string().optional(),
      facts: z
        .array(
          z.object({
            id: z.string(),
            text: z.string(),
            source: z.string().optional(),
            // opaque: the writer's arithmetic as it wrote it (#45 adds units inside the string)
            calc: z.string().optional(),
          }),
        )
        .optional(),
    })
    .optional(),
  assets: z.array(z.object({ id: z.string() })),
  shots: z.array(
    z.object({
      point: z.string().optional(),
      idea: z.string(),
      chart: z.unknown().optional(),
      uses: z.array(z.string()).optional(),
    }),
  ),
});

const Line = z.object({
  who: z.string(),
  text: z.string(),
  start: z.number(),
  end: z.number(),
  words: z.array(z.object({ w: z.string(), start: z.number(), end: z.number() })).optional(),
});
type Line = z.infer<typeof Line>;

const TimelineJson = z.object({
  total: z.number(),
  shots: z.array(
    z.object({
      start: z.number(),
      dur: z.number(),
      cue: z.string().optional(),
      lines: z.array(Line),
    }),
  ),
});

// The writer's fact checks in the work folder's script.json (engine/writer.mjs writeStory: story.review).
const FactCheck = z
  .object({
    problems: z
      .array(
        z.object({
          shot: z.union([z.number(), z.string()]).optional(),
          claim: z.string().optional(),
          problem: z.string().optional(),
          fix: z.string().optional(),
        }),
      )
      .optional(),
  })
  .nullish();
const ScriptJson = z.object({
  review: z
    .object({ factcheck: FactCheck, factcheck2: FactCheck, revised: z.boolean().optional() })
    .nullish(),
});

export interface ReviewInput {
  /** The cut; its folder holds reel.mp4, plan.json, timeline.json and the asset sheets. */
  cut: Pick<CutResult, 'cut' | 'dir' | 'reelPath' | 'workDir' | 'rejections'> & {
    /** Places the kit leaves unpainted that a shot showed; one plain sentence each, for the review to judge in the frames. */
    kitHoles?: readonly string[];
  };
  /** The steps the shipped_failing gate counted, carried-over ones included. */
  failing: readonly ShippedStep[];
  gates: readonly Gate[];
  /** The working template folder (`var/templates`); only read. */
  templatesDir: string;
  template: string;
  /** The run folder: `review-<n>.json` and the strips (`review-<n>/shot<i>.jpg`) are written here. */
  outDir: string;
  /** The file stem of the output (default `review-<n>`); a re-review of a recorded cut uses `review-<n>-rerun`. */
  name?: string;
  m3: (req: M3Request) => Promise<M3Result>;
}

export interface ReviewResult {
  review: Review;
  /** The path of `review-<n>.json`. */
  file: string;
  /** An approve while a blocking gate FAILs was asked once more (design §6.1). */
  reasked: boolean;
  /** The fact errors whose true part restated the claim in the first answer: the review was asked once more, and the second answer was kept as it came (the whole first list is in `review.first_fact_errors`). */
  restated: string[];
  calls: HarnessCall[];
  usd: number;
}

async function readJson<S extends z.ZodType>(file: string, schema: S): Promise<z.infer<S>> {
  const parsed = schema.safeParse(JSON.parse(await readFile(file, 'utf8')));
  if (!parsed.success) throw new Error(`${file}: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/** The engine's guide(...SECTIONS): per section the `_base.md` text, then the template's. */
async function templateGuide(dir: string, name: string): Promise<string> {
  const base = sectionsOf(await readFile(path.join(dir, '_base.md'), 'utf8'));
  const own = sectionsOf(await readFile(path.join(dir, `${name}.md`), 'utf8'));
  const parts = SECTIONS.map((k) => {
    const t = [base.get(k), own.get(k)].filter((x) => x !== undefined && x !== '').join('\n\n');
    return t === '' ? '' : `## ${k.toUpperCase()}\n${t}`;
  }).filter((p) => p !== '');
  return `REEL TEMPLATE "${name}". Follow these directions exactly; they override any general habit.\n\n${parts.join('\n\n')}`;
}

/** The engine's refBlock(): the Wikipedia reference the reel was written from, if it has one. */
export async function referenceBlock(workDir: string): Promise<string> {
  let ref: string;
  try {
    ref = (await readFile(path.join(workDir, 'reference.txt'), 'utf8')).trim();
  } catch (e) {
    if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return '';
    throw e;
  }
  return ref === ''
    ? ''
    : `\n\nREFERENCE (Wikipedia). It wins over your memory: every name, position, size, proportion, shape, date and step in your lines and asset descriptions must agree with it, and a procedure uses its real steps in its order.\n${ref}`;
}

function ffmpeg(args: readonly string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let stderr = '';
    p.stderr.setEncoding('utf8');
    p.stderr.on('data', (d: string) => (stderr += d));
    p.once('error', reject);
    p.once('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with ${String(code)}: ${stderr.trim()}`));
    });
  });
}

/** Frames of one shot (reel seconds), each 270x480, side by side in one jpg (fastreel review(), more frames). */
async function strip(reel: string, at: readonly number[], out: string): Promise<void> {
  const inputs = at.flatMap((t) => ['-ss', t.toFixed(2), '-i', reel]);
  const scaled = at.map((_, k) => `[${String(k)}:v]scale=270:480[f${String(k)}]`).join(';');
  const pads = at.map((_, k) => `[f${String(k)}]`).join('');
  await ffmpeg([
    ...['-y', '-v', 'error', ...inputs],
    ...['-filter_complex', `${scaled};${pads}hstack=inputs=${String(at.length)}`],
    ...['-frames:v', '1', out],
  ]);
}

/** One frame at the reel's own resolution, so small text can be read. */
async function fullFrame(reel: string, at: number, out: string): Promise<void> {
  await ffmpeg(['-y', '-v', 'error', '-ss', at.toFixed(2), '-i', reel, '-frames:v', '1', out]);
}

// The stage's h.cue (engine/stage_asset.html cueNorm, lineToks, cueTime): the moment a shot's lines first say the cue
// word, from the voice's word times when they match the line's words, else from each word's share of the letters.
const cueNorm = (s: string): string[] =>
  s
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}'\s-]/gu, ' ')
    .replace(/-/g, ' ')
    .split(/\s+/)
    .filter((w) => w !== '');

function lineToks(ln: Line): { t: string; s: number }[] {
  const toks = ln.text.split(/\s+/).filter((t) => t !== '');
  const words = ln.words;
  if (words !== undefined && words.length === toks.length) {
    return toks.map((t, i) => ({ t, s: words[i]?.start ?? ln.start }));
  }
  const tot = toks.reduce((a, t) => a + t.length + 1, 0) || 1;
  const dur = Math.max(0.3, ln.end - ln.start);
  let acc = 0;
  return toks.map((t) => {
    const s = ln.start + (dur * acc) / tot;
    acc += t.length + 1;
    return { t, s };
  });
}

/** Seconds into the shot when its lines first say `word`, or null when they never do. */
function cueTime(lines: readonly Line[], word: string): number | null {
  const want = cueNorm(word);
  const all = lines.flatMap((ln) =>
    lineToks(ln).flatMap((x) => cueNorm(x.t).map((p) => ({ p, s: x.s }))),
  );
  const same = (a: string, b: string): boolean =>
    a === b ||
    (b.length >= 4 && (a.startsWith(b) || b.startsWith(a)) && Math.abs(a.length - b.length) <= 3);
  if (want.length === 0) return null;
  for (let i = 0; i + want.length <= all.length; i++) {
    if (want.every((w, k) => same(all[i + k]?.p ?? '', w))) return all[i]?.s ?? null;
  }
  return null;
}

interface Frame {
  /** Seconds into the shot. */
  t: number;
  label: string;
}

/** fastreel's three frames plus the cue word and AFTER_CUE_S later (clamped to the shot), in time order. */
function framesOf(shot: z.infer<typeof TimelineJson>['shots'][number]): {
  frames: Frame[];
  cue: string;
} {
  const last = Math.max(0, shot.dur - 1 / 30);
  const frames: Frame[] = STRIP_AT.map((f) => ({
    t: shot.dur * f,
    label: `${String(Math.round(f * 100))}%`,
  }));
  if (shot.cue === undefined) return { frames, cue: 'no cue word' };
  const at = cueTime(shot.lines, shot.cue);
  if (at === null) return { frames, cue: `its cue word "${shot.cue}" is never said in its lines` };
  frames.push(
    { t: Math.min(at, last), label: `cue "${shot.cue}"` },
    { t: Math.min(at + AFTER_CUE_S, last), label: `cue + ${String(AFTER_CUE_S)} s` },
  );
  return {
    frames: frames.sort((a, b) => a.t - b.t),
    cue: `cue word "${shot.cue}" at ${at.toFixed(2)} s`,
  };
}

/** The last fact check the writer ran on this script: its claims may be fixed, still in the lines, or wrong. */
async function factCheckProblems(workDir: string): Promise<string[]> {
  let text: string;
  try {
    text = await readFile(path.join(workDir, 'script.json'), 'utf8');
  } catch (e) {
    if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return [];
    throw e;
  }
  const parsed = ScriptJson.safeParse(JSON.parse(text));
  if (!parsed.success) throw new Error(`${workDir}/script.json: ${z.prettifyError(parsed.error)}`);
  const review = parsed.data.review;
  const last = review?.revised === true ? review.factcheck2 : review?.factcheck;
  return (last?.problems ?? []).map(
    (p) =>
      `shot ${String(p.shot ?? '?')}: "${p.claim ?? ''}": ${p.problem ?? ''}${p.fix === undefined ? '' : ` (its fix: "${p.fix}")`}`,
  );
}

async function jpeg(file: string): Promise<ContentBlock> {
  const data = (await readFile(file)).toString('base64');
  return { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } };
}

/** `assets.jpg`, `assets_2.jpg`, ... as the engine's renderSheets names them, in page order. */
async function assetSheets(dir: string): Promise<string[]> {
  const page = (f: string) => Number(/^assets(?:_(\d+))?\.jpg$/.exec(f)?.[1] ?? 1);
  return (await readdir(dir))
    .filter((f) => /^assets(?:_\d+)?\.jpg$/.test(f))
    .sort((a, b) => page(a) - page(b))
    .map((f) => path.join(dir, f));
}

function gateLine(g: Gate): string {
  return `${g.pass ? 'PASS' : 'FAIL'} ${g.name} [${g.mode}]: ${gateValue(g.value)} (threshold ${String(g.threshold)})`;
}

function parseJson(text: string): unknown {
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('no JSON object in the answer');
  const json = text.slice(a, b + 1);
  try {
    return JSON.parse(json);
  } catch (e) {
    // M3 closes the answer one brace early and goes on (`..."must_fix"}}, "wrong_template": ...}`, runs 20261220-014730 and
    // -020330, both answers of each review): the parse stops at a comma after a closing brace. That brace is dropped, which is the reading
    // of every such answer seen. Were the extra brace deeper in, the keys after it would move up a level: the field checks below refuse
    // those, except a chart note key that is not a number, which cleanCharts drops (one note lost rather than the whole job failed).
    const at = Number(/after JSON at position (\d+)/.exec(String(e))?.[1] ?? -1);
    let end = at - 1;
    while (end >= 0 && /\s/.test(json[end] ?? '')) end--;
    if (at > 0 && json[at] === ',' && json[end] === '}') {
      try {
        return JSON.parse(json.slice(0, end) + json.slice(end + 1));
      } catch {
        // not that slip: report the first break, below
      }
    }
    // fastreel (engine/lib.mjs extractJson): a bare "position N" made M3 return the same broken JSON again; show it the spot.
    const pos = Number(/position (\d+)/.exec(String(e))?.[1] ?? -1);
    if (pos < 0) throw e;
    throw new Error(
      `${String(e)}. The JSON breaks here: «${json.slice(Math.max(0, pos - 90), pos)}⟨HERE⟩${json.slice(pos, pos + 40)}». A double quote inside a string must be written \\"`,
      { cause: e },
    );
  }
}

/**
 * M3 writes the severity keys loosely ("Shot 2", "shots 2", "shot_2", "LINES 1", "Asset Earth") and the values in any
 * case. Both are read as what they mean; a key that still names no note is refused later, as before.
 */
function normaliseSeverity(raw: unknown): unknown {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const obj = raw as Record<string, unknown>;
  const sev = obj.severity;
  if (sev === null || typeof sev !== 'object' || Array.isArray(sev)) return raw;
  const notes = (obj.notes ?? {}) as Record<string, unknown>;
  const assetIds = Object.keys(notes.assets ?? {});
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(sev)) {
    const m = /^\s*(shots?|lines?|assets?|charts?)[\s_:-]*(.+?)\s*$/i.exec(key);
    let name = key;
    if (m !== null) {
      const kind = (m[1] ?? '').toLowerCase().replace(/s$/, '');
      const rest = m[2] ?? '';
      name =
        kind === 'asset'
          ? `asset ${assetIds.find((id) => id.toLowerCase() === rest.toLowerCase()) ?? rest}`
          : `${kind === 'line' ? 'lines' : kind} ${rest}`;
    }
    const level: unknown =
      typeof value === 'string'
        ? value
            .trim()
            .toLowerCase()
            .replace(/[\s-]+/g, '_')
        : value;
    // Two raw keys that collapse to one: must_fix wins.
    out[name] = out[name] === 'must_fix' || level === 'must_fix' ? 'must_fix' : level;
  }
  return { ...obj, severity: out };
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const word = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
const real = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};

/**
 * One chart note as far as it can be used (#155): numbers written as text are numbers, a blank or null field is absent, a
 * line takes only a named shape. A place without a name or a number spoils the note (half a list of places would move the
 * dot to the wrong place); a note that says nothing usable is no note.
 */
function chartNote(raw: unknown): Record<string, unknown> | undefined {
  if (!isObj(raw)) return undefined;
  const out: Record<string, unknown> = {};
  for (const axis of ['x', 'y']) {
    const a = raw[axis];
    if (!isObj(a)) continue;
    const o: Record<string, unknown> = {};
    for (const f of ['name', 'low', 'high']) {
      const v = word(a[f]);
      if (v !== undefined) o[f] = v;
    }
    if (axis === 'x' && Array.isArray(a.places)) {
      const at = a.places.map((p) =>
        isObj(p) && word(p.name) !== undefined && real(p.at) !== undefined
          ? { name: word(p.name), at: real(p.at) }
          : null,
      );
      if (at.length === 0 || at.some((p) => p === null)) return undefined;
      o.places = at;
    }
    if (Object.keys(o).length > 0) out[axis] = o;
  }
  const dot = word(raw.dot);
  if (dot !== undefined) out.dot = dot;
  if (Array.isArray(raw.lines)) {
    const lines = raw.lines.map((l) =>
      isObj(l) && CHART_SHAPES.includes(word(l.shape) ?? '') ? { shape: word(l.shape) } : {},
    );
    if (lines.some((l) => 'shape' in l)) out.lines = lines;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * The charts of the notes, cleaned (#155): "charts" null or not a map, a key that is no shot of this cut, a note that is null
 * or unusable: each is dropped alone (the review is never refused, never asked again, for a chart note). The severity of a
 * dropped note goes with it. Keys may be "2", "shot 2" or "chart 2".
 */
function cleanCharts(raw: unknown, shots: number): unknown {
  if (!isObj(raw) || !isObj(raw.notes) || !('charts' in raw.notes)) return raw;
  const charts: Record<string, unknown> = {};
  if (isObj(raw.notes.charts)) {
    for (const [key, note] of Object.entries(raw.notes.charts)) {
      const m = /^\s*(?:shots?|charts?)?[\s_:-]*(\d+)\s*$/i.exec(key);
      const n = m === null ? 0 : Number(m[1]);
      const clean = chartNote(note);
      if (n >= 1 && n <= shots && clean !== undefined) charts[String(n)] = clean;
    }
  }
  const notes = { ...raw.notes };
  delete notes.charts;
  const severity = isObj(raw.severity)
    ? Object.fromEntries(
        Object.entries(raw.severity).filter(
          ([k]) => !/^chart /.test(k) || k.slice(6).trim() in charts,
        ),
      )
    : raw.severity;
  return {
    ...raw,
    notes: Object.keys(charts).length > 0 ? { ...notes, charts } : notes,
    ...(raw.severity === undefined ? {} : { severity }),
  };
}

/** What a template patch gets when the review gave no reason (#129): a missing reason never costs the entry. */
export const NO_REASON = 'no reason given';

const nonBlank = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v : undefined;

/**
 * The review's template_patch entries, each as a usable patch or as what is wrong with it (#129). A missing, null or
 * blank `reason` is no flaw: it gets NO_REASON. A patch is unusable without a section, a known op, or (append) a text,
 * or (replace) an `old`. A replace's text may be empty: that deletes `old`. `old` on an append is ignored.
 */
function sortPatches(raw: readonly unknown[]): { usable: unknown[]; unusable: UnusablePatch[] } {
  const usable: unknown[] = [];
  const unusable: UnusablePatch[] = [];
  for (const [i, entry] of raw.entries()) {
    const at = `template_patch[${String(i)}]`;
    const bad = (problem: string): void =>
      void unusable.push({ entry, problem: `${at}: ${problem}` });
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      bad('is not an object');
      continue;
    }
    const e = entry as Record<string, unknown>;
    const op = typeof e.op === 'string' ? e.op.trim().toLowerCase() : undefined;
    const section = nonBlank(e.section);
    const old = nonBlank(e.old);
    const body = typeof e.text === 'string' ? e.text : undefined;
    if (section === undefined) bad('has no section');
    else if (op !== 'append' && op !== 'replace') bad('op must be "append" or "replace"');
    else if (op === 'append' && nonBlank(body) === undefined) bad('is an append with no text');
    else if (op === 'replace' && body === undefined) bad('is a replace with no text');
    else if (op === 'replace' && old === undefined) bad('is a replace without old');
    else {
      usable.push({
        section,
        op,
        ...(op === 'replace' ? { old } : {}),
        text: body,
        reason: nonBlank(e.reason) ?? NO_REASON,
      });
    }
  }
  return { usable, unusable };
}

/** Review fields the harness fills in after the answer; the model's own values for them are ignored. */
const CODE_FIELDS = [
  'unusable_patches',
  'dropped_notes',
  'softened_notes',
  'dropped_shapes',
  'first_fact_errors',
] as const;

/**
 * The answer as a Review, with every note on a shot and asset of this cut. A template_patch entry that cannot be used
 * never makes the answer unusable and is never asked again (that would invite the model to drop a patch that blocks
 * approval): it is left out of `template_patch` and kept in `unusable_patches` (#129). A single entry sent as an object is read as a list of one.
 */
function readAnswer(json: string, shots: number, assetIds: readonly string[]): Review {
  const raw = cleanCharts(normaliseSeverity(parseJson(json)), shots);
  let input = raw;
  if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj: Record<string, unknown> = { ...raw };
    // Code writes these, never the model: a reviewer that sends its own "softened_notes" has verified nothing (D33), and
    // one that sends "dropped_notes" or "unusable_patches" is not a record of ours.
    for (const k of CODE_FIELDS) Reflect.deleteProperty(obj, k);
    const sent: unknown = obj.template_patch;
    const list = sent !== null && typeof sent === 'object' && !Array.isArray(sent) ? [sent] : sent;
    if (Array.isArray(list)) {
      const { usable, unusable } = sortPatches(list);
      obj.template_patch = usable;
      if (unusable.length > 0) obj.unusable_patches = unusable;
    } else if (
      sent !== undefined &&
      sent !== null &&
      nonBlank(sent) === undefined &&
      typeof sent === 'string'
    ) {
      // a blank string is absent, as before (record.ts isBlank)
    } else if (sent !== undefined && sent !== null) {
      // a string, number or boolean where a list belongs: one unusable entry
      obj.template_patch = [];
      obj.unusable_patches = [{ entry: sent, problem: 'template_patch is not a list' }];
    }
    input = obj;
  }
  const review = Review.parse(input);
  const { lines = {}, shots: shotNotes = {}, assets = {} } = review.notes;
  for (const k of [
    ...Object.keys(lines),
    ...Object.keys(shotNotes),
    ...Object.keys(review.notes.charts ?? {}),
  ]) {
    if (!/^\d+$/.test(k) || Number(k) < 1 || Number(k) > shots) {
      throw new Error(`notes name shot "${k}", but the shots are 1 to ${String(shots)}`);
    }
  }
  for (const id of Object.keys(assets)) {
    if (!assetIds.includes(id)) {
      throw new Error(`notes name asset "${id}", but the assets are: ${assetIds.join(', ')}`);
    }
  }
  const keys = noteKeys(review.notes);
  for (const k of Object.keys(review.severity ?? {})) {
    if (!keys.includes(k)) {
      throw new Error(
        `severity names "${k}", which is not a note; the notes are: ${keys.join(', ') || 'none'}`,
      );
    }
  }
  return review;
}

/**
 * D32 (#193): code drew the curve, so code settles what its shape is. A fact error that says only that the curve is not
 * S-shaped while it measurably is, and a chart correction that asks for the shape the line has, leave the review and are
 * kept in `dropped_shapes`. Every other fact error stays, also one that names the shape and anything else.
 */
export function dropFalseShapes(review: Review, charts: readonly unknown[]): Review {
  const dropped: NonNullable<Review['dropped_shapes']> = [];
  const measured = (chart: unknown): string => drawnShape(chart)?.text ?? '';
  const fact_errors = review.fact_errors?.filter((e) => {
    const n = /^\s*shot\s+(\d+)/i.exec(e)?.[1]; // falseShapeError refuses an error that names more than one
    const chart = n === undefined ? undefined : charts[Number(n) - 1];
    if (!falseShapeError(e, chart)) return true;
    dropped.push({ what: 'fact error', said: e, measured: measured(chart) });
    return false;
  });
  const severity = { ...review.severity };
  const notes = Object.entries(review.notes.charts ?? {}).flatMap(([k, note]) => {
    const chart = charts[Number(k) - 1];
    if (note.lines === undefined || !sameShape(note.lines, chart)) return [[k, note] as const];
    dropped.push({
      what: `chart ${k}`,
      said: JSON.stringify({ lines: note.lines }),
      measured: measured(chart),
    });
    const rest = { ...note };
    delete rest.lines;
    if (Object.keys(rest).length > 0) return [[k, rest] as const];
    Reflect.deleteProperty(severity, `chart ${k}`);
    return [];
  });
  if (dropped.length === 0) return review;
  return {
    ...review,
    fact_errors,
    notes: {
      ...review.notes,
      ...(review.notes.charts === undefined ? {} : { charts: Object.fromEntries(notes) }),
    },
    ...(review.severity === undefined ? {} : { severity }),
    dropped_shapes: dropped,
  };
}

const restateKey = (t: string): string =>
  t
    .toLowerCase()
    .replace(/[“”"'’‘`]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s.,;:]+$/, '')
    .trim();

/**
 * The fact errors whose "true" part only restates the claim (job 5 review 4: "the spoken line says X ...; true: X"): after
 * the "shot n, t:" prefix, the true part equals the claim or sits in it as whole words. Case, quotes and spacing are
 * ignored; "." "-" and "−" are kept, so "1.17 m" is not "11.7 m" and "-5 °C" is not "5 °C".
 */
export function restatingFactErrors(errors: readonly string[]): string[] {
  return errors.filter((e) => {
    const at = e.search(/;\s*true\s*:/i);
    if (at < 0) return false;
    const claim = restateKey(e.slice(0, at).replace(/^\s*shots?\s+[^:]*:\s*/i, ''));
    const truth = restateKey(e.slice(at).replace(/^;\s*true\s*:/i, ''));
    if (truth === '') return false;
    const escaped = truth.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(
      `(?<![\\p{L}\\p{N}.\\-\u2212,])${escaped}(?![\\p{L}\\p{N}.\\-\u2212])`,
      'u',
    ).test(claim);
  });
}

function problemOf(e: unknown): string {
  if (e instanceof z.ZodError) return z.prettifyError(e);
  return e instanceof Error ? e.message : String(e);
}

/**
 * One M3 vision review of a cut (design §6.4): the packet fastreel's review() builds, plus frames at each cue, a
 * full-size frame per shot, the fact sheet with its calcs, the writer's last fact-check flags, the gate lines and the
 * engine's rejections. One retry on an unusable answer; one re-ask when it approves while a blocking gate FAILs or
 * while it lists fact errors. Its must-fix notes are then checked once against the full-size frames (notecheck.ts).
 * Writes `review-<n>.json` (the answer without the notes the frames contradict) and the frames into `outDir`.
 */
export async function reviewCut(input: ReviewInput): Promise<ReviewResult> {
  const { cut } = input;
  const n = String(cut.cut);
  const plan = await readJson(path.join(cut.dir, 'plan.json'), PlanJson);
  const tl = await readJson(path.join(cut.dir, 'timeline.json'), TimelineJson);
  if (plan.shots.length !== tl.shots.length) {
    throw new Error(
      `${cut.dir}: plan.json has ${String(plan.shots.length)} shots, timeline.json ${String(tl.shots.length)}`,
    );
  }
  const assetIds = plan.assets.map((a) => a.id);
  const sheets = await assetSheets(cut.dir);
  if (assetIds.length > 0 && sheets.length === 0) throw new Error(`${cut.dir}: no assets.jpg`);

  const story = plan.story;
  const length = `Target length: ${String(plan.seconds)} s. This cut: ${tl.total.toFixed(1)} s, ${String(tl.shots.length)} shots. Cut ${n}.`;
  const question = story
    ? ` The question the reel answers: "${story.question}"; its answer: "${story.answer}".`
    : '';
  const sheetIntro =
    assetIds.length > 0
      ? ' First, the sheet of every asset (each tile is one asset):'
      : ' There are no assets in this reel: every shot draws everything itself, so put every visual fix in "shots" and leave "assets" empty.';
  const content: ContentBlock[] = [
    { type: 'text', text: `Brief: ${plan.brief}\n${length}${question}${sheetIntro}` },
  ];
  for (const f of sheets) content.push(await jpeg(f));
  if (assetIds.length > 0) {
    content.push({
      type: 'text',
      text: `Each tile is labelled "asset: pose"; characters share one scale. Asset ids: ${assetIds.join(', ')}`,
    });
  }

  const name = input.name ?? `review-${n}`;
  const stripDir = path.join(input.outDir, name);
  await mkdir(stripDir, { recursive: true });
  const checked: CheckedShot[] = [];
  for (const [i, s] of tl.shots.entries()) {
    const p = plan.shots[i];
    if (p === undefined) throw new Error(`plan.json: no shot ${String(i + 1)}`);
    const file = path.join(stripDir, `shot${String(i + 1)}.jpg`);
    const { frames, cue } = framesOf(s);
    await strip(
      cut.reelPath,
      frames.map((f) => s.start + f.t),
      file,
    );
    // the frame where the cue's change has landed (the middle one without a cue), at full size for small text
    const read = frames.find((f) => f.label.startsWith('cue +')) ?? {
      t: s.dur * 0.55,
      label: '55%',
    };
    const full = path.join(stripDir, `shot${String(i + 1)}-full.jpg`);
    await fullFrame(cut.reelPath, s.start + read.t, full);
    const lines = s.lines
      .map((l) => `${l.who}: "${l.text}" (${l.start.toFixed(1)}-${l.end.toFixed(1)} s)`)
      .join(' | ');
    const at = frames.map((f) => `${f.t.toFixed(2)} s (${f.label})`).join(', ');
    const shape = drawnShape(p.chart)?.text;
    checked.push({
      dur: s.dur,
      at: frames.map((f) => f.t),
      lines: `Lines: ${lines}`,
      uses: p.uses ?? [],
      ...(shape === undefined ? {} : { measured: shape }),
    });
    const said = chartSentences(p.chart);
    const chartText =
      said.length > 0
        ? `\nThe chart this shot declares says (judge it against the fact sheet and the lines, see Charts):\n${said.map((t, k) => `${String(k + 1)}. ${t}`).join('\n')}${shape === undefined ? '' : `\nMeasured by code on the curve it draws, so certain: ${shape}`}`
        : '';
    content.push(
      {
        type: 'text',
        text: `Shot ${String(i + 1)} (${s.dur.toFixed(1)} s, ${s.start.toFixed(1)}-${(s.start + s.dur).toFixed(1)} s of the reel).${p.point ? ` Point: ${p.point}` : ''} Plan storyboard (what the plan asked for; it may be outdated, judge the frames): ${p.idea}${chartText}\nLines (times from the shot's start): ${lines}\nThis shot has ${cue}. ${String(frames.length)} separate vertical frames, left to right, at ${at}:`,
      },
      await jpeg(file),
      {
        type: 'text',
        text: `Shot ${String(i + 1)} at ${read.t.toFixed(2)} s (${read.label}), full size, to read every label and number:`,
      },
      await jpeg(full),
    );
  }

  const facts = story?.facts ?? [];
  const payoff = story?.payoff === undefined ? '' : ` (the payoff: ${story.payoff})`;
  const rejections = [
    ...input.failing.map(
      (f) =>
        `shipped failing: ${f.step}: ${f.reason}${f.cut === cut.cut ? '' : ` (this code is unchanged since cut ${String(f.cut)}, where it failed)`}`,
    ),
    ...cut.rejections,
  ];
  const flagged = await factCheckProblems(cut.workDir);
  content.push({
    type: 'text',
    text: [
      facts.length > 0
        ? `Fact sheet the script was written from${payoff}. A "calc" is the arithmetic the writer did for a derived fact; it can be wrong (a wrong number, factor or unit):\n${facts.map((f) => `- ${f.id}${f.source ? ` [${f.source}]` : ''}: ${f.text}${f.calc === undefined ? '' : ` [calc: ${f.calc}]`}`).join('\n')}`
        : 'Fact sheet: none.',
      flagged.length > 0
        ? `The writer's last fact check flagged these claims; the lines were then rewritten or kept, so each may be fixed, still said or shown, or a wrong flag (the brief wins):\n${flagged.map((f) => `- ${f}`).join('\n')}`
        : "The writer's last fact check flagged nothing.",
      input.gates.length > 0
        ? `Measured gates:\n${input.gates.map((g) => `- ${gateLine(g)}`).join('\n')}`
        : 'Measured gates: none.',
      rejections.length > 0
        ? `Engine rejections while this cut was built:\n${rejections.map((r) => `- ${r}`).join('\n')}`
        : 'Engine rejections: none.',
      ...((cut.kitHoles ?? []).length > 0
        ? [
            `The kit leaves these places unpainted, so the stage colour shows there (a notes round cannot repair the kit; judge each in the frames, and mention it in your notes only if it hurts the picture):\n${(cut.kitHoles ?? []).map((h) => `- ${h}`).join('\n')}`,
          ]
        : []),
      'Return only the JSON object.',
    ].join('\n\n'),
  });

  const charts = plan.shots.some((s) => chartSentences(s.chart).length > 0)
    ? `\n\n${(await readFile(CHART_PROMPT_FILE, 'utf8')).trim()}`
    : '';
  const system = `${(await readFile(PROMPT_FILE, 'utf8')).trim()}${charts}\n\nJudge the cut against the template it was made with:\n\n${await templateGuide(input.templatesDir, input.template)}${await referenceBlock(cut.workDir)}`;
  const blocking = input.gates.filter((g) => g.mode === 'block' && !g.pass).map(gateLine);
  const messages: Message[] = [{ role: 'user', content }];
  const calls: HarnessCall[] = [];
  let retried = false;
  let reasked = false;
  let restated: string[] = [];
  let restatedAsked = false;
  let firstFactErrors: string[] | undefined;
  for (;;) {
    const res = await input.m3({ step: name, system, messages });
    calls.push({
      step: name,
      tokens_in: res.usage.input + res.usage.cached,
      tokens_out: res.usage.output,
      usd: res.usd,
    });
    let review: Review;
    try {
      review = dropFalseShapes(
        readAnswer(res.text, tl.shots.length, assetIds),
        plan.shots.map((s) => s.chart),
      );
    } catch (e) {
      if (retried)
        throw new Error(`review of cut ${n}: no usable answer twice: ${problemOf(e)}`, {
          cause: e,
        });
      retried = true;
      messages.push(
        { role: 'assistant', content: res.text || '(empty)' },
        { role: 'user', content: `Not usable: ${problemOf(e)}. Return only the JSON object.` },
      );
      continue;
    }
    const wrong = review.fact_errors ?? [];
    if (restated.length === 0 && !restatedAsked) {
      const same = restatingFactErrors(wrong);
      if (same.length > 0) {
        restatedAsked = true;
        restated = same;
        firstFactErrors = [...wrong];
        const list = same
          .map((e) => `- fact error ${String(wrong.indexOf(e) + 1)}: ${e}`)
          .join('\n');
        messages.push(
          { role: 'assistant', content: res.text },
          {
            role: 'user',
            content: `Your true part restates the claim in:\n${list}\nFor each: state what is wrong on screen or in the lines and the correct value. Remove it only if nothing shown or said is wrong. Return the JSON object again.`,
          },
        );
        continue;
      }
    }
    if (review.approve && (blocking.length > 0 || wrong.length > 0) && !reasked) {
      reasked = true;
      const why = [
        ...(blocking.length > 0
          ? [`these [block] gates FAIL:\n${blocking.map((l) => `- ${l}`).join('\n')}`]
          : []),
        ...(wrong.length > 0
          ? [`you listed fact errors:\n${wrong.map((l) => `- ${l}`).join('\n')}`]
          : []),
      ];
      messages.push(
        { role: 'assistant', content: res.text },
        {
          role: 'user',
          content: `approve is not allowed: ${why.join('\nand ')}\nReturn the JSON object again, with notes that fix them where the reel can.`,
        },
      );
      continue;
    }
    if (firstFactErrors !== undefined) review = { ...review, first_fact_errors: firstFactErrors };
    const step = `${name}-notes`;
    const check = await dropContradicted({
      review,
      shots: checked,
      gates: blocking,
      sheets: await Promise.all(sheets.map(jpeg)),
      frame: async (i, t) => {
        const file = path.join(stripDir, `shot${String(i + 1)}-${t.toFixed(2)}s.jpg`);
        await fullFrame(cut.reelPath, (tl.shots[i]?.start ?? 0) + t, file);
        return existsSync(file) ? jpeg(file) : null; // past the film's last frame ffmpeg writes none
      },
      step,
      m3: input.m3,
    });
    review = check.review;
    if (check.result !== null) {
      calls.push({
        step,
        tokens_in: check.result.usage.input + check.result.usage.cached,
        tokens_out: check.result.usage.output,
        usd: check.result.usd,
      });
    }
    const file = path.join(input.outDir, `${name}.json`);
    await writeFile(`${file}.tmp`, `${JSON.stringify(review, null, 2)}\n`);
    await rename(`${file}.tmp`, file);
    return { review, file, reasked, restated, calls, usd: calls.reduce((a, c) => a + c.usd, 0) };
  }
}
