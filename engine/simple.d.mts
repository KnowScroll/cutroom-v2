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
  style?: { palette?: Record<string, string>; font?: string; backgrounds?: { name: string; plain?: boolean }[] };
}
export interface SimpleLabel {
  text: string;
  l: number;
  k: number;
}
export interface SimpleAction {
  from: Record<string, unknown>;
  moves: { l: number; k: number; n?: number; to: Record<string, unknown> }[];
}
export const SIMPLE_IDEA: string;
/** Each entry is one way to label the shot: its labels, shown one after the other. */
export function labelOf(shot: SimpleShot, moves?: SimpleAction['moves']): SimpleLabel[][];
export function mainSubject(plan: SimplePlan, shot: SimpleShot): SimpleAsset;
export function actionOf(a: SimpleAsset, shot: SimpleShot, i: number, plan: SimplePlan, who?: string | null): SimpleAction;
export function simplifyPlan(plan: SimplePlan, i: number, why: string, pinned?: boolean): SimpleShot;
export function plainAsset(a: SimpleAsset, palette?: Record<string, string>): { w: number; h: number; code: string };
export function plainKit(style: NonNullable<SimplePlan['style']>, ink: boolean): string;
