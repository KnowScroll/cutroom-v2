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
