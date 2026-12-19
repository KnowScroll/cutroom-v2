import { existsSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { resolveLlm, type Llm } from '../engine/llm.mjs';

// Engine --voice-model keys: VOICE_MODELS in engine/audio.mjs ('local' added for #85).
// The orchestrator checks this list against the imported engine/audio.mjs (issue #2).
export const VOICE_MODEL_KEYS = [
  'eleven-v4',
  'eleven-v4-turbo',
  'eleven-v3',
  'minimax',
  'kokoro',
  'heygen',
  'heygen-paid',
  'gemini-tts',
  'mai',
  'fish-drama',
  'qwen-tts',
  'fish-s3-free',
  'local',
] as const;
export type VoiceModelKey = (typeof VOICE_MODEL_KEYS)[number];

// design §6.7
// The #96 bake-off's passing models, in its order. The other keys stay known so old checkpoints and runs still resolve.
export const DEFAULT_VOICE_MODELS: readonly VoiceModelKey[] = [
  'gemini-tts',
  'mai',
  'eleven-v4-turbo',
  'heygen-paid',
  'qwen-tts',
];

const repoRoot = path.resolve(import.meta.dirname, '..');

/**
 * D34: what approves a cut. `review` (the default) is D33: the review's score sum, its notes and the blocking gates decide.
 * `render` (KnowScroll's MVP, owner 2026-12-19): a cut that rendered a playable file within the asked length is approved,
 * so a job makes one cut; the review and the gates are still made and recorded.
 */
export const APPROVAL_RULES = ['review', 'render'] as const;
export type ApprovalRule = (typeof APPROVAL_RULES)[number];

export interface Config {
  /** The language model (CUTROOM_LLM_MODEL, CUTROOM_LLM_PROVIDER; unset: MiniMax-M3), engine/llm.mjs. */
  llm: Llm;
  /** The key of `llm`'s service: MINIMAX_API_KEY for MiniMax, OPENROUTER_API_KEY for an OpenRouter model. */
  llmApiKey: string;
  minimaxApiKey: string | undefined;
  openrouterApiKey: string | undefined;
  elevenlabsApiKey: string | undefined;
  apiToken: string | undefined;
  voiceModels: readonly VoiceModelKey[];
  /** CUTROOM_APPROVAL (D34); unset: `review`. */
  approval: ApprovalRule;
  varDir: string;
  engineEntry: string;
  host: string;
  port: number;
}

export type Env = Readonly<Record<string, string | undefined>>;

const voiceModelSchema = z.enum(VOICE_MODEL_KEYS);
const portSchema = z.coerce.number().int().min(1).max(65535);

function optional(env: Env, key: string): string | undefined {
  const v = env[key]?.trim();
  return v === undefined || v === '' ? undefined : v;
}

function parseVoiceModels(raw: string | undefined): readonly VoiceModelKey[] {
  if (raw === undefined) return DEFAULT_VOICE_MODELS;
  const out: VoiceModelKey[] = [];
  for (const item of raw.split(',')) {
    const key = item.trim();
    const parsed = voiceModelSchema.safeParse(key);
    if (!parsed.success) {
      throw new Error(
        `CUTROOM_VOICE_MODELS: unknown voice model "${key}" (known: ${VOICE_MODEL_KEYS.join(', ')})`,
      );
    }
    if (out.includes(parsed.data))
      throw new Error(`CUTROOM_VOICE_MODELS: "${key}" is listed twice`);
    out.push(parsed.data);
  }
  return out;
}

/** Parse an environment into a typed config. Errors name the key, never a value. */
export function parseConfig(env: Env): Config {
  const minimaxApiKey = optional(env, 'MINIMAX_API_KEY');
  const openrouterApiKey = optional(env, 'OPENROUTER_API_KEY');
  const llm = resolveLlm({
    CUTROOM_LLM_MODEL: optional(env, 'CUTROOM_LLM_MODEL'),
    CUTROOM_LLM_PROVIDER: optional(env, 'CUTROOM_LLM_PROVIDER'),
  });
  const llmApiKey = llm.service === 'minimax' ? minimaxApiKey : openrouterApiKey;
  if (llmApiKey === undefined) throw new Error(`missing ${llm.keyName}`);

  const approval = z.enum(APPROVAL_RULES).safeParse(optional(env, 'CUTROOM_APPROVAL') ?? 'review');
  if (!approval.success)
    throw new Error(`CUTROOM_APPROVAL: must be one of ${APPROVAL_RULES.join(', ')}`);

  const port = portSchema.safeParse(optional(env, 'CUTROOM_PORT') ?? '8080');
  if (!port.success) throw new Error('CUTROOM_PORT: must be an integer from 1 to 65535');

  return {
    llm,
    llmApiKey,
    minimaxApiKey,
    openrouterApiKey,
    elevenlabsApiKey: optional(env, 'ELEVENLABS_API_KEY'),
    apiToken: optional(env, 'CUTROOM_API_TOKEN'),
    voiceModels: parseVoiceModels(optional(env, 'CUTROOM_VOICE_MODELS')),
    approval: approval.data,
    varDir: path.resolve(optional(env, 'CUTROOM_VAR') ?? path.join(repoRoot, 'var')),
    engineEntry: path.resolve(
      optional(env, 'CUTROOM_ENGINE') ?? path.join(repoRoot, 'engine', 'asset_reel.mjs'),
    ),
    host: optional(env, 'CUTROOM_HOST') ?? '127.0.0.1',
    port: port.data,
  };
}

/** Load `CUTROOM_ENV_FILE`, else the repo root `.env`, into process.env (existing variables win), then parse. */
export function loadConfig(): Config {
  const explicit = process.env['CUTROOM_ENV_FILE'];
  const file = explicit !== undefined && explicit !== '' ? explicit : path.join(repoRoot, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
  else if (explicit !== undefined && explicit !== '')
    throw new Error('CUTROOM_ENV_FILE: file not found');
  return parseConfig(process.env);
}

/** `serve` only: the bearer token for the HTTP API. */
export function requireApiToken(config: Config): string {
  if (config.apiToken === undefined) throw new Error('missing CUTROOM_API_TOKEN');
  return config.apiToken;
}
