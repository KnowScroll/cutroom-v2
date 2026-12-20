// Types of engine/plan_repair.mjs for the TypeScript tests; the engine itself is plain JS.
export const ROLE_COLOURS: Record<string, string>;
export const COLD_COLOURS: Record<string, string>;
export interface StoryShot {
  beat?: string;
  place?: string;
  lines?: { text: string }[];
}
/** The stops the spine's own places give; null when it names none. */
export function storyWay(story: StoryShot[]): { journey: string[]; stops: number[] } | null;
/** Fields left out of every shot, each with the exact JSON to add: asked for once. */
export function missingFields(p: unknown, story: StoryShot[], on?: RepairOn): string[];
/** The fields the script already settles, as text for the plan request. */
export function planStart(story: StoryShot[], on?: RepairOn): string;
export interface RepairOn {
  journey?: boolean;
  charts?: boolean;
  view?: boolean;
  labels?: boolean;
  ink?: boolean;
  /** A low-poly reel: its one host (kind "character") is listed first and the subject's asset right after it. */
  host?: boolean;
  checks?: Record<string, string | undefined>;
}
/** Repair a storyboard in place from the script's shots; returns what was changed, one line each. */
export function repairPlan(
  p: unknown,
  story: StoryShot[],
  on?: RepairOn,
): string[];
/** Take the strip or a chart out of a storyboard that still does not hold, and set its views; returns what was changed. */
export function settlePlan(
  p: unknown,
  on?: RepairOn & { story?: StoryShot[]; said?: string[]; facts?: string[]; max?: number },
): string[];
/** A chart's small slips mended in place (unmarked ends, places off the axis, the dot named for the subject); returns what was changed. */
export function repairCharts(p: unknown, lines?: unknown[]): string[];
/** A shot whose chart is taken out shows the thing itself instead. */
export function plainShot(s: { chart?: unknown; idea?: string; demo?: { end?: string }; plain?: boolean }): void;
/** What of a plain shot's script lines (cue, see, point) speaks of a graph, replaced. */
export function plainStory(s: { cue?: { show?: string }; see?: string; point?: string }): Record<string, unknown>;
