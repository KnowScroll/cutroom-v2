// Types of engine/plan_repair.mjs for the TypeScript tests; the engine itself is plain JS.
export const ROLE_COLOURS: Record<string, string>;
export interface RepairOn {
  journey?: boolean;
  charts?: boolean;
  view?: boolean;
  labels?: boolean;
  checks?: Record<string, string | undefined>;
}
/** Repair a storyboard in place from the script's shots; returns what was changed, one line each. */
export function repairPlan(
  p: unknown,
  story: { beat?: string; lines?: { text: string }[] }[],
  on?: RepairOn,
): string[];
/** Take the strip or a chart out of a storyboard that still does not hold; returns what was changed. */
export function settlePlan(
  p: unknown,
  on?: { journey?: boolean; charts?: boolean; said?: string[]; facts?: string[]; max?: number },
): string[];
