// Replay tool (#157): the prompt snapshot. For every template, the system request of each step, built the way asset_reel.mjs, writer.mjs
// and src/review.ts build it (the same prompt files, the same template guide, the same example swaps of prompt_example.mjs), with a
// fixed input (voice model, no reference). Two snapshots made by two checkouts show which templates' requests a change moved.
// A step that throws is recorded as "THROWS: <message>" and listed in errors, so a prompt edit that breaks a template is seen here.
// The composition below mirrors the closures of asset_reel.mjs and writer.mjs (not exported); test/replay.test.ts fails when
// those lines change.
import fs from 'node:fs';
import path from 'node:path';
import { loadTemplate, templateNames, SECTIONS, list } from './replay_context.mjs';

export const FIXED = { voices: 'gemini-tts' };

export async function buildPrompts(E) {
  const { DEVICES } = E.writer, DEVICE_TEXT = Object.entries(DEVICES).map(([k, v]) => `- ${k}: ${v}`).join('\n');
  const voices = E.audio.voiceGuide(FIXED.voices), feels = E.audio.MUSIC_FEELS;
  const reviewTxt = fs.readFileSync(path.join(E.root, 'src', 'prompts', 'review.txt'), 'utf8');
  const templates = {}, errors = [];
  for (const name of templateNames(E)) {
    const T = loadTemplate(E, name), P = T.prompt, G = T.guide, one = T.adds.onewhy;
    const storyGuide = () => G('about', 'story', 'plan', 'sound'), ck = T.checks, beats = list(ck.beats), need = list(ck['required beats']);
    const steps = {
      facts: () => `${P('facts')}${one ? `\n\n${P('factswhy')}` : ''}\n\n${G('about', 'story')}`,
      spine: () => `${P('spine').replace('{{DEVICES}}', DEVICE_TEXT).replace('{{DEVICE_NAMES}}', Object.keys(DEVICES).join(', '))}\n\n${one ? `${P('spinewhy')}\n\n` : ''}${storyGuide()}${beats.length ? `\n\nBEATS: give every shot a "beat" from: ${beats.join(', ')}. Required: ${need.join(', ') || 'none'}.` : ''}`,
      script: () => `${P('script').replace('{{VOICES}}', voices).replace('{{FEELS}}', feels)}\n\n${one ? `${P('scriptwhy')}\n\n` : ''}${storyGuide()}`,
      viewer: () => P('viewer'),
      factcheck: () => P('factcheck'),
      plan: () => `${P('plan')}${T.d3 ? `\n\n${P(T.lowpoly ? 'plan3dlp' : 'plan3d')}` : ''}${T.photos ? `\n\n${P('planphotos')}` : ''}${T.explains ? `\n\n${P('planexplain')}` : ''}\n\n${G('about', 'look', 'motion', 'plan', 'sound', 'assets', 'shots')}`,
      poses: () => P('poses'),
      kit: () => `${P('kit')}\n\n${G('look', 'motion')}`,
      asset: () => `${P(T.d3 ? (T.lowpoly ? 'draw3dlp' : 'draw3d') : 'draw')}\n\n${G('look', 'assets')}`,
      sheet: () => `${P('sheet')}\n\n${G('look', 'assets')}`,
      shot: () => `${T.explain('charts') ? E.planChecks.withoutGraph(P('shot')) : P(T.d3 ? 'shot3d' : 'shot')}${T.photos ? `\n\n${P('shotphotos')}` : ''}${T.explains ? `\n\n${P('shotexplain')}` : ''}\n\n${G('look', 'motion', 'shots')}`,
      director: () => `${P('director')}\n\nJudge the cut against the template it was made with:\n\n${G(...SECTIONS)}`,
      // the harness's review (src/review.ts): its own prompt file and a guide with no example swaps
      review: () => `${reviewTxt.trim()}\n\nJudge the cut against the template it was made with:\n\n${harnessGuide(E, name)}`,
    };
    templates[name] = {};
    for (const [step, build] of Object.entries(steps)) {
      try { templates[name][step] = build(); } catch (e) { const message = String(e.message).slice(0, 300); templates[name][step] = `THROWS: ${message}`; errors.push({ template: name, step, message }); }
    }
  }
  return { fixed: FIXED, templates, errors };
}

// src/review.ts templateGuide: per section the _base.md text, then the template's
function harnessGuide(E, name) {
  const T = loadTemplate(E, name), parts = SECTIONS.map(k => { const t = [T.base[k], T.own[k]].filter(x => x !== undefined && x !== '').join('\n\n'); return t === '' ? '' : `## ${k.toUpperCase()}\n${t}`; }).filter(p => p !== '');
  return `REEL TEMPLATE "${name}". Follow these directions exactly; they override any general habit.\n\n${parts.join('\n\n')}`;
}
