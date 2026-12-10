// Types for what test/ imports from voice_bakeoff.mjs (no allowJs).
export type BakeoffRow =
  | {
      model: string;
      voice: string;
      status: 'ok';
      pitch_st_sd: number | null;
      words_per_s: number;
      cost_usd: number;
      cost_source: string;
      pass: boolean;
    }
  | { model: string; voice: string; status: string; cost_usd?: number; error?: string };
export const CANDIDATES: Record<string, string[]>;
export const LINES: string[];
export function bakeoff(opts: {
  key: string;
  out: string;
  models?: string[];
  maxUsd?: number;
  say?: (line: string) => void;
}): Promise<{ rows: BakeoffRow[]; spent: number }>;
