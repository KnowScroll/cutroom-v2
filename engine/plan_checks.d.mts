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
  carry?: { label?: string | null | undefined }[] | undefined;
}
// one message per carried-out label whose words the shot's lines (and the labels carried in) never say; the last shot is not checked
export function carryLabelErrors(shots: CarryShot[]): string[];
// whether a fix note changes a shot's labels or numbers
export function notesChangeLabels(note: string | undefined): boolean;
// drops the label entries of the carries on shot k's (0-based) two boundaries, in place; redraw: the 1-based shots that started with a dropped label
export function dropLabelCarries(shots: CarryShot[], k: number): { dropped: string[]; redraw: number[] };
// of two failing attempts the one with fewer errors, a tie to the newer
export function fewerErrors<T extends { errors: string[] }>(kept: T | null, next: T): T;
