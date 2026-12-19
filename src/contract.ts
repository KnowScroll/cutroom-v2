import { z } from 'zod';

// docs/contract.md: the result KnowScroll reads from GET /reels/<id>/result and the POST body field it adds.
// A breaking change to either needs a new version string.

export const RESULT_CONTRACT = 'cutroom-v2.reel-result.v1';

/** The `request_id` of POST /reels: the caller's own key for "this order", so a retry never orders twice. */
export const RequestId = z
  .string()
  .regex(/^[A-Za-z0-9._:-]{1,128}$/, '1-128 characters of A-Z a-z 0-9 . _ : -');

/** A fact the caller supplies (design §6.2): its id comes back unchanged in the result's `facts[]`. */
export const SuppliedFact = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9._:-]{1,80}$/, '1-80 characters of A-Z a-z 0-9 . _ : -'),
  text: z.string().min(1).max(600),
});
export type SuppliedFact = z.infer<typeof SuppliedFact>;

export const SuppliedFacts = z.array(SuppliedFact).min(1).max(60);

/** The sheet needs at least this many facts (engine/writer.mjs factErrors), so research off cannot start with fewer. */
export const MIN_SUPPLIED_FOR_NO_RESEARCH = 3;

export const MaxSeconds = z.number().min(30).max(120);

export interface OrderFields {
  seconds?: number | undefined;
  max_seconds?: number | undefined;
  facts?: SuppliedFact[] | undefined;
  research?: boolean | undefined;
}

/** What is wrong across the fields of an order (each field's own rule is its schema); empty when it is fine. */
export function orderProblems(o: OrderFields): string[] {
  const out: string[] = [];
  if (o.seconds !== undefined && o.max_seconds !== undefined && o.max_seconds < o.seconds) {
    out.push('max_seconds: must be at least seconds');
  }
  if (o.facts !== undefined) {
    const seen = new Set<string>();
    for (const f of o.facts) {
      if (seen.has(f.id)) out.push(`facts: id "${f.id}" is used twice`);
      seen.add(f.id);
    }
  }
  if (o.research === false && o.facts === undefined) {
    out.push('research: false needs facts (there is nothing else to write from)');
  }
  if (
    o.research === false &&
    o.facts !== undefined &&
    o.facts.length < MIN_SUPPLIED_FOR_NO_RESEARCH
  ) {
    out.push(`research: false needs at least ${String(MIN_SUPPLIED_FOR_NO_RESEARCH)} facts`);
  }
  return out;
}

/** Whether the engine researches: on unless the caller gave facts (and did not ask for research too). */
export const researchOf = (o: Pick<OrderFields, 'facts' | 'research'>): boolean =>
  o.research ?? o.facts === undefined;

/** The `research` field as stored in job.json: written out when facts are given, left out when it is the default. */
export const storedResearch = (
  o: Pick<OrderFields, 'facts' | 'research'>,
): { research?: boolean } => (o.facts === undefined ? {} : { research: researchOf(o) });

const Seconds = z.number().nonnegative();

export const ReelResult = z.strictObject({
  contract: z.literal(RESULT_CONTRACT),
  id: z.string(),
  request_id: z.string().nullable(),
  status: z.enum(['done', 'failed']),
  /** The job's own approved for the selected cut (design §6.5, D26, D30, D33): score sum 15 or more of 30, no blocking gate FAIL, no fact error, no must-fix note, no wrong_template, decided by code; under CUTROOM_APPROVAL=render, a cut that plays (D34). Recomputed when the result is read, and never true for a run that was refused when it was made. */
  approved: z.boolean(),
  selected_cut: z.number().int().positive(),
  template: z.string(),
  voice_model: z.string(),
  /** The whole job: every cut plus the harness's own model calls. */
  cost_usd: z.number().nonnegative(),
  film_s: Seconds,
  mp4: z.strictObject({
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    bytes: z.number().int().positive(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    fps: z.number().positive(),
    audio_hz: z.number().int().positive(),
    channels: z.number().int().positive(),
    duration_s: Seconds,
  }),
  title: z.string(),
  question: z.string(),
  answer: z.string(),
  facts: z.array(z.strictObject({ id: z.string(), text: z.string(), source: z.string() })),
  shots: z.array(
    z.strictObject({
      n: z.number().int().positive(),
      start_s: Seconds,
      end_s: Seconds,
      facts: z.array(z.string()),
      lines: z.array(
        z.strictObject({ who: z.string(), text: z.string(), start_s: Seconds, end_s: Seconds }),
      ),
    }),
  ),
  credits: z.string(),
  /** Null when the cut was never reviewed (a failed job). */
  review: z
    .strictObject({ summary: z.string(), scores: z.record(z.string(), z.number()) })
    .nullable(),
  blocking_fails: z.array(z.string()),
});
export type ReelResult = z.infer<typeof ReelResult>;
