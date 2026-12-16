export interface ReadyLibrary {
  THINGS: Record<string, { id: string; names: string[]; fit?: number; w: number; h: number; animated: boolean; description: string; params: { name: string; type: string; description: string }[]; states: Record<string, number>[] }>;
  PLACES: Record<string, { id: string; names: string[] }>;
  matchThing(a: { id?: string; kind?: string; description?: string; [k: string]: unknown }, why?: { blocked?: { thing: string; word: string }; story?: { thing: string; word?: string; needs?: string } }, said?: string | string[]): string | null;
  matchPlace(b: { name?: string; description?: string; plain?: boolean }, look?: string, why?: { blocked?: { place: string; word: string } }): string | null;
  assetCode(id: string, asset?: string): string;
}
export interface ReadyPlan {
  assets?: { id: string; kind?: string; description?: string; code?: string; ready?: string; [k: string]: unknown }[];
  shots?: { carry?: { thing?: string; look?: unknown }[]; lines?: { who?: string; text: string }[] }[];
  style?: { backgrounds?: { name: string; description?: string; plain?: boolean }[] };
  ready?: { places: Record<string, string>; things: Record<string, string>; look?: string } | null;
}
export function library(): ReadyLibrary;
/** The spoken lines of the plan, a text for each shot. */
export function saidIn(plan: { shots?: { lines?: { text: string }[] }[] }): string[];
export function takeReady<T extends { id: string }>(a: T, id: string, look?: 'ink' | 'soft'): T;
export function applyReady(plan: ReadyPlan, log?: (line: string) => void, only?: { places?: Record<string, string>; things?: Record<string, string> } | null, look?: 'ink' | 'soft'): { places: Record<string, string>; things: Record<string, string>; look: string } | null;
