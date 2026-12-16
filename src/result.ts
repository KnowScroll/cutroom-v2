import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { RESULT_CONTRACT, ReelResult } from './contract.ts';
import { isApproved, readRunRecord, runDir, type Job } from './record.ts';

// design §8: the publish-ready result, derived from the files on disk every time it is asked for.
// Per cut, the story and each shot's fact ids come from that cut's own reel-v<n>/plan.json, not reel-work/script.json:
// a notes round changes lines and facts in the work files, and plan.json is what the engine shipped for that cut.
// Times come from the cut's timeline.json, where a line's times are relative to its shot; the result makes them all
// film times. Shots tile the film (each starts where the last ended; checked on the real runs).

const exec = promisify(execFile);

const CutPlan = z.object({
  title: z.string(),
  story: z.object({
    question: z.string(),
    answer: z.string(),
    facts: z.array(z.object({ id: z.string(), text: z.string(), source: z.string() })),
  }),
  shots: z.array(z.object({ facts: z.array(z.string()) })),
});

const Timeline = z.object({
  shots: z.array(
    z.object({
      start: z.number(),
      dur: z.number(),
      lines: z.array(
        z.object({ who: z.string(), text: z.string(), start: z.number(), end: z.number() }),
      ),
    }),
  ),
});

const Probe = z.object({
  streams: z.array(
    z.object({
      codec_type: z.string(),
      width: z.number().optional(),
      height: z.number().optional(),
      r_frame_rate: z.string().optional(),
      sample_rate: z.string().optional(),
      channels: z.number().optional(),
    }),
  ),
  format: z.object({ duration: z.string() }),
});

const round = (n: number): number => Math.round(n * 1000) / 1000;

async function readJson<S extends z.ZodType>(file: string, schema: S): Promise<z.infer<S>> {
  const parsed = schema.safeParse(JSON.parse(await readFile(file, 'utf8')));
  if (!parsed.success) throw new Error(`${file}: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(file)
      .on('data', (c) => hash.update(c))
      .on('error', reject)
      .on('end', () => {
        resolve(hash.digest('hex'));
      });
  });
}

async function probeMp4(file: string) {
  const { stdout } = await exec('ffprobe', [
    ...['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file],
  ]);
  const probe = Probe.parse(JSON.parse(stdout));
  const video = probe.streams.find((s) => s.codec_type === 'video');
  const audio = probe.streams.find((s) => s.codec_type === 'audio');
  const [num, den] = (video?.r_frame_rate ?? '').split('/').map(Number);
  if (video?.width === undefined || video.height === undefined || !num || !den) {
    throw new Error(`${file}: no video stream with size and frame rate`);
  }
  if (audio?.sample_rate === undefined || audio.channels === undefined) {
    throw new Error(`${file}: no audio stream`);
  }
  return {
    sha256: await sha256File(file),
    bytes: (await stat(file)).size,
    width: video.width,
    height: video.height,
    fps: round(num / den),
    audio_hz: Number(audio.sample_rate),
    channels: audio.channels,
    duration_s: round(Number(probe.format.duration)),
  };
}

/** The result of a finished job, or null while there is none (not done or failed, or no cut selected). */
export async function buildResult(varDir: string, job: Job): Promise<ReelResult | null> {
  if (job.status !== 'done' && job.status !== 'failed') return null;
  let run;
  try {
    run = await readRunRecord(varDir, job.id);
  } catch (e) {
    if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return null;
    throw e;
  }
  if (run.selected === null) return null;
  const n = run.selected.cut;
  const cut = run.cuts.find((c) => c.n === n);
  if (cut === undefined)
    throw new Error(`${job.id}: run.json selects cut ${String(n)} but has no such cut`);

  const dir = path.join(runDir(varDir, job.id), `reel-v${String(n)}`);
  const plan = await readJson(path.join(dir, 'plan.json'), CutPlan);
  const timeline = await readJson(path.join(dir, 'timeline.json'), Timeline);
  if (plan.shots.length !== timeline.shots.length) {
    throw new Error(
      `${job.id}: cut ${String(n)} has ${String(plan.shots.length)} shots in plan.json and ${String(timeline.shots.length)} in timeline.json`,
    );
  }

  const result = {
    contract: RESULT_CONTRACT,
    id: job.id,
    request_id: job.request_id,
    status: job.status,
    // a run refused when it was made stays refused: the rule became calmer since (D30)
    approved: run.approved && isApproved(cut),
    selected_cut: n,
    template: cut.template,
    voice_model: cut.voice_model,
    cost_usd: run.totals.usd,
    film_s: cut.film_s,
    mp4: await probeMp4(path.join(dir, 'reel.mp4')),
    title: plan.title,
    question: plan.story.question,
    answer: plan.story.answer,
    facts: plan.story.facts,
    shots: timeline.shots.map((shot, i) => ({
      n: i + 1,
      start_s: round(shot.start),
      end_s: round(shot.start + shot.dur),
      facts: plan.shots[i]?.facts ?? [],
      lines: shot.lines.map((l) => ({
        who: l.who,
        text: l.text,
        start_s: round(shot.start + l.start),
        end_s: round(shot.start + l.end),
      })),
    })),
    credits: await readFile(path.join(dir, 'CREDITS.md'), 'utf8'),
    review: cut.review === null ? null : { summary: cut.review.summary, scores: cut.review.scores },
    blocking_fails: cut.gates.filter((g) => g.mode === 'block' && !g.pass).map((g) => g.name),
  };
  const checked = ReelResult.safeParse(result);
  if (!checked.success)
    throw new Error(`${job.id}: result breaks its contract: ${z.prettifyError(checked.error)}`);
  return checked.data;
}
