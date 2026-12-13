// Types for what src/ imports from engine/llm.mjs (engine/ is plain JavaScript and tsconfig has no allowJs).
export interface Price {
  in: number;
  cached: number;
  out: number;
}
export interface Llm {
  service: 'minimax' | 'openrouter';
  label: 'MiniMax' | 'OpenRouter';
  model: string;
  provider: string | null;
  url: string;
  keyName: 'MINIMAX_API_KEY' | 'OPENROUTER_API_KEY';
  price: Price;
}
export const MINIMAX_MODEL: string;
export const MINIMAX_URL: string;
export const OPENROUTER_URL: string;
export const PRICES: Record<string, Price>;
export function resolveLlm(env: Readonly<Record<string, string | undefined>>): Llm;
export function llmBody(
  llm: Llm,
  req: { maxTokens?: number; effort?: string; system: string; messages: unknown },
): Record<string, unknown>;
export function llmHeaders(llm: Llm, key: string): Record<string, string>;
export function llmUsd(
  llm: Llm,
  usage: { input?: number; cached?: number; output?: number; cost?: number | undefined },
): number;
export function mergeUsage(
  into: Record<string, unknown>,
  from: Record<string, unknown> | null | undefined,
): Record<string, unknown>;
export function priceOfModel(model: string | undefined): Price | undefined;
export function llmHttpError(
  llm: Llm,
  status: number,
  text: string,
): { message: string; retryable: boolean; quota: boolean };
