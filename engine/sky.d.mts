export interface SkyShot {
  lines?: { who?: string; text: string }[];
  idea?: string;
  background?: string;
  uses?: string[];
  chart?: unknown;
  scene?: SkyScene;
  simple?: { why: string };
  [k: string]: unknown;
}
export interface SkyPlan {
  assets?: { id: string; [k: string]: unknown }[];
  style?: { backgrounds?: { name: string; description?: string }[]; [k: string]: unknown };
  journey?: unknown[];
  shots: SkyShot[];
}
/** A scene of engine/sky.js; `at`, `turn`: the [line, word] its changes begin on. */
export interface SkyScene {
  id: string;
  at?: ([number, number] | null)[];
  turn?: [number, number];
  blue?: boolean;
  dusk?: boolean;
  /** The same hills from lower down. */
  near?: boolean;
  from?: number;
  then?: SkyScene;
}
/** null when the plan tells the story of the colour of the sky, else why it does not. */
export function notSkyStory(plan: SkyPlan): string | null;
export function sceneOf(plan: SkyPlan, i: number): SkyScene;
export function setScene(plan: SkyPlan, i: number): SkyScene;
export function arrangeSky(plan: SkyPlan, log?: (line: string) => void): boolean;
export function skyCode(scene: SkyScene): string;
