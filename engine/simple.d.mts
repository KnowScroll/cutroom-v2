export interface SimpleShot {
  background?: string;
  beat?: string;
  idea?: string;
  uses?: string[];
  view?: string;
  cue?: { word?: string; show?: string };
  demo?: { start?: string; end?: string };
  carry?: { thing?: string; label?: string; look?: Record<string, unknown> }[];
  chart?: unknown;
  simple?: { why: string };
  lines: { who: string; text: string }[];
}
export interface SimpleAsset {
  id: string;
  kind?: string;
  w?: number;
  h?: number;
  ready?: string;
  description?: string;
  params?: { name: string; type?: string; description?: string }[];
  states?: Record<string, unknown>[];
  looks?: Record<string, unknown>[];
  poses?: { name: string; shots?: number[] }[];
}
export interface SimplePlan {
  assets: SimpleAsset[];
  shots: SimpleShot[];
  cast?: Record<string, { asset?: string }>;
  style?: { palette?: Record<string, string>; font?: string; backgrounds?: { name: string; description?: string; plain?: boolean }[] };
}
export interface SimpleLabel {
  text: string;
  l: number;
  k: number;
}
export interface SimpleAction {
  from: Record<string, unknown>;
  moves: { l: number; k: number; n?: number; to: Record<string, unknown> }[];
  gives?: { move: number; had: number };
}
export const SIMPLE_IDEA: string;
/** Each entry is one way to label the shot: its labels, shown one after the other. */
export function labelOf(shot: SimpleShot, moves?: SimpleAction['moves']): SimpleLabel[][];
export function mainSubject(plan: SimplePlan, shot: SimpleShot): SimpleAsset;
export function actionOf(a: SimpleAsset, shot: SimpleShot, i: number, plan: SimplePlan, who?: string | null): SimpleAction;
export function simplifyPlan(plan: SimplePlan, i: number, why: string, pinned?: boolean): SimpleShot;
/** The code of a simple 2D shot, one entry per layout, the preferred one first. */
export function shotCandidates(o: {
  plan: SimplePlan;
  i: number;
  checks: Record<string, string>;
  own: Record<string, string>;
  boxes: Record<string, { fx: number; fy: number; ox: number; oy: number }>;
  strip?: boolean;
}): { label: string[] | null; background: string; cell: boolean; code: string }[];
export function plainAsset(a: SimpleAsset, palette?: Record<string, string>): { w: number; h: number; code: string };
/** What a place certainly is, from its own name and description: in a body, outdoors, or null when that is not certain. */
export function placeKind(b: {
  name: string;
  description?: string;
}): 'lungs' | 'muscle' | 'tissue' | 'outdoors' | null;
export function plainKit(style: NonNullable<SimplePlan['style']>, ink: boolean): string;
/** The model's kit with the named places made by code. */
export function mendKit(
  code: string,
  style: NonNullable<SimplePlan['style']>,
  names: string[],
  ink: boolean,
): string;
