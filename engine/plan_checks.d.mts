// Types for what test/ imports from engine/plan_checks.mjs (engine/ is plain JavaScript and tsconfig has no allowJs).

export interface PlanAsset {
  id: string;
  kind?: string;
  description?: string;
  params?: unknown[];
  states?: unknown[];
}
// the plan as M3 wrote it: its stated subject, its assets (the hero first) and the cast each asset shows
export interface DraftPlan {
  subject?: { name?: string; asset?: string };
  assets: PlanAsset[];
  cast?: Record<string, { asset?: string | null }>;
}
// problems with the subject binding, each a message for the planner; d3: a 3D reel, whose subject need not be the first asset;
// supplied: the caller's facts (research off), whose words may name the subject too
export function subjectErrors(p: DraftPlan, brief: string, opts?: { d3?: boolean; supplied?: { id: string; text: string }[] | null }): string[];
// problems with the places the shot ideas name ("MARKER at Name [lon, lat]", LINE ends, RING centres, LABELs), from Wikipedia
export function placeErrors(p: { shots: { idea: string }[] }): Promise<string[]>;

export interface PosePlan {
  shots?: { carry?: { thing?: string | undefined; look?: { pose?: string | undefined } | undefined }[] | undefined }[];
}
export interface PoseEntry {
  name: string;
  look?: string;
  shots?: number[];
}
// the pose names the plan promised a character: its "pose" param's values and the poses its shots carry across a cut
export function requiredPoses(plan: PosePlan, asset: PlanAsset): string[];
export function poseValues(allowed: unknown): string[];
export function carriedPoses(plan: PosePlan, asset: PlanAsset): string[];
export function carriedFirst<T extends { name: string }>(plan: PosePlan, asset: PlanAsset, poses: T[] | undefined): T[];
// one message per required pose the poses reply leaves out
export function droppedPoseErrors(id: string, required: string[], poses: { name?: string }[] | undefined): string[];
// the reply's poses with every required pose back in (made from the plan when the reply has none); at most 6 unless more are required
export function keepRequiredPoses(plan: PosePlan, asset: PlanAsset, required: string[], poses: PoseEntry[] | undefined): PoseEntry[];
// what the shot before planned to show at the cut, only when it carries something into this shot; '' otherwise
export function previousShotShows(prev: { idea?: string; demo?: { end?: string }; carry?: unknown[] } | undefined): string;

export interface CarryShot {
  lines?: { text: string }[];
  carry?: unknown; // a list of entries, {label} among them; anything else is the plan's mistake, reported by the carry check
}
// one message per carried-out label whose words the shot's lines (and the labels carried in) never say; the last shot is not checked
export function carryLabelErrors(shots: CarryShot[]): string[];
export interface BoardShot extends CarryShot {
  idea?: string;
  see?: string;
  demo?: { how?: string; start?: string; end?: string } | undefined;
}
// one message per board, tag or label text a shot's idea or demo orders whose words its lines never say (#182); same word rule as the stage
export function boardTextErrors(shots: BoardShot[]): string[];
// the longest whole phrase (cut at punctuation) the lines say, kept only when it still says the same: two words or more, half of the original's meaningful words, no negation dropped; '' otherwise
export function mendedText(text: string, said: string[]): string;
// the longest stretch of a text's words that the said words cover; '' when none
export function saidRun(text: string, said: string[]): string;
// the words shot i's lines (and the labels carried in) say
export function saidIn(shots: CarryShot[], i: number): string[];
export function unsaidWords(label: string, said: string[]): string[];
export const BOARD_AT: RegExp;
export function orderedTexts(shot: BoardShot): { text: string; field: string }[];
// whether a fix note speaks of labels or numbers (a keyword, or a figure with commas)
export function notesChangeLabels(note: string | undefined): boolean;
// whether the note names the label: its number text, or the label as written
export function labelNamed(label: string, note: string | undefined): boolean;
// the labels carried out of shot i (0-based) that its lines and the labels carried in never say
export function unsaidCarryLabels(shots: CarryShot[], i: number): string[];
// drops the label entries drop(label) accepts from the carries on shot k's (0-based) boundaries, in place; redraw: the 1-based shots that started with a dropped label
// the redrawn shots' (1-based) carried-out labels that are no longer said are dropped too, down the chain; onDrop(shot, result) per shot that lost labels
export function settleCarries(
  shots: CarryShot[],
  redraw: number[],
  onDrop: (shot: number, result: { dropped: string[]; redraw: number[]; settle: number[] }) => void,
): void;
export function dropLabelCarries(
  shots: CarryShot[],
  k: number,
  drop?: (label: string) => boolean,
  sides?: ('in' | 'out')[],
): { dropped: string[]; redraw: number[]; settle: number[] };
// the carry overrides of one fix round: drops and the neighbour notes (see the engine); returns the 0-based shots whose carry changed
export function overrideCarries(
  shots: (CarryShot & { code?: string })[],
  shotNotes: Record<string, string>,
  relined: Iterable<number>,
  recheck: Set<number>,
  log?: (line: string) => void,
): { recarried: Set<number> };
// the errors of a drawing in the order they should be fixed (runtime, layout, unknown, text, timing and motion, finish); none dropped
export function orderErrors(errors: string[]): string[];
// engine/prompts/simpler.txt filled with the remaining errors (ordered) and the must-stay lines
export function simplerRequest(template: string, errors: string[], keep: string[]): string;


export interface ChartAxis {
  name?: string;
  low?: string;
  high?: string;
  places?: { name?: string; at?: number }[];
}
export interface ChartLine {
  name?: string;
  shape?: string;
  points?: number[][];
  mid?: number;
  colour?: string;
}
// one shot's chart as the plan declares it (template check "charts: explained"); h.chart draws it
export interface Chart {
  x?: ChartAxis;
  y?: ChartAxis;
  lines?: ChartLine[];
  dot?: string;
  simple?: { marks: { at: number; label: string }[]; says: string; candidate?: { means: string; marks: string[] } };
  means?: string;
  marks?: string[];
}
// problems with the declared charts: an axis without a name or ends, lines without a legend, words nobody says and no fact states
export function chartErrors(
  shots: { idea?: string; chart?: Chart | undefined }[],
  opts?: { lines?: string[]; facts?: string[]; max?: number },
): string[];
// problems with the journey strip: its stops, and each shot's stop number and background (template check "journey: strip")
export function journeyErrors(
  p: { journey?: string[]; shots: { stop?: unknown; background?: string }[] },
  lines?: string[],
): string[];
// the palette names the strip, tags, boards and charts are coloured by, missing or not a hex colour
/** "close hero width": every shot's `view` is wide, middle or close, and it changes. */
export function viewErrors(plan: unknown): string[];
export function roleErrors(palette: Record<string, string> | undefined): string[];
// the hero carried over a cut smaller than the template's "hero width" allows
export function carriedHeroErrors(
  p: {
    assets: { id: string; w: number; h: number }[];
    shots: { chart?: Chart; carry?: { thing?: string; scale?: number }[] }[];
  },
  width: number[] | null,
): string[];

// the sentence a shot writer gets when the hero is carried out at a place outside its payoff band: centre first, carry last
export function centreFirstNote(dur: number, hold?: number, band?: number[] | null): { t55: number; arrive: number; text: string };
// the carry entry that puts the hero on screen largest (null when the shot carries it nowhere)
export function heroCarryOut(carry: unknown, id: string | null): { thing: string; x: number; y: number; scale: number } | null;
// true when one of the errors says the drawing does not compile or run (a syntax or runtime error, a kit or 3D builder that returns nothing, a blank drawing)
export function cannotRun(errors: string[]): boolean;
// the lines of what a shot must keep when it is drawn again simpler; null for 3D and low-poly reels (they keep the plain retry text)
export function mustStay(o: {
  s: { beat?: string; chart?: unknown; view?: string; cue?: { word?: string; show?: string }; uses?: string[]; carry?: unknown[]; demo?: { start?: string; end?: string } };
  i: number;
  prev?: { carry?: unknown[] };
  notes?: string | null;
  hero: string | null;
  scenery?: string[];
  ck?: Record<string, string | undefined>;
  carryNote?: string;
  carried: (list: unknown[] | undefined) => string;
  speakers?: string[];
  mine?: string[][];
  d3?: boolean;
  /** the journey strip is drawn over this Reel */
  strip?: boolean;
}): string[] | null;
/** The template's checks as they hold for one shot (chart, close view, puzzle). */
export function shotChecks(
  ck?: Record<string, string | undefined>,
  s?: { beat?: string; chart?: unknown; view?: string },
): Record<string, string | undefined>;
/** A prompt without the h.graph lines. */
export function withoutGraph(text: string): string;
// the engine's words for a carry list
export function carried(list: unknown[] | undefined): string;
// true when the errors say the drawing draws nothing in its first state (it runs, so it is the last resort to ship)
export function drawsNothing(errors: string[]): boolean;
export const CHART_SHAPES: readonly string[];
/** [shot seconds asked over, seconds without a change that are too many, share of the frame that counts as a change]. */
export const STILL: readonly number[];
export function stillRemark(g: { from: number; to: number; gap: number }, dur: number): string;
export function askStillOnce<
  R extends { ok: boolean; still?: { from: number; to: number; gap: number } | null; errors: string[] },
>(
  validate: (code: string) => Promise<R>,
  dur: number,
  log?: (line: string) => void,
): { validate: (code: string) => Promise<R | (R & { soft: true })> };

export const BG_RUN_S: number;
// a crop of the same place for each shot (null: as drawn) so that no background stays over BG_RUN_S seconds in a row (#182)
export function bgCrops(shots: { background?: string; dur?: number }[]): ({ z: number; dx: number; dy: number } | null)[];
