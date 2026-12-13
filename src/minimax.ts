import { z } from 'zod';
import {
  llmBody,
  llmHeaders,
  llmHttpError,
  llmUsd,
  mergeUsage,
  resolveLlm,
  type Llm,
} from '../engine/llm.mjs';

// The model, endpoint, price table and request body are the engine's (engine/llm.mjs): one definition for both.

export type ContentBlock =
  | { type: 'text'; text: string }
  | {
      type: 'image';
      source: { type: 'base64'; media_type: string; data: string } | { type: 'url'; url: string };
    };

export interface Message {
  role: 'user' | 'assistant';
  content: string | ContentBlock[];
}

export interface M3Request {
  step: string;
  system: string;
  messages: Message[];
  maxTokens?: number;
  /** `off` (default) disables thinking; anything else is the adaptive thinking effort. */
  effort?: string;
}

export interface M3Result {
  text: string;
  usage: { input: number; cached: number; output: number; thinking: number };
  usd: number;
  /** The provider that served the call, when the service says (OpenRouter). */
  provider?: string;
}

export interface MiniMaxOptions {
  /** The key of the chosen service (`llm.keyName`). */
  apiKey: string;
  /** Default: MiniMax-M3 (CUTROOM_LLM_MODEL unset). */
  llm?: Llm;
  /** Replaces the service's URL (tests). */
  endpoint?: string;
  /** Waits in ms before each network-error retry (engine: 5, 15, 30, 60, 120 s). */
  retryWaitsMs?: readonly number[];
  /** Wait in ms between quota rechecks after error 2056 (engine: 10 min). */
  quotaRecheckMs?: number;
  /** Most quota rechecks per call (engine: 144, i.e. 24 h). */
  maxQuotaRechecks?: number;
  log?: (line: string) => void;
}

// OpenRouter sends nulls for fields it has nothing for; a null is the same as absent (mergeUsage never lets one overwrite a number).
const usageSchema = z.object({
  input_tokens: z.number().nullish(),
  cache_read_input_tokens: z.number().nullish(),
  output_tokens: z.number().nullish(),
  /** OpenRouter: what the call cost, in USD. */
  cost: z.number().nullish(),
  output_tokens_details: z.object({ thinking_tokens: z.number().nullish() }).nullish(),
});
type Usage = z.infer<typeof usageSchema>;
interface Answer {
  text: string;
  usage: Usage;
  provider: string | undefined;
}

const eventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('message_start'),
    message: z.object({ usage: usageSchema.optional(), provider: z.string().nullish() }),
  }),
  z.object({
    type: z.literal('content_block_delta'),
    delta: z.object({ type: z.string(), text: z.string().optional() }),
  }),
  z.object({
    type: z.literal('message_delta'),
    delta: z.object({ stop_reason: z.string().nullish() }).optional(),
    usage: usageSchema.optional(),
  }),
  z.object({ type: z.literal('error') }),
]);

class LlmError extends Error {
  readonly retryable: boolean;
  readonly quota: boolean;
  constructor(message: string, retryable: boolean, quota: boolean) {
    super(message);
    this.retryable = retryable;
    this.quota = quota;
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function errorText(e: unknown): string {
  if (e instanceof Error) {
    const cause = e.cause instanceof Error ? ` (${e.cause.message})` : '';
    return `${e.message}${cause}`;
  }
  return String(e);
}

/** Build the client. Same request body and retry semantics as the engine's m3Request, m3 and netRetry. */
export function createM3(options: MiniMaxOptions): (req: M3Request) => Promise<M3Result> {
  const { apiKey } = options;
  const llm = options.llm ?? resolveLlm({});
  const endpoint = options.endpoint ?? llm.url;
  const waits = options.retryWaitsMs ?? [5000, 15000, 30000, 60000, 120000];
  const quotaRecheckMs = options.quotaRecheckMs ?? 600_000;
  const maxQuotaRechecks = options.maxQuotaRechecks ?? 144;
  const log = options.log ?? (() => undefined);
  const redact = (s: string) => s.split(apiKey).join('[redacted]');

  async function once(body: unknown, step: string): Promise<Answer> {
    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: llmHeaders(llm, apiKey),
        body: JSON.stringify(body),
      });
    } catch (e) {
      throw new LlmError(redact(`network error: ${errorText(e)}`), true, false);
    }

    let text = '';
    let streamError = '';
    let raw = '';
    const merged: Record<string, unknown> = {};
    let provider: string | undefined;
    const consume = (line: string) => {
      if (!line.startsWith('data:')) return;
      let json: unknown;
      try {
        json = JSON.parse(line.slice(5));
      } catch {
        return;
      }
      const ev = eventSchema.safeParse(json);
      if (!ev.success) return;
      const d = ev.data;
      if (d.type === 'message_start') {
        mergeUsage(merged, d.message.usage);
        provider = d.message.provider ?? provider;
      } else if (d.type === 'content_block_delta') {
        if (d.delta.type === 'text_delta') text += d.delta.text ?? '';
      } else if (d.type === 'message_delta') mergeUsage(merged, d.usage);
      else streamError = JSON.stringify(json);
    };
    try {
      const decoder = new TextDecoder();
      let buf = '';
      for await (const chunk of res.body ?? []) {
        const s = decoder.decode(chunk, { stream: true });
        if (res.status !== 200) {
          raw += s;
          continue;
        }
        buf += s;
        for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
          consume(buf.slice(0, i).trim());
          buf = buf.slice(i + 1);
        }
      }
      consume(buf.trim());
    } catch (e) {
      throw new LlmError(redact(`network error: ${errorText(e)}`), true, false);
    }

    const err = res.status === 200 ? streamError : raw;
    if (res.status === 200 && err === '') {
      const usage = usageSchema.parse(merged);
      if (!usage.input_tokens && !usage.output_tokens) {
        log(`${step}: the service reported no usage; this call counts as 0 tokens`);
      }
      return { text, usage, provider };
    }
    const failed = llmHttpError(llm, res.status, err);
    throw new LlmError(redact(failed.message), failed.retryable, failed.quota);
  }

  async function withRetry(body: unknown, step: string): Promise<Answer> {
    let quotaRechecks = 0;
    for (let attempt = 0; ; attempt++) {
      try {
        return await once(body, step);
      } catch (e) {
        if (!(e instanceof LlmError)) throw e;
        if (e.quota && quotaRechecks++ < maxQuotaRechecks) {
          log(
            `${step}: ${llm.label} Token Plan limit reached (2056); rechecking in ${String(quotaRecheckMs)} ms`,
          );
          await sleep(quotaRecheckMs);
          attempt = -1;
          continue;
        }
        const wait = waits[attempt];
        if (!e.retryable || wait === undefined) throw e;
        log(`${step}: ${e.message.slice(0, 80)}; retrying in ${String(wait)} ms`);
        await sleep(wait);
      }
    }
  }

  return async function m3(req: M3Request): Promise<M3Result> {
    const effort = req.effort ?? 'off';
    const body = llmBody(llm, {
      maxTokens: req.maxTokens ?? 64000,
      effort,
      system: req.system,
      messages: req.messages,
    });
    const { text, usage: u, provider } = await withRetry(body, req.step);
    const usage = {
      input: u.input_tokens ?? 0,
      cached: u.cache_read_input_tokens ?? 0,
      output: u.output_tokens ?? 0,
      thinking: u.output_tokens_details?.thinking_tokens ?? 0,
    };
    // the service's own figure for the call wins; the table prices input and cached tokens apart (cached is not in input)
    const usd = llmUsd(llm, { ...usage, ...(typeof u.cost === 'number' ? { cost: u.cost } : {}) });
    return { text, usage, usd, ...(provider === undefined ? {} : { provider }) };
  };
}
