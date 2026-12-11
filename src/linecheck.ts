import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { M3Request, M3Result } from './minimax.ts';
import type { HarnessCall, ReviewNotes } from './record.ts';
import { referenceBlock } from './review.ts';

const PROMPT_FILE = new URL('../engine/prompts/factcheck.txt', import.meta.url);

const WorkPlan = z.object({
  story: z
    .object({
      idea: z.string().optional(),
      takeaway: z.string().optional(),
      facts: z
        .array(
          z.object({
            id: z.string(),
            text: z.string(),
            source: z.string().optional(),
            calc: z.string().optional(),
          }),
        )
        .optional(),
    })
    .optional(),
  shots: z.array(z.object({ lines: z.array(z.object({ who: z.string(), text: z.string() })) })),
});

const Answer = z.object({
  problems: z
    .array(
      z.object({
        shot: z.union([z.number(), z.string()]).optional(),
        kind: z.string().optional(),
        claim: z.string().optional(),
        problem: z.string().optional(),
      }),
    )
    .optional(),
});

export interface LineCheckResult {
  /** The notes with the line notes the fact check refused removed. */
  notes: ReviewNotes;
  /** One entry per refused line note, with the claim and why. */
  ignored: string[];
  /** The harness call the check made (none when the notes held no lines). */
  call: HarnessCall | null;
}

function parseAnswer(text: string): z.infer<typeof Answer> {
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('no JSON object in the answer');
  return Answer.parse(JSON.parse(text.slice(a, b + 1)));
}

/**
 * The lines a review writes go through the writer's own fact check (engine/prompts/factcheck.txt, with the brief, the
 * reference and the fact sheet) before they are applied (D26): the script as it would read with them is checked, and a
 * line note whose shot has a wrong or unsupported claim is dropped, so the shot keeps its old lines. A "conflict"
 * between the brief and the reference is reported, not a reason to refuse. No usable answer after one retry drops every
 * line note: lines nobody checked are not used.
 */
export async function checkReviewLines(input: {
  workDir: string;
  brief: string;
  notes: ReviewNotes;
  step: string;
  m3: (req: M3Request) => Promise<M3Result>;
}): Promise<LineCheckResult> {
  const { notes } = input;
  const changed = Object.keys(notes.lines ?? {});
  if (changed.length === 0) return { notes, ignored: [], call: null };
  const file = path.join(input.workDir, 'plan.json');
  const parsed = WorkPlan.safeParse(JSON.parse(await readFile(file, 'utf8')));
  if (!parsed.success) throw new Error(`${file}: ${z.prettifyError(parsed.error)}`);
  const plan = parsed.data;
  const script = plan.shots
    .map((s, i) => {
      const lines = notes.lines?.[String(i + 1)] ?? s.lines;
      return `SHOT ${String(i + 1)}\n${lines.map((l) => `${l.who === 'narrator' ? 'Narrator' : l.who}: ${l.text}`).join('\n')}`;
    })
    .join('\n\n');
  const facts = (plan.story?.facts ?? [])
    .map(
      (f) =>
        `${f.id}: ${f.text}${f.source === 'derived' && f.calc !== undefined ? ` [derived: ${f.calc}]` : ''}`,
    )
    .join('\n');
  const idea = plan.story?.idea === undefined ? '' : `\n\nIDEA: ${plan.story.idea}`;
  const takeaway = plan.story?.takeaway === undefined ? '' : `\nTAKEAWAY: ${plan.story.takeaway}`;
  const system = `${(await readFile(PROMPT_FILE, 'utf8')).trim()}${await referenceBlock(input.workDir)}`;
  const user = `BRIEF\n${input.brief}\n\nFACT SHEET (a derived fact shows the engine's arithmetic)\n${facts}${idea}${takeaway}\n\nSCRIPT\n${script}\n\nReturn only the JSON object.`;
  const messages: M3Request['messages'] = [{ role: 'user', content: user }];

  let usd = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  const everyLine = (why: string): LineCheckResult => ({
    notes: { ...notes, lines: {} },
    ignored: changed.map((k) => `lines of shot ${k}: ${why}`),
    call: { step: input.step, tokens_in: tokensIn, tokens_out: tokensOut, usd },
  });
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    let res: M3Result;
    try {
      res = await input.m3({ step: input.step, system, messages });
    } catch (e) {
      // The check failing is not the job failing: lines nobody checked are dropped, as for an unusable answer.
      return everyLine(`the fact check failed (${e instanceof Error ? e.message : String(e)})`);
    }
    usd += res.usd;
    tokensIn += res.usage.input + res.usage.cached;
    tokensOut += res.usage.output;
    let answer: z.infer<typeof Answer>;
    try {
      answer = parseAnswer(res.text);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      if (attempt === 2) return everyLine(`the fact check gave no usable answer (${why})`);
      messages.push(
        { role: 'assistant', content: res.text || '(empty)' },
        { role: 'user', content: `Not usable: ${why}. Return only the JSON object.` },
      );
      continue;
    }
    const refused = new Map<string, string>();
    for (const p of answer.problems ?? []) {
      if (p.kind === 'conflict') continue;
      const why = `"${p.claim ?? ''}": ${p.problem ?? 'wrong or unsupported'}`;
      if (/^\s*(idea|takeaway)\s*$/i.test(String(p.shot ?? ''))) continue;
      const digits = /\d+/.exec(String(p.shot ?? ''))?.[0];
      if (digits === undefined) {
        // A problem we cannot place on a shot could be about any changed line: refuse them all.
        for (const k of changed) refused.set(k, `${why} (the problem names no readable shot)`);
        continue;
      }
      const shot = String(Number(digits));
      if (changed.includes(shot)) refused.set(shot, why);
    }
    const kept = Object.fromEntries(
      Object.entries(notes.lines ?? {}).filter(([k]) => !refused.has(k)),
    );
    return {
      notes: { ...notes, lines: kept },
      ignored: [...refused].map(
        ([k, why]) => `lines of shot ${k}: refused by the fact check, ${why}`,
      ),
      call: { step: input.step, tokens_in: tokensIn, tokens_out: tokensOut, usd },
    };
  }
  throw new Error('unreachable');
}
