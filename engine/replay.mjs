#!/usr/bin/env node
// Replay recorded runs through today's checks, with no model call (cutroom-v2 #157).
//   node engine/replay.mjs run [--root <checkout>] [--out <dir>] [--runs-file <file>] [<run folder>...]
//   node engine/replay.mjs prompts [--root <checkout>] [--out <dir>]
//   node engine/replay.mjs compare <before.json> <after.json> [--strict]
// A run is read only: its recorded plan, kit, drawings and shots go through the stage page's own validateKit, validateAsset and
// validateShot (engine/stage_asset.html, the CPU canvas the engine validates with) and the exported plan checks of engine/plan_checks.mjs;
// one verdict file is written to --out, never into a run. Runs come from the command line, --runs-file (one path a line) or the
// CUTROOM_REPLAY_RUNS variable (paths joined by the platform's path delimiter). A run that is not there is skipped with a line.
// --root replays with another checkout's engine, so the same runs can be replayed before and after a change.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadEngine, loadTemplate, range } from './replay_context.mjs';
import { compareFiles } from './replay_compare.mjs';
import { buildPrompts } from './replay_prompts.mjs';

const flagArgs = ['--root', '--out', '--runs-file'];
function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (flagArgs.includes(a)) o[a.slice(2)] = argv[++i];
    else if (a.startsWith('--')) o[a.slice(2)] = true;
    else o._.push(a);
  }
  return o;
}

export function checkoutId(root) {
  const git = (...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try { const sha = git('rev-parse', '--short=7', 'HEAD'); return { sha, dirty: git('status', '--porcelain', '-uno', '--', 'engine', 'templates', 'src/prompts').length > 0 }; } catch { return { sha: 'unknown', dirty: false }; }
}
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const dirs = d => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch { return []; } };

// where a run keeps its files. A harness run folder holds reel-work/ and reel-v<N>/; a fastreel run is <name>-work/ and <name>-v<N>/ side by side
export function findRun(p) {
  const abs = path.resolve(p);
  if (fs.existsSync(path.join(abs, 'reel-work')) || dirs(abs).some(d => /^reel-v\d+$/.test(d))) return { name: path.basename(abs), work: path.join(abs, 'reel-work'), cuts: dirs(abs).filter(d => /^reel-v\d+$/.test(d)).map(d => path.join(abs, d)) };
  // a folder holding <name>-work and <name>-v<N> (a fastreel run kept in its own folder)
  const inner = dirs(abs).find(d => d.endsWith('-work'));
  const base = inner ? path.join(abs, inner.replace(/-work$/, '')) : abs.replace(/-work$/, ''), parent = path.dirname(base), stem = path.basename(base);
  const cuts = dirs(parent).filter(d => d.startsWith(`${stem}-v`) && /^v\d+$/.test(d.slice(stem.length + 1))).map(d => path.join(parent, d));
  if (fs.existsSync(`${base}-work`) || cuts.length) return { name: stem, work: `${base}-work`, cuts };
  return null;
}
const cutNo = d => +(d.match(/-v(\d+)$/)?.[1] ?? 0);

// the plan as it was rendered (the first cut), its timeline and the work folder's checkpoints
function loadRun(run) {
  const cuts = [...run.cuts].sort((a, b) => cutNo(a) - cutNo(b)), notes = [];
  const cut = cuts.find(c => readJson(path.join(c, 'plan.json')) && readJson(path.join(c, 'timeline.json')));
  if (!cut) return { reason: 'no cut folder with both plan.json and timeline.json' };
  const plan = readJson(path.join(cut, 'plan.json')), timeline = readJson(path.join(cut, 'timeline.json'));
  // a drawing, the kit or a shot saved in the work folder wins, as when asset_reel resumes (ckLoad)
  const w = f => read(path.join(run.work, f));
  plan.kit = plan.kit || w('kit.js');
  for (const a of plan.assets || []) a.code = a.code || w(`asset_${a.id}.js`);
  (plan.shots || []).forEach((s, i) => { s.code = s.code || w(`shot_${i + 1}.js`); });
  if (!plan.brief) { const j = readJson(`${run.work.replace(/-work$/, '')}-summary.json`) || readJson(path.join(path.dirname(run.work), 'reel-summary.json')); if (j?.brief) plan.brief = j.brief; }
  if (!plan.brief) notes.push('no brief recorded: the subject check was not run');
  const reference = w('reference.txt'), photos = readJson(path.join(run.work, 'photos.json'));
  return { cut: path.basename(cut), plan, timeline, notes, reference, photos, workDir: run.work };
}

// ---- the same plan checks as asset_reel.mjs checkProduction, from plan_checks.mjs and plan_repair.mjs ----
function planErrors(E, T, plan) {
  const C = E.planChecks, ck = T.checks, out = [];
  const ids = new Set((plan.assets || []).map(a => a.id)), bgs = new Set((plan.style?.backgrounds || []).map(b => b.name));
  (plan.shots || []).forEach((s, i) => {
    (s.uses || []).forEach(u => { if (!ids.has(u)) out.push(`shot ${i + 1} uses unknown asset "${u}"`); });
    if (!bgs.has(s.background)) out.push(`shot ${i + 1} uses unknown background "${s.background}"`);
  });
  const said = (plan.shots || []).flatMap(q => (q.lines || []).map(l => l.text));
  if (!T.d3 && ck.labels === 'from narration') out.push(...C.carryLabelErrors((plan.shots || []).map(q => ({ lines: q.lines, carry: q.carry }))));
  if (T.explains) out.push(...C.roleErrors(plan.style?.palette));
  if (T.explain('journey')) out.push(...C.journeyErrors(plan, said), ...C.carriedHeroErrors(plan, range(ck['hero width'])));
  if (ck['close hero width']) out.push(...C.viewErrors(plan));
  if (T.explain('charts')) out.push(...C.chartErrors(plan.shots, { lines: said, facts: (plan.story?.facts || []).map(f => f.text), max: +ck['charts at most'] || 2 }));
  for (const [id, c] of Object.entries(plan.cast || {})) if (c?.asset && !ids.has(c.asset)) out.push(`cast "${id}" is shown by unknown asset "${c.asset}"`);
  if (plan.brief && plan.subject) out.push(...C.subjectErrors(plan, plan.brief, { d3: T.d3 }));
  return out.map(String);
}

// the timeline the stage is set up with (asset_reel.mjs timeline(), over the recorded timeline.json)
function stageTimeline(T, plan, timeline, photoData) {
  const ck = T.checks;
  return { W: 1080, H: 1920, fps: 30, total: timeline.total, pixel: +ck['pixel grid'] || 0, captions: ck.captions || '', ...(ck['caption plate'] === 'on' ? { plate: true } : {}), ...(T.ink ? { ink: true } : {}), zoom: +ck['host zoom'] || 0, ...(plan.journey ? { journey: plan.journey } : {}),
    kit: plan.kit, assets: plan.assets.map(a => ({ id: a.id, w: a.w, h: a.h, code: a.code, poses: a.poses ? a.poses.map(p => p.name) : null })), shots: timeline.shots,
    ...(T.d3 ? { d3: d3Data(T, plan) } : {}), ...(T.photos ? { photos: photoData, quotes: plan.quotes || [] } : {}) };
}
const d3Data = (T, plan) => ({ mode: T.lowpoly ? 'lowpoly' : 'three', style: { font: plan.style.font, palette: plan.style.palette, backgrounds: plan.style.backgrounds },
  cast: Object.fromEntries(plan.assets.filter(a => a.kind === 'character').map(a => [a.id, { kind: a.kind, look3d: a.look3d || {} }])),
  props: Object.fromEntries(plan.assets.filter(a => a.kind !== 'character').map(a => [a.id, { kind: a.kind, size: a.size, parts: a.parts, code: a.code }])) });

async function replayRun(E, run, log) {
  const L = loadRun(run);
  if (L.reason) return { run: run.name, status: 'skipped', reason: L.reason };
  const { plan, timeline } = L;
  const want = run.template || plan.template || '', T = loadTemplate(E, want);
  if (!T) return { run: run.name, template: want, status: 'skipped', reason: `template "${want}" is not in the checkout's templates` };
  const v = { run: run.name, template: T.name, cut: L.cut, status: 'replayed', notes: [...L.notes], plan: { errors: [] }, kit: null, assets: {}, shots: {} };
  if (timeline.shots.length !== plan.shots.length) return { ...v, status: 'skipped', reason: `the timeline has ${timeline.shots.length} shots and the plan ${plan.shots.length}` };
  if (!plan.subject) v.notes.push('the plan names no subject (the run predates the check): the subject check was not run');
  v.plan.errors = planErrors(E, T, plan);
  const photoData = T.photos ? (L.photos || []).filter(p => p.file && fs.existsSync(path.join(L.workDir, p.file))).map(p => ({ id: p.id, credit: p.credit, focus: p.focus, b64: fs.readFileSync(path.join(L.workDir, p.file)).toString('base64') })) : [];
  const tl = stageTimeline(T, plan, timeline, photoData), ck = T.checks;
  // no asset has a drawing: the run drew everything in its shots (asset_reel --no-assets), so there is no hero and nothing to validate
  const noAssets = plan.assets.every(a => !a.code);
  if (noAssets) v.notes.push('no shared drawings: every shot draws its own things');
  const stage = await E.lib.launchStage(`${E.stageUrl}?cpu`);
  const page1 = async () => { const page = await stage.newPage(); if (T.ink) await page.evaluate(() => window.useInk()); return page; }; // one page at a time
  try {
    // kit: a 3D reel's kit is the engine's, never validated
    if (T.d3) v.kit = { ok: true, errors: [], note: 'engine kit (3D)' };
    else { const page = await page1(); try { const r = await page.evaluate((code, st, k) => window.validateKit(code, st, k), plan.kit, plan.style, { bgDetail: +ck['background detail'] || 0 }); v.kit = { ok: !!r.ok, errors: r.errors.map(String) }; } finally { await page.close(); } }
    // assets
    for (const a of plan.assets) {
      if (!a.code) { v.assets[a.id] = noAssets ? { ok: true, errors: [], note: 'no shared drawing' } : { ok: false, errors: ['no code recorded'] }; continue; }
      if (T.d3 && a.kind === 'character') { v.assets[a.id] = { ok: true, errors: [], note: 'built from look3d (3D)' }; continue; }
      const page = await page1();
      try {
        const r = T.d3 ? await page.evaluate((code, spec, d3) => window.validateProp3d(code, spec, d3), a.code, { id: a.id, size: a.size, parts: a.parts }, d3Data(T, plan))
          : await page.evaluate((code, sp, kit, c) => window.validateAsset(code, sp, kit, c), a.code, a, plan.kit, { assetText: ck['asset text'] || null });
        v.assets[a.id] = { ok: !!r.ok, errors: (r.errors || []).map(String) };
      } catch (e) { v.assets[a.id] = { ok: false, errors: [`replay: ${String(e.message).slice(0, 200)}`] }; } finally { await page.close(); }
    }
    // shots
    const hero = noAssets ? { id: null } : plan.assets[0], strip = T.explain('journey') && plan.journey?.length > 1;
    for (let i = 0; i < plan.shots.length; i++) {
      const s = plan.shots[i], sh = tl.shots[i], key = String(i + 1);
      if (!s.code) { v.shots[key] = { ok: false, errors: ['no code recorded'] }; continue; }
      const page = await page1();
      try {
        if (T.photos && tl.photos?.length) await page.evaluate(p => window.loadPhotos(p), tl.photos);
        const own = E.planChecks.shotChecks(ck, s);
        const heroBox = hero.code && !T.d3 ? await page.evaluate((code, spec, kit) => window.validateAsset(code, spec, kit).box, hero.code, hero, plan.kit) : null;
        const sc = { hero: ck['subject size'] === 'off' ? null : hero.id, heroBox, acting: +ck['acting beat'] || 0, heroSize: range(ck['hero size']), heroWidth: range(own['hero width']), heroCentreY: range(own['hero centre y']), labels: ck.labels || null, uses: s.uses || [], scenery: plan.assets.filter(a => a.kind === 'scenery').map(a => a.id), carryIn: plan.shots[i - 1]?.carry || [], carryOut: s.carry || [], carryHold: +s.hold || 0, numbers: ck.numbers || null };
        if (strip) sc.journey = true; if (T.explain('charts')) sc.charts = true;
        const res = await page.evaluate((code, shot, t, k) => window.validateShot(code, shot, t, k), s.code, { ...sh, code: null }, { ...tl, shots: [], photos: undefined }, sc);
        const errors = [...res.errors];
        if (ck.numbers === 'reference') { const bad = E.writer.numbersNotInSource(`${L.reference || ''} ${E.writer.requestOf(plan.brief || '')}`, (res.stats && res.stats.shown) || []); if (bad.length) errors.push(`the number(s) ${bad.map(b => `"${b}"`).join(', ')} on screen are not in the reference`); }
        if (T.photos) { const mine = [...(plan.pics || []).filter(p => p.shot === i + 1).map(p => ['photo', p.id]), ...(plan.quotes || []).filter(q => q.shot === i + 1).map(q => ['quote', q.id])]; for (const [f, id] of mine) if (!new RegExp(`h\\.${f}\\(\\s*['"\`]${id}['"\`]`).test(s.code)) errors.push(`the storyboard pins the real ${f} "${id}" in this shot: draw it with h.${f}('${id}', ...)`); }
        v.shots[key] = { ok: !!res.ok && errors.length === res.errors.length, errors: errors.map(String) };
      } catch (e) { v.shots[key] = { ok: false, errors: [`replay: ${String(e.message).slice(0, 200)}`] }; } finally { await page.close(); }
    }
    if (T.lowpoly) v.notes.push('the low-poly shot checks of asset_reel.mjs (step header, slice, label) are not replayed: they are not exported');
  } finally { await stage.browser.close(); }
  log(`${run.name}: ${T.name}: kit ${v.kit.ok ? 'ok' : 'FAIL'}, assets ${Object.values(v.assets).filter(x => x.ok).length}/${Object.keys(v.assets).length}, shots ${Object.values(v.shots).filter(x => x.ok).length}/${Object.keys(v.shots).length}, plan ${v.plan.errors.length ? `${v.plan.errors.length} errors` : 'ok'}`);
  return v;
}

// <run folder>@<template>: replay a run with another template than its plan names (a run whose plan names a later template)
const splitTemplate = p => { const i = p.lastIndexOf('@'); return i > 0 && !/[\\/]/.test(p.slice(i + 1)) ? [p.slice(0, i), p.slice(i + 1)] : [p, null]; };
const insideOf = (dir, parent) => { const r = path.relative(parent, dir); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };

export function runList(args, env = process.env) {
  const out = [...args._];
  if (args['runs-file']) out.push(...(read(args['runs-file']) || '').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')));
  if (env.CUTROOM_REPLAY_RUNS) out.push(...env.CUTROOM_REPLAY_RUNS.split(path.delimiter).map(l => l.trim()).filter(Boolean));
  return [...new Set(out)];
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2), args = parseArgs(rest);
  const log = l => console.log(l);
  if (cmd === 'compare') {
    const [a, b] = args._; if (!a || !b) { console.error('usage: replay.mjs compare <before.json> <after.json> [--strict]'); process.exit(2); }
    const r = compareFiles(a, b, { strict: !!args.strict }); console.log(r.text); process.exit(r.exit);
  }
  if (cmd !== 'run' && cmd !== 'prompts') { console.error('usage: replay.mjs run|prompts|compare ...'); process.exit(2); }
  const E = await loadEngine(args.root || undefined), id = checkoutId(E.root);
  const outDir = path.resolve(args.out || process.env.CUTROOM_REPLAY_OUT || 'replay-out');
  const paths = cmd === 'run' ? runList(args) : [];
  const runs = [], skipped = [];
  for (const p of paths) {
    const [at, tpl] = splitTemplate(p), r = findRun(at); if (r && tpl) r.template = tpl;
    if (!r) { log(`skipped ${at}: no such run folder`); skipped.push({ path: at }); continue; }
    if (insideOf(outDir, path.resolve(at)) || insideOf(outDir, r.work)) { console.error(`--out ${outDir} is inside the run ${p}: a run is only read`); process.exit(2); }
    runs.push(r);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = `${id.sha}${id.dirty ? '-dirty' : ''}`;
  if (cmd === 'prompts') {
    const snap = await buildPrompts(E); const file = path.join(outDir, `prompts-${stamp}.json`);
    fs.writeFileSync(file, JSON.stringify({ kind: 'prompts', version: 1, checkout: id, ...snap }, null, 1));
    const n = Object.keys(snap.templates).length, bad = snap.errors.length;
    log(`prompt snapshot: ${n} templates, ${bad} steps that throw${snap.errors.map(e => `\n  ${e.template} ${e.step}: ${e.message}`).join('')}\nwrote ${file}`);
    process.exit(bad ? 1 : 0);
  }
  const verdicts = [];
  for (const r of runs) { // one run, one browser, one page at a time
    try { verdicts.push(await replayRun(E, r, log)); } catch (e) { verdicts.push({ run: r.name, status: 'skipped', reason: `replay failed: ${String(e.message).slice(0, 300)}` }); }
    const v = verdicts.at(-1); if (v.status !== 'replayed') log(`${r.name}: cannot be replayed: ${v.reason}`);
  }
  const file = path.join(outDir, `verdict-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify({ kind: 'replay', version: 1, checkout: id, runs: verdicts, missing: skipped.length }, null, 1));
  log(`replayed ${verdicts.filter(v => v.status === 'replayed').length} of ${paths.length} runs (${skipped.length} not found)\nwrote ${file}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(e => { console.error(`FAILED: ${e.stack || e.message}`); process.exit(2); });
