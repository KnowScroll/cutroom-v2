export interface ReadyLibrary {
  THINGS: Record<string, { id: string; names: string[]; w: number; h: number; animated: boolean; description: string; params: { name: string; type: string; description: string }[]; states: Record<string, number>[] }>;
  PLACES: Record<string, { id: string; names: string[] }>;
  matchThing(a: { id?: string; kind?: string; description?: string; [k: string]: unknown }, why?: { blocked?: { thing: string; word: string } }): string | null;
  matchPlace(b: { name?: string; plain?: boolean }): string | null;
  assetCode(id: string): string;
}
export interface ReadyPlan {
  assets?: { id: string; kind?: string; description?: string; code?: string; ready?: string; [k: string]: unknown }[];
  shots?: { carry?: { thing?: string; look?: unknown }[] }[];
  style?: { backgrounds?: { name: string; plain?: boolean }[] };
  ready?: { places: Record<string, string>; things: Record<string, string> } | null;
}
export function library(): ReadyLibrary;
export function applyReady(plan: ReadyPlan, log?: (line: string) => void, only?: { places?: Record<string, string>; things?: Record<string, string> } | null): { places: Record<string, string>; things: Record<string, string> } | null;
