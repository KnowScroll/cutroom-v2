// Types for what test/ imports from engine/cost_report.mjs (engine/ is plain JavaScript and tsconfig has no allowJs).
export function report(summary: {
  brief: string;
  template?: string;
  model?: string;
  provider?: string;
  calls?: {
    step: string;
    input_tokens: number;
    cached: number;
    output_tokens: number;
    thinking?: number;
    seconds?: number;
    cost_usd?: number;
  }[];
}): string;
