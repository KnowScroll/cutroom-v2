// Types for what test/ imports from engine/writer.mjs (engine/ is plain JavaScript and tsconfig has no allowJs).

export interface Fact {
  id: string;
  text: string;
  source: 'reference' | 'brief' | 'general' | 'derived' | 'supplied';
  calc?: string;
  quote?: string;
}
export interface FactSheet {
  facts: Fact[];
  question: string;
  answer: string;
  payoff: string;
  yardstick?: string;
  need?: unknown[];
}
// a problem message; a soft one carries `soft`, and `drop` names the fact (or "yardstick") dropped after the last try
export interface Problem {
  toString(): string;
  readonly soft?: true;
  readonly drop?: string;
}
export function factErrors(
  f: FactSheet,
  E: {
    brief: string;
    hasRef: () => boolean;
    numbersNotIn: (texts: string[]) => string[];
    refBlock?: () => string;
    supplied?: SuppliedFact[] | null;
  },
): Problem[];
export interface SuppliedFact {
  id: string;
  text: string;
}
// research off: supplied facts get their exact text and source "supplied"; keepSupplied also drops the other non-derived facts
export function pinSupplied(f: FactSheet, supplied: SuppliedFact[]): FactSheet;
// M3 reads the caller's ids as short aliases s1, s2, ... (supplied order); code maps them back before the sheet is checked
export function aliasOf(i: number): string;
export function aliasable(supplied?: SuppliedFact[] | null): boolean;
export function aliasText(text: string, supplied: SuppliedFact[]): string;
export function unaliasAnswer<T>(o: T, supplied: SuppliedFact[]): T;
// the sheet's aliases become the caller's ids and a repeated supplied fact is dropped (the first stays)
export function unaliasSheet(f: FactSheet, supplied: SuppliedFact[]): FactSheet;
export function keepSupplied(
  f: FactSheet,
  supplied: SuppliedFact[],
): { f: FactSheet; gone: string[] };
export function numbersNotInSource(src: string, texts: string[]): string[];
// the brief without the intake's Audience / Goal / Tone lines
export function requestOf(brief: string): string;
// a review's new lines for shot i through the script's line checks (numbers against the sheet and the request in `brief`); a
// problem without `soft` rejects them
export function lineNoteErrors(
  shots: { lines?: Line[]; cue?: { word?: string } }[],
  i: number,
  lines: Line[],
  facts: { text: string }[] | null,
  budget: number,
  brief?: string,
): Problem[];

export interface Message {
  role: string;
  content: string;
}
export interface WriterEnv {
  brief: string;
  /** The caller's facts when research is off (the sheet holds only these plus derived facts), else null or absent. */
  supplied?: SuppliedFact[] | null;
  seconds: number;
  budget: number;
  m3: (
    step: string,
    system: string,
    messages: Message[],
    maxTokens: number,
    efforts?: string[],
  ) => Promise<string>;
  prompt: (name: string) => string;
  guide: (...sections: string[]) => string;
  checks: () => Record<string, string>;
  range: (s: string | undefined) => [number, number] | null;
  list: (s: string | undefined) => string[];
  ckSave: (name: string, data: unknown) => void;
  ckLoad: (name: string) => string | null;
  log: (msg: string) => void;
  extractJson: (text: string) => unknown;
  refBlock: () => string;
  hasRef: () => boolean;
  addArticles: (needs: unknown[]) => Promise<number>;
  numbersNotIn: (texts: string[]) => string[];
  voiceGuide: string;
  voiceModel: string;
  feels: string;
  wpsOf: (p: unknown) => number;
  padOf: (shots: unknown[]) => number;
}
export interface Line {
  who: string;
  text: string;
  tone?: string;
}
export interface FactCheckProblem {
  shot?: number | string;
  kind?: string;
  claim?: string;
  problem?: string;
  fix?: string;
  unused?: boolean;
  dropped?: boolean;
}
export interface Story {
  facts: Fact[];
  idea?: string;
  takeaway?: string;
  missing?: string;
  voice_model?: string;
  wps?: number;
  shots: { point?: string; facts?: string[]; lines: Line[]; see?: string; cue?: { word?: string; show?: string } }[];
  review?: {
    factcheck2?: { problems?: FactCheckProblem[] } | null;
    fixed2?: FactCheckProblem[];
    revised?: boolean;
    spine_rebuilt?: boolean;
  };
}
export function createWriter(E: WriterEnv): { writeStory: () => Promise<Story> };

// a shot's picture around its speech: seconds before its first line, after its last, between two lines, and the last shot's tail
export interface Pad {
  lead: number;
  tail: number;
  breath: number;
  end: number;
  /** least silence after the line the cue lands in ("land: 1.2") */
  land?: number;
  /** "breath" was set by the template: no pause between lines is shorter */
  least?: boolean;
}
export const PAD: Pad;
export function padding(checks?: Record<string, string>): Pad;
export interface TimedShot {
  lines?: { text?: string; gap_before?: number | null }[];
  hold?: number;
  device?: string;
  chart?: unknown;
  cue?: { word?: string };
}
export function wordCap(seconds: number, checks?: Record<string, string>): number;
/** A sentence the writer is asked to fix; `soft` problems never end a run. */
export type StoryProblem = string | (string & { soft?: boolean });
/** Too many of the fact sheet's own long words in the narration (soft). */
export function textbookErrors(
  shots: { lines?: { who: string; text: string }[] }[],
  f: { facts?: { text: string }[] } | null,
  request?: string,
): string[];
/** The most steps a Reel of this length has room for. */
export function stepsFor(seconds: number, most?: number): number;
export function stepErrors(sp: unknown, n: number, facts?: number, own?: { steps?: string[]; beats?: string[]; charts?: boolean }): StoryProblem[];
/** One question about the viewer, and no second topic running along (soft). */
export function focusErrors(sp: unknown, request?: string): StoryProblem[];
/** Whether the facts are about how much of one thing goes with how much of another. */
export function wantsPicture(f: { facts?: { text: string }[] } | null, seconds: number): boolean;
export function roomErrors(
  shots: { lines: { who: string; text: string }[] }[],
  most?: number,
): StoryProblem[];
export function shotTimes(
  s: TimedShot,
  secs: number[],
  pad: Pad,
  last: boolean,
): { lines: { start: number; end: number }[]; dur: number };
export function silenceOf(shots: TimedShot[], pad: Pad): number;
export function rateMoved(
  story: { wps?: number; voice_model?: string } | null | undefined,
  wps: number,
  model: string,
): boolean;
/** charts: explained: only the "picture" shot may say graph, chart, curve or axes in its lines (#182). */
export function graphWordErrors(shots: { beat?: string; lines?: Line[] }[]): Problem[];
export function repeatErrors(shots: { lines?: Line[] }[]): Problem[];
export function spokenErrors(shots: { lines?: Line[] }[], facts: { text: string }[]): Problem[];
