// Types for what test/ imports from engine/stills.mjs (engine/ is plain JavaScript and tsconfig has no allowJs).
export interface StillShot {
  dur: number;
  cue?: string;
  lines?: { words?: { w: string; start: number }[] }[];
}
export function payoffAt(shot: StillShot): number;
export function saveStills(
  tl: { shots: (StillShot & { start: number })[] },
  outDir: string,
  stage: { browser: { newPage: () => Promise<unknown> }; newPage: () => Promise<unknown> },
): Promise<{ files: string[]; sheet: string }>;
