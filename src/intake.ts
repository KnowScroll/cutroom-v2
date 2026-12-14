import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { M3Request, M3Result } from './minimax.ts';
import { Intake } from './record.ts';
import { sectionsOf } from './templates.ts';

export const MIN_SECONDS = 30;
export const MAX_SECONDS = 90;
export const DEFAULT_SECONDS = 45;

// a quote field M3 leaves null is an empty quote
const Quote = z.preprocess((v) => (v === null ? '' : v), z.string());
const ModelAnswer = Intake.extend({
  seconds: z.number().optional(),
  subject: z.string(),
  subject_kind: z.string(),
  covers: Quote,
  excludes: Quote,
});
type ModelAnswer = z.infer<typeof ModelAnswer>;

const PROMPT_FILE = new URL('./prompts/intake.txt', import.meta.url);

export interface TemplateAbout {
  name: string;
  about: string;
  /** `retired: yes` under `## checks`: intake never offers or picks it; naming it still works (design §6.2). */
  retired: boolean;
  /** `length: 70 - 80` under `## checks`: the Reel's length when the request and the caller name none (design §6.2). */
  length?: [number, number] | undefined;
}

export interface IntakeInput {
  request: string;
  /** Template the caller insists on (a name in `templatesDir`). */
  template?: string | undefined;
  /** Length the caller insists on, in seconds. */
  seconds?: number | undefined;
  /** The longest length the caller accepts: the intake's length never exceeds it. */
  maxSeconds?: number | undefined;
  /** A template the review found cannot show the subject (design §6.1): left out of the choice. */
  exclude?: { template: string; why: string } | undefined;
  /** The template folder (`var/templates` in a job); only read. */
  templatesDir: string;
  /** `templates/`: a template is retired if the original or the working copy is marked. */
  originalsDir?: string | undefined;
  m3: (req: M3Request) => Promise<M3Result>;
}

export interface IntakeResult {
  intake: Intake;
  /** What goes in brief.txt (the request verbatim plus Audience, Goal, Tone lines). */
  brief: string;
  usd: number;
}

// the engine reads `## checks` as "key: value" lines (asset_reel.mjs); this is the same line shape, for the one key intake needs
function isRetired(text: string): boolean {
  return (sectionsOf(text).get('checks') ?? '')
    .split(/\r?\n/)
    .some((l) => /^\s*-?\s*retired\s*:\s*(yes|true)\s*$/i.test(l));
}

function lengthOf(text: string): [number, number] | undefined {
  const m = /^\s*-?\s*length\s*:\s*(\d+)\s*(?:-|to)\s*(\d+)\s*$/im.exec(
    sectionsOf(text).get('checks') ?? '',
  );
  return m ? [Number(m[1]), Number(m[2])] : undefined;
}

// "in 45 seconds", "a one-minute reel", "60s": the request states its own length, which wins over the template's
const STATES_LENGTH =
  /\b(?:\d+(?:\.\d+)?|an?|half an?|one|two|ten|fifteen|twenty|thirty|forty|forty[- ]five|fifty|sixty|seventy|eighty|ninety)[\s-]*(?:s|secs?|seconds?|mins?|minutes?)\b(?=[\s-]+(?:\w+[\s-]+){0,2}(?:reel|video|clip|short|long|explainer|animation)|\s*(?:[.,;)]|$))/i;

// A patched or unrecorded working copy is kept by the sync even when the original changed, so the original's mark counts too.
async function originalIsRetired(originalsDir: string | undefined, file: string): Promise<boolean> {
  if (originalsDir === undefined) return false;
  try {
    return isRetired(await readFile(path.join(originalsDir, file), 'utf8'));
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return false;
    throw err;
  }
}

/** Every `<name>.md` in the folder except `_base.md`, with its `## about` text and its retired mark. */
export async function listTemplates(dir: string, originalsDir?: string): Promise<TemplateAbout[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.md') && !f.startsWith('_')).sort();
  const out: TemplateAbout[] = [];
  for (const file of files) {
    const text = await readFile(path.join(dir, file), 'utf8');
    const m = /^## about[ \t]*\r?\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(text);
    const about = m?.[1]?.trim();
    if (about === undefined || about === '') throw new Error(`${file}: no "## about" section`);
    const length = lengthOf(text);
    out.push({
      name: file.slice(0, -3),
      about,
      ...(length ? { length } : {}),
      retired: isRetired(text) || (await originalIsRetired(originalsDir, file)),
    });
  }
  if (out.length === 0) throw new Error(`no templates in ${dir}`);
  return out;
}

export function briefText(request: string, intake: Intake): string {
  return `${request}\n\nAudience: ${intake.audience}\nGoal: ${intake.goal}\nTone: ${intake.tone}\n`;
}

const clampSeconds = (s: number) => Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, Math.round(s)));

const plain = (t: string): string =>
  t.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
// a quote copied with its quotation marks or its sentence's full stop still counts
const quoted = (t: string): string => plain(t).replace(/^["'\s]+|["'\s.]+$/g, '');

/**
 * Design §6.2 scope check: a fit holds only with words of the template's about that cover the subject, copied from it
 * (M3 rated a planet "good" for a template about "places ... on Earth"), and never for a subject under its "Not for".
 * Returns why the claimed fit does not hold, or null.
 */
function scopeProblem(answer: ModelAnswer, about: string): string | null {
  if (answer.fit === 'none') return null;
  // "excludes": "none" is M3 saying nothing excludes the subject
  if (!['', 'none', 'n/a'].includes(quoted(answer.excludes))) {
    return `the subject falls under the "Not for" of ${answer.template} ("${answer.excludes}"), so that template has no fit`;
  }
  const covers = quoted(answer.covers);
  if (covers === '') {
    return `"covers" is empty: no words of the description of ${answer.template} cover the subject`;
  }
  const missing = missingPart(covers, scopeText(about));
  if (missing !== null) {
    return missing === covers
      ? `"covers" ("${answer.covers}") is not in the description of ${answer.template}; copy its exact words that cover the subject`
      : `"covers" ("${answer.covers}") holds "${missing}", which is not in the description of ${answer.template} (in that order, apart from its "Not for" sentence); copy its exact words that cover the subject`;
  }
  return null;
}

// The description without its "Not for ..." sentence: what it excludes never counts as cover.
const scopeText = (about: string): string => plain(about).replace(/\bnot for\b.*?(?:\. |$)/, ' ');

const isWordChar = (c: string | undefined): boolean => c !== undefined && /[a-z0-9]/.test(c);

// Where `phrase` stands in `text` from `from` as whole words, or -1.
function findPhrase(text: string, phrase: string, from: number): number {
  for (let i = text.indexOf(phrase, from); i !== -1; i = text.indexOf(phrase, i + 1)) {
    if (!isWordChar(text[i - 1]) && !isWordChar(text[i + phrase.length])) return i;
  }
  return -1;
}

/**
 * Null when the quote holds: it stands whole in the description, or each of its comma-separated parts does, as a whole
 * phrase and in order (M3 skipped list items: "organs and body processes, procedures, and any ..." for "... processes,
 * machines, devices, procedures, and any ..."). Otherwise the part that is missing (the whole quote when it is one part).
 */
function missingPart(covers: string, text: string): string | null {
  // a part with no letter or digit (a lone ",") says nothing
  const parts = covers
    .split(',')
    .map(quoted)
    .filter((p) => /[\p{L}\p{N}]/u.test(p));
  if (parts.length === 0) return covers;
  if (findPhrase(text, covers, 0) !== -1) return null;
  let at = 0;
  for (const part of parts) {
    const i = findPhrase(text, part, at);
    if (i === -1) return parts.length > 1 ? part : covers;
    at = i + part.length;
  }
  return null;
}

function parseModelJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object in the answer');
  return JSON.parse(text.slice(start, end + 1));
}

/**
 * One M3 call (one retry on bad JSON, an unknown template or a fit its quoted words do not hold), then the code-side
 * rules of design §6.2. A fit that still fails the scope check on the second answer becomes "none" (D17).
 */
export async function runIntake(input: IntakeInput): Promise<IntakeResult> {
  const excluded = input.exclude?.template;
  const all = (await listTemplates(input.templatesDir, input.originalsDir)).filter(
    (t) => t.name !== excluded,
  );
  // a retired template is never offered or picked, unless the caller named it
  const templates = all.filter((t) => !t.retired || t.name === input.template);
  if (input.template !== undefined && !templates.some((t) => t.name === input.template)) {
    throw new Error(`unknown template "${input.template}"`);
  }
  if (templates.length === 0) {
    throw new Error(
      all.length === 0
        ? `no template left besides "${String(excluded)}"`
        : 'every template is retired (retired: yes under ## checks): intake has none to choose from; name one with --template or the order\'s "template"',
    );
  }
  const names = templates.map((t) => t.name);

  const system = await readFile(PROMPT_FILE, 'utf8');
  const list = templates.map((t) => `### ${t.name}\n${t.about}`).join('\n\n');
  const lines = [`Templates:\n\n${list}`, `Request:\n${input.request}`];
  if (input.template !== undefined) {
    lines.push(
      `The caller chose the template "${input.template}": answer with that template and judge how well it fits this request.`,
    );
  }
  if (input.exclude !== undefined) {
    lines.push(
      `A reel was already made with the template "${input.exclude.template}", and its review found that template cannot show this request's subject: ${input.exclude.why}. It is left out of the list: choose from the others.`,
    );
  }
  if (input.seconds !== undefined) {
    lines.push(`The user asked for ${String(input.seconds)} seconds: use that length.`);
  }
  const user = lines.join('\n\n');
  const step = input.exclude === undefined ? 'intake' : 'reintake';

  let usd = 0;
  let problem = '';
  let lastText = '';
  const messages: M3Request['messages'] = [{ role: 'user', content: user }];
  for (let attempt = 0; attempt < 2; attempt++) {
    if (problem !== '') {
      messages.push(
        { role: 'assistant', content: lastText || '(empty)' },
        {
          role: 'user',
          content: `Your previous answer was rejected: ${problem}. Answer again with one JSON object only; "template" must be exactly one of: ${names.join(', ')}; "covers" holds words copied exactly from that template's description, or the fit is "none".`,
        },
      );
    }
    const res = await input.m3({ step, system, messages, maxTokens: 2000 });
    usd += res.usd;
    lastText = res.text;
    try {
      const parsed = ModelAnswer.parse(parseModelJson(res.text));
      const chosen = templates.find((t) => t.name === parsed.template);
      if (chosen === undefined) throw new Error(`unknown template "${parsed.template}"`);
      if (input.template !== undefined && parsed.template !== input.template) {
        throw new Error(`the template must be "${input.template}", not "${parsed.template}"`);
      }
      const scope = scopeProblem(parsed, chosen.about);
      if (scope !== null && attempt === 0) throw new Error(scope);
      // the template's own length, unless the caller or the request gave one
      const own =
        input.seconds === undefined && !STATES_LENGTH.test(input.request)
          ? chosen.length
          : undefined;
      const asked = input.seconds ?? parsed.seconds ?? DEFAULT_SECONDS;
      const intake: Intake = {
        ...parsed,
        ...(scope === null
          ? {}
          : { fit: 'none' as const, reason: `${parsed.reason} (scope check: ${scope})` }),
        seconds: Math.min(
          clampSeconds(own ? Math.min(own[1], Math.max(own[0], asked)) : asked),
          input.maxSeconds ?? MAX_SECONDS,
        ),
      };
      return { intake, brief: briefText(input.request, intake), usd };
    } catch (e) {
      problem =
        e instanceof z.ZodError ? z.prettifyError(e) : e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(`intake failed twice: ${problem}`);
}
