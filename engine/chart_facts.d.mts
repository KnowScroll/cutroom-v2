// Types for what src/ and test/ import from engine/chart_facts.mjs (engine/ is plain JavaScript and tsconfig has no allowJs).
import type { Chart, ChartLine } from './plan_checks.mjs';

export interface ChartClaim {
  kind: 'x' | 'y' | 'curve' | 'dot' | 'means' | 'mark';
  text: string;
}
export interface ChartCheck {
  n: number;
  kind: 'x' | 'y' | 'curve' | 'dot' | 'means' | 'mark';
  sentence: string;
  verdict: 'true' | 'false' | 'unknown';
  quote: string;
  say: string;
  was?: string;
}
export type Settled =
  | { action: 'keep'; chart: Chart }
  | { action: 'swap'; chart: Chart; wrong: ChartCheck[] }
  | { action: 'drop'; chart: null; wrong: ChartCheck[] };
export function directionOf(line: ChartLine | undefined): 'up' | 'down' | 'hump' | null;
export function chartClaims(chart: unknown): ChartClaim[];
/** The plain sentences a declared chart says; the reviewer reads the same ones. */
export function chartSentences(chart: unknown): string[];
export function swappedPlaces(chart: Chart): Chart | null;
export function readVerdicts(
  raw: unknown,
  claims: ChartClaim[],
  src?: { lines?: string[]; facts?: string[] },
): ChartCheck[];
export function judgedRight(checks: ChartCheck[]): boolean;
export function settleChart(chart: Chart, checks: ChartCheck[], tried?: Set<string>): Settled;
export function contradiction(shot: number, chart: Chart, checks: ChartCheck[]): string;
export function judgeInput(
  chart: Chart,
  src?: { lines?: string[]; facts?: string[]; shot?: string[] },
): { claims: ChartClaim[]; user: string };
export function chartKey(shotLines: string[], facts: string[]): string;
export function keptChart(
  saved: unknown,
  shots: { lines?: { text: string }[] }[],
  facts: string[],
): { shot: number; key: string; chart: Chart } | null;
export function applyChartNote(chart: Chart, note: unknown): Chart | null;
/** The measured shape of the one line a chart draws, in words for the reviewer, or null. */
export function drawnShape(chart: unknown): { shape: 's-curve'; way: 'up' | 'down'; text: string } | null;
/** A fact error that says only that the chart's line is not S-shaped, while it measurably is. */
export function falseShapeError(error: string, chart: unknown): boolean;
/** A correction of a chart's lines that asks for the shape the line already has. */
export function sameShape(lines: unknown, chart: unknown): boolean;
/** The dot's one move in words (from the first place to the last), or null. */
export function dotMove(chart: unknown): { dot: string; Y: string; from: string; to: string; start: string; end: string } | null;
/** The still, simple form of a chart (two marks and one sentence made by code), or null when its line has no one clear way. */
export function simpleChart(chart: unknown, withTexts?: boolean): Chart | null;
export function simpleTexts(chart: unknown): { means: string; marks: string[] } | null;
export function useTexts(simple: unknown, checks: { kind: string; verdict: string }[]): { chart: Chart; means: boolean; marks: boolean };
/** The same simple chart with its line turned over, or null. */
export function flippedSimple(chart: unknown): Chart | null;
