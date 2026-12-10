import { z } from 'zod';

// docs/contract.md: the result KnowScroll reads from GET /reels/<id>/result and the POST body field it adds.
// A breaking change to either needs a new version string.

export const RESULT_CONTRACT = 'cutroom-v2.reel-result.v1';

/** The `request_id` of POST /reels: the caller's own key for "this order", so a retry never orders twice. */
export const RequestId = z
  .string()
  .regex(/^[A-Za-z0-9._:-]{1,128}$/, '1-128 characters of A-Z a-z 0-9 . _ : -');

const Seconds = z.number().nonnegative();

export const ReelResult = z.strictObject({
  contract: z.literal(RESULT_CONTRACT),
  id: z.string(),
  request_id: z.string().nullable(),
  status: z.enum(['done', 'failed']),
  /** The job's own approved for the selected cut (design §6.5): review approved, no blocking FAIL, no fact error. */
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
