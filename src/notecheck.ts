import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import type { ContentBlock, M3Request, M3Result } from './minimax.ts';
import { mustFixNotes, noteText, type Review } from './record.ts';

const PROMPT_FILE = new URL('./prompts/notecheck.txt', import.meta.url);

/** Full-size frames sent for one shot's note. */
const FRAMES_PER_NOTE = 4;
/** Two times closer than this show the same picture. */
const SAME_FRAME_S = 0.25;
/** The last frame sent of a shot: the film may end a little before its last shot's planned end. */
const END_S = 0.1;

const Answer = z.object({
  checks: z.array(
    z.object({
      key: z.string(),
      frames_show: z.string(),
      verdict: z.string().transform((v) => v.trim().toLowerCase()),
    }),
  ),
});

export interface CheckedShot {
  dur: number;
  /** Seconds into the shot where the review's strip took its frames, in time order. */
  at: readonly number[];
  /** What the shot says, for the model to place the frames. */
  lines: string;
  /** The assets the plan shows in this shot. */
  uses: readonly string[];
  /** What code measured of the curve this shot's chart draws. */
  measured?: string;
}

/**
 * The times (seconds into the shot) whose frames settle a note: the ones it names itself ("at 6.75 s", "0.4-2.5 s"), then
 * the strip's from the last back, since the cue and what follows it are where a change shows. At most FRAMES_PER_NOTE.
 */
export function noteTimes(note: string, shot: Pick<CheckedShot, 'dur' | 'at'>): number[] {
  const last = Math.max(0, shot.dur - END_S);
  const named = [
    ...note.matchAll(
      /(?<![+\d.]\s?)(\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:\.\d+)?))?\s*(?:s|secs?|seconds?)\b/g,
    ),
  ]
    .flatMap((m) => [m[1], m[2]])
    .filter((t) => t !== undefined)
    .map(Number)
    .filter((t) => t <= shot.dur)
    .map((t) => Math.min(t, last))
    .slice(0, 3);
  const out: number[] = [];
  for (const t of [...named, ...[...shot.at].reverse()]) {
    if (out.length < FRAMES_PER_NOTE && out.every((o) => Math.abs(o - t) >= SAME_FRAME_S)) {
      out.push(t);
    }
  }
  return out.sort((a, b) => a - b);
}

export interface NoteCheckInput {
  review: Review;
  shots: readonly CheckedShot[];
  /** The cut's blocking gate FAILs as the review saw them: measured by code, so certain (a note may name their cause). */
  gates?: readonly string[];
  /** The asset sheet's pages, for notes on an asset. */
  sheets: readonly ContentBlock[];
  /** The reel's frame at `t` seconds into shot `i` (0-based), full size; null when the film has none there. */
  frame: (i: number, t: number) => Promise<ContentBlock | null>;
  step: string;
  m3: (req: M3Request) => Promise<M3Result>;
}

/**
 * D30 (#190), D33: before a must-fix note blocks a cut it is checked once against the full-size frames it talks about, all
 * notes in one call. A note the frames contradict leaves `notes` and is kept in `dropped_notes` with what the frames show;
 * one whose fault is real but small or medium (the meaning survives) becomes `polish` (`softened_notes`), and no word in it
 * can make it block again. "true", "unclear", a note the answer skips, and an answer that cannot be used leave the note
 * blocking. Only shot and asset notes are checked: fact errors, gate FAILs, changed lines and chart corrections are never
 * dropped here. `result` is null when there was nothing to check, so no call was made.
 */
export async function dropContradicted(
  input: NoteCheckInput,
): Promise<{ review: Review; result: M3Result | null }> {
  const { review, shots } = input;
  const keys = mustFixNotes(review).filter((k) => /^(shot|asset) /.test(k));
  if (keys.length === 0) return { review, result: null };

  const content: ContentBlock[] = [];
  const add = (text: string): void => void content.push({ type: 'text', text });
  const gates = input.gates ?? [];
  if (gates.length > 0) {
    add(
      `Measured by code on this cut, so certain: these [block] gates FAIL and stop the reel until fixed:\n${gates.map((g) => `- ${g}`).join('\n')}`,
    );
  }
  const addFrames = async (i: number, times: readonly number[]): Promise<void> => {
    for (const t of times) {
      const frame = await input.frame(i, t);
      if (frame === null) continue;
      add(`Shot ${String(i + 1)} at ${t.toFixed(2)} s:`);
      content.push(frame);
    }
  };
  let sheetSent = false;
  for (const key of keys) {
    const note = noteText(review.notes, key);
    const id = key.slice(key.indexOf(' ') + 1);
    if (key.startsWith('shot ')) {
      const i = Number(id) - 1;
      const shot = shots[i];
      if (shot === undefined) throw new Error(`a note names ${key}, which this cut does not have`);
      add(
        `NOTE "${key}": ${note}\nThe shot is ${shot.dur.toFixed(1)} s long. ${shot.lines}${shot.measured === undefined ? '' : `\nMeasured by code on the chart's curve, so certain: ${shot.measured}`}`,
      );
      await addFrames(i, noteTimes(note, shot));
      continue;
    }
    add(`NOTE "${key}" (about the drawing of the asset "${id}"): ${note}`);
    if (!sheetSent) {
      add('The sheet of every asset, each tile labelled "asset: pose":');
      content.push(...input.sheets);
      sheetSent = true;
    }
    const used = shots.findIndex((s) => s.uses.includes(id));
    const shot = shots[used];
    if (shot !== undefined) await addFrames(used, shot.at.slice(-2));
  }
  add('Return only the JSON object.');

  const result = await input.m3({
    step: input.step,
    system: (await readFile(PROMPT_FILE, 'utf8')).trim(),
    messages: [{ role: 'user', content }],
    maxTokens: 4000,
  });
  const dropped: Record<string, { note: string; frames_show: string }> = {};
  const softened: Record<string, { frames_show: string }> = {};
  for (const c of readChecks(result.text)) {
    const key = keys.find((k) => k.toLowerCase() === c.key.trim().toLowerCase());
    const frames_show = c.frames_show.trim();
    if (key === undefined || frames_show === '') continue;
    if (c.verdict === 'contradicted') {
      dropped[key] = { note: noteText(review.notes, key), frames_show };
    } else if (c.verdict === 'small') softened[key] = { frames_show };
  }
  return { review: soften(without(review, dropped), softened), result };
}

function soften(review: Review, softened: Record<string, { frames_show: string }>): Review {
  const keys = Object.keys(softened);
  if (keys.length === 0) return review;
  const polish = Object.fromEntries(keys.map((k) => [k, 'polish' as const]));
  return {
    ...review,
    severity: { ...review.severity, ...polish },
    softened_notes: softened,
  };
}

function readChecks(text: string): z.infer<typeof Answer>['checks'] {
  try {
    const json: unknown = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    return Answer.parse(json).checks;
  } catch {
    return []; // unusable: every note stays and still blocks
  }
}

function without(
  review: Review,
  dropped: Record<string, { note: string; frames_show: string }>,
): Review {
  if (Object.keys(dropped).length === 0) return review;
  const keep = <T>(kind: string, notes: Record<string, T> | undefined) =>
    notes === undefined
      ? undefined
      : Object.fromEntries(Object.entries(notes).filter(([id]) => !(`${kind} ${id}` in dropped)));
  const severity =
    review.severity === undefined
      ? undefined
      : Object.fromEntries(Object.entries(review.severity).filter(([k]) => !(k in dropped)));
  return {
    ...review,
    notes: {
      ...review.notes,
      shots: keep('shot', review.notes.shots),
      assets: keep('asset', review.notes.assets),
    },
    severity,
    dropped_notes: dropped,
  };
}
