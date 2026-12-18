import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { M3Request, M3Result } from './minimax.ts';
import {
  blockingFails,
  decide,
  factErrors,
  mustFixNotes,
  RunRecord,
  type Review,
} from './record.ts';
import { reviewCut } from './review.ts';

export interface RereviewResult {
  /** `review-<n>-rerun.json` in the run folder. */
  file: string;
  review: Review;
  /** What `isApproved` says of the recorded cut with this new review in place of the old one. */
  approved: boolean;
  /** The raw score sum of the new review (D33: 15 of 30 passes). */
  score: number | null;
  /** Why it is or is not approved, the way a job says it (decide). */
  why: string;
  blockingFails: number;
  factErrors: number;
  mustFix: string[];
  /** The fact errors of the first answer whose true part restated the claim (the review was asked once more). */
  restated: string[];
  usd: number;
}

/**
 * Reviews one finished cut of a recorded run again (D26), with the review code a job uses: the frames come from the
 * cut's `reel-v<n>/reel.mp4`, the gates, rejections and shipped-failing steps are the ones recorded in run.json. Writes
 * `review-<n>-rerun.json` and `review-<n>-rerun/` into the run folder and nothing else: run.json, the original review
 * and the cut are untouched, and an existing rerun is never overwritten. One M3 call (a second only for an unusable
 * answer or an approve the gates forbid), and one more that checks its must-fix notes against the full-size frames (D30).
 */
export async function rereviewCut(input: {
  runDir: string;
  cut: number;
  /** The working templates folder (`<var>/templates`). */
  templatesDir: string;
  m3: (req: M3Request) => Promise<M3Result>;
}): Promise<RereviewResult> {
  const runFile = path.join(input.runDir, 'run.json');
  const parsed = RunRecord.safeParse(JSON.parse(await readFile(runFile, 'utf8')));
  if (!parsed.success) throw new Error(`${runFile}: ${parsed.error.message}`);
  const record = parsed.data.cuts.find((c) => c.n === input.cut);
  if (record === undefined) {
    throw new Error(
      `${runFile} has no cut ${String(input.cut)} (cuts: ${parsed.data.cuts.map((c) => String(c.n)).join(', ') || 'none'})`,
    );
  }
  const name = `review-${String(input.cut)}-rerun`;
  const target = path.join(input.runDir, `${name}.json`);
  const exists = await access(target).then(
    () => true,
    () => false,
  );
  if (exists) throw new Error(`${target} already exists; it is never overwritten`);
  const dir = path.join(input.runDir, `reel-v${String(input.cut)}`);
  const reviewed = await reviewCut({
    cut: {
      cut: input.cut,
      dir,
      reelPath: path.join(dir, 'reel.mp4'),
      workDir: path.join(input.runDir, 'reel-work'),
      rejections: record.engine_rejections,
      kitHoles: record.kit_holes,
    },
    failing: record.shipped_failing,
    gates: record.gates,
    templatesDir: input.templatesDir,
    template: record.template,
    outDir: input.runDir,
    name,
    m3: input.m3,
  });
  const again = { ...record, review: reviewed.review };
  const d = decide(again);
  return {
    file: reviewed.file,
    review: reviewed.review,
    approved: d.approved,
    score: d.score,
    why: d.why,
    blockingFails: blockingFails(again),
    factErrors: factErrors(again).length,
    mustFix: mustFixNotes(reviewed.review),
    restated: reviewed.restated,
    usd: reviewed.usd,
  };
}
