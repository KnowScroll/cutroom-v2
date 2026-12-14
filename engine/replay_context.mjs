// Replay tool (#157): what the replay and the prompt snapshot need from an engine checkout and from a template.
// asset_reel.mjs is a script that starts a run when it is imported, so its template reading, its switches (`## checks`) and its guide()
// cannot be imported; the few lines below are the same, and test/replay.test.ts fails when one of them in asset_reel.mjs changes, so the
// two cannot drift silently. When asset_reel.mjs exports them (behind a main guard), import them here instead.
// Everything else is imported from the checkout under test (--root), so two checkouts are replayed with the same tool.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const SECTIONS = ['about', 'look', 'motion', 'story', 'plan', 'sound', 'assets', 'shots', 'director'];
export const ownRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// the engine modules of one checkout (its own lib, checks, prompts and writer), imported from its files
export async function loadEngine(root = ownRoot) {
  root = path.resolve(root);
  const load = f => import(pathToFileURL(path.join(root, 'engine', f)).href);
  const [lib, promptExample, planChecks, planRepair, writer, audio] = await Promise.all(['lib.mjs', 'prompt_example.mjs', 'plan_checks.mjs', 'plan_repair.mjs', 'writer.mjs', 'audio.mjs'].map(load));
  return { root, lib, promptExample, planChecks, planRepair, writer, audio, stageUrl: pathToFileURL(path.join(root, 'engine', 'stage_asset.html')).href, templateDir: process.env.CUTROOM_TEMPLATE_DIR ? path.resolve(process.env.CUTROOM_TEMPLATE_DIR) : path.join(root, 'templates') };
}

// the same lines as asset_reel.mjs: parseMd, checks, range, list
export const parseMd = f => { const o = {}; let cur = null; for (const ln of fs.readFileSync(f, 'utf8').split(/\r?\n/)) { const m = ln.match(/^##\s+(\w+)\s*$/); if (m) cur = o[m[1].toLowerCase()] = []; else if (cur) cur.push(ln); } return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.join('\n').trim()])); };
export const checksOf = own => Object.fromEntries((own.checks || '').split(/\r?\n/).map(l => l.match(/^\s*-?\s*([a-z ]+?)\s*:\s*(.+?)\s*$/i)).filter(Boolean).map(m => [m[1].toLowerCase(), m[2]]));
export const range = s => (s ? s.split(/\s*(?:-|to)\s*/).map(Number) : null);
export const list = s => (s ? s.split(',').map(x => x.trim().toLowerCase()).filter(Boolean) : []);

export const templateNames = E => fs.readdirSync(E.templateDir).filter(f => f.endsWith('.md') && !f.startsWith('_')).map(f => f.slice(0, -3)).sort();

// a template: its sections, its checks and the switches asset_reel.mjs derives from them (EXPLAIN, INK, ADDS, D3MODE, LPMODE, PHOTOMODE)
export function loadTemplate(E, ref) {
  const file = /\.md$/i.test(ref) ? path.resolve(ref) : path.join(E.templateDir, `${ref}.md`);
  if (!fs.existsSync(file)) return null;
  const base = parseMd(path.join(E.templateDir, '_base.md')), own = parseMd(file), ck = checksOf(own);
  const explain = k => ({ journey: 'strip', charts: 'explained' })[k] === String(ck[k] || '').toLowerCase();
  const T = {
    ref, name: path.basename(ref).replace(/\.md$/i, ''), base, own, checks: ck,
    explain, ink: ck.drawing === 'ink', d3: /^(three|lowpoly)$/i.test(ck.renderer || ''), lowpoly: /^lowpoly$/i.test(ck.renderer || ''),
    photos: /^commons$/i.test(ck.photos || ''), explains: explain('journey') || explain('charts'),
  };
  T.adds = { onewhy: String(ck.story || '').toLowerCase() === 'one why', journey: explain('journey'), charts: explain('charts'), view: !!ck['close hero width'], ink: T.ink };
  T.prompt = step => E.promptExample.promptFor(step, fs.readFileSync(path.join(E.root, 'engine', 'prompts', `${step}.txt`), 'utf8'), T.adds);
  T.guide = (...keys) => `REEL TEMPLATE "${T.name}". Follow these directions exactly; they override any general habit.\n\n` + keys.map(k => { const b = E.promptExample.baseFor(k, base[k], T.adds), t = [explain('charts') && b ? E.planChecks.withoutGraph(b) : b, own[k]].filter(Boolean).join('\n\n'); return t ? `## ${k.toUpperCase()}\n${t}` : ''; }).filter(Boolean).join('\n\n');
  return T;
}
