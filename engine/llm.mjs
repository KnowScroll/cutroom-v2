// The language model every creative step and every harness call uses: one definition for the engine and the harness
// (src/minimax.ts, src/config.ts and engine/asset_reel.mjs all import this). Both services speak the Anthropic Messages
// format with streaming. design §6.6.
//   CUTROOM_LLM_MODEL     unset: MiniMax-M3 on api.minimax.io (MINIMAX_API_KEY). A value with "/": an OpenRouter model id
//                         at openrouter.ai/api/v1/messages (OPENROUTER_API_KEY).
//   CUTROOM_LLM_PROVIDER  optional OpenRouter provider slug; the request is pinned to it, no fallback.
//   CUTROOM_MINIMAX_URL   replaces the endpoint of either service; for tests only.

export const MINIMAX_MODEL = 'MiniMax-M3';
export const MINIMAX_URL = 'https://api.minimax.io/anthropic/v1/messages';
export const OPENROUTER_URL = 'https://openrouter.ai/api/v1/messages';

// USD per million tokens. A model with no entry here cannot be chosen (its reports would be priced wrongly).
export const PRICES = {
  'MiniMax-M3': { in: 0.30, cached: 0.06, out: 1.20 },
  'deepseek/deepseek-v4.1-flash-1017': { in: 0.15, cached: 0.003, out: 0.60 },
};

const clean = v => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);

// env: an object with CUTROOM_LLM_MODEL, CUTROOM_LLM_PROVIDER and CUTROOM_MINIMAX_URL (all optional). Throws a message that names the setting.
export function resolveLlm(env) {
  const model = clean(env.CUTROOM_LLM_MODEL) ?? MINIMAX_MODEL, provider = clean(env.CUTROOM_LLM_PROVIDER) ?? null, url = clean(env.CUTROOM_MINIMAX_URL);
  if (model === MINIMAX_MODEL) {
    if (provider) throw new Error('CUTROOM_LLM_PROVIDER only applies to an OpenRouter model (set CUTROOM_LLM_MODEL to an id with a "/")');
    return { service: 'minimax', label: 'MiniMax', model, provider: null, url: url ?? MINIMAX_URL, keyName: 'MINIMAX_API_KEY', price: PRICES[model] };
  }
  if (!model.includes('/')) throw new Error(`CUTROOM_LLM_MODEL: "${model}" is not an OpenRouter model id (it has a "/", like deepseek/deepseek-v4.1-flash-1017); leave it unset for ${MINIMAX_MODEL}`);
  const price = PRICES[model];
  if (!price) throw new Error(`CUTROOM_LLM_MODEL: no price known for "${model}"; add it to PRICES in engine/llm.mjs (known: ${Object.keys(PRICES).join(', ')})`);
  return { service: 'openrouter', label: 'OpenRouter', model, provider, url: url ?? OPENROUTER_URL, keyName: 'OPENROUTER_API_KEY', price };
}

// The request body. For MiniMax it is exactly the body the engine always sent. 'off' disables thinking; any other effort is
// adaptive thinking with that effort. OpenRouter's Messages endpoint maps both onto its reasoning setting (docs: reasoning-tokens).
export function llmBody(llm, { maxTokens = 64000, effort = 'off', system, messages }) {
  return {
    model: llm.model,
    max_tokens: maxTokens,
    ...(effort === 'off' ? { thinking: { type: 'disabled' } } : { thinking: { type: 'adaptive' }, output_config: { effort } }),
    system,
    messages,
    ...(llm.provider ? { provider: { only: [llm.provider], allow_fallbacks: false } } : {}),
    stream: true,
  };
}

export const llmHeaders = (llm, key) => ({ Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' });

// Folds one stream event's usage into the call's usage. A null (OpenRouter sends them) or a missing field never overwrites a number.
export function mergeUsage(into, from) {
  for (const [k, v] of Object.entries(from ?? {})) {
    if (v === null || v === undefined) continue;
    if (typeof v === 'object') into[k] = mergeUsage({ ...(typeof into[k] === 'object' ? into[k] : {}) }, v);
    else into[k] = v;
  }
  return into;
}

// usage: { input, cached, output } (cached tokens are NOT part of input: Anthropic format); cost: the service's own figure for the call, when it reports one.
export function llmUsd(llm, { input = 0, cached = 0, output = 0, cost }) {
  if (typeof cost === 'number' && Number.isFinite(cost) && cost >= 0) return cost;
  return (input * llm.price.in + cached * llm.price.cached + output * llm.price.out) / 1e6;
}

// The price table entry for a model named in a record (summary, calls.json); records written before the model was kept are MiniMax-M3.
export const priceOfModel = model => PRICES[model ?? MINIMAX_MODEL];

// A failed HTTP answer (status 200 means an error event inside the stream). Quota waits (2056) are MiniMax's; 402 is out of credits.
export function llmHttpError(llm, status, text) {
  const body = String(text).slice(0, 300);
  if (llm.service === 'openrouter' && status === 402) {
    return { message: `OpenRouter HTTP 402: out of credits, add credits at https://openrouter.ai/settings/credits (${body})`, retryable: false, quota: false };
  }
  return {
    message: `${llm.label} HTTP ${status}: ${body}`,
    retryable: status >= 500 || status === 429 || status === 200,
    quota: llm.service === 'minimax' && /\b2056\b/.test(String(text)),
  };
}
