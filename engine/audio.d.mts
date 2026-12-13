// Types for what test/ imports from engine/audio.mjs (engine/ is plain JavaScript and tsconfig has no allowJs).

export const VOICE_MODELS: Record<string, { id: string; family: string; usdPerChar: number }>;
// a voice name (the model family's own, a Kokoro id a template names, or none) as one of the model family's voices
export function normVoice(modelKey: string, v: string | null | undefined, narrator: boolean): string;
// each cast id's voice after that mapping, one distinct voice per speaker; the narrator keeps its own
export function castVoices(
  modelKey: string,
  cast: Record<string, { voice?: string | null | undefined } | null | undefined> | null | undefined,
): Record<string, string>;
// the voice list the script prompt shows: "<id> (<description>)" per voice
export function voiceGuide(modelKey: string): string;
// every voice of each family with its description (the bake-off checks its picks against it)
export const VOICES: Record<string, Record<string, string>>;

export interface MusicSpec {
  feels: string[];
  bpm: [number, number];
  synth: string;
  payoffShot: number;
}
export function musicSpec(m: unknown): MusicSpec;
export interface MusicFit {
  start: number;
  rise_db?: number;
  peak_gap_s?: number;
  quiet_s?: number;
  covers?: boolean;
  pass: boolean | null;
  reason?: string;
}
export interface MusicBed {
  source: string;
  title: string;
  model?: string;
  file: string;
  credit: string | null;
  reused?: boolean;
  fit: MusicFit;
  // set when the track's level was ridden to make it fit (#131); the file is then the shaped copy in the work folder
  shaping?: {
    applied: true;
    original_file: string;
    original_start: number;
    max_lift_db: number;
    max_cut_db: number;
    max_slope_db_s: number;
    mean_abs_gain_db: number;
    before: { start: number; rise_db: number; peak_gap_s: number; quiet_s: number };
  };
  usd: number;
}
// source: 'library' (Lyria, then saved Lyria tracks and CC BY, then synth), 'lyria' (Lyria, then synth), 'synth'
export function pickMusic(opts: {
  key: string | undefined;
  plan: { music?: unknown };
  dur: number;
  payoff: number;
  workDir: string;
  source?: string;
}): Promise<MusicBed>;

// measures a track at a reel length and payoff: the best start and the music_fit numbers
export function fitTrack(file: string, dur: number, payoff: number, all?: false): Promise<MusicFit & { pass: boolean }>;
// every start's row, passing starts first, then by score
export function fitTrack(file: string, dur: number, payoff: number, all: true): Promise<(MusicFit & { pass: boolean; score: number })[]>;
// the level-ride bounds (#131)
export const RIDE: { max_lift_db: number; max_cut_db: number; max_slope_db_s: number; floor_db: number };
export function mixReel(opts: {
  voiceWav: string;
  sfxWav: string;
  musicFile: string;
  musicStart?: number;
  dur: number;
  speech: [number, number][];
  swells?: number[];
  out: string;
}): Promise<{ voice_over_music_db: number; music_in_gaps_db: number | null; pass: boolean }>;
