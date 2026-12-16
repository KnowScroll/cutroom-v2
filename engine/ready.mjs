// cutroom-v2 #183: the Node side of the ready-made drawings (engine/ready.js). It reads the library's names, boxes and params from that
// file (no canvas call runs when it loads), matches a plan's assets and backgrounds to it, and rewrites the matched assets so that every
// later step sees what really exists: no model call draws them, their params, states and box are the library's, and the shots are told
// only those. Ready drawings are switched on by "ready drawings: on" in a template's checks.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

// the flat looks (soft) draw every thing so that half the longest side of what is drawn is 272 px at scale 1 (the template's rule: a shot draws
// it with radius R using scale R / 272): its box and its drawing are scaled by the thing's `fit`, and the description says what is where
const softSize = t => { const k = t.fit || 1; return { w: Math.round(t.w * k), h: Math.round(t.h * k), k }; };
const describe = (t, look) => {
  const k = look === 'soft' ? softSize(t).k : 1, fill = x => x.replace(/@(\w)/g, (_, c) => String(Math.round({ R: 150, G: 480 }[c] * k))), d = fill(t.description);
  if (t.sizeNote) return `${d} ${fill(t.sizeNote)}`; // a thing whose box is not its disc says its own scale
  return look === 'soft' ? `${d} Its radius is 272 px at scale 1: a shot draws it with radius R using scale R / 272.` : d;
};
let LIB = null;
export function library() {
  if (LIB) return LIB;
  const window = {}; vm.runInNewContext(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'ready.js'), 'utf8'), { window });
  return (LIB = window.READY);
}

// match the plan's assets and backgrounds; changes the matched assets in place and returns the spec the stage needs ({places}), or null
// when nothing matched. A restored plan gets the same answer: the plan itself is never saved with these changes.
// look: 'ink' (an outline round every part) or 'soft' (flat, no outline; the kurzgesagt look); the stage draws in it
// only: a saved match ({things: {assetId: libraryId}, places: {name: libraryId}}); with it, nothing else is matched (a resumed work folder)
// #188: a blood story arranged by code. Haemoglobin is a molecule inside a red blood cell, so a shot that shows it large never shows the cell
// or the vessel beside it at the same size; the place behind it says where it is. The muscle the lines name is the ready muscle cell.
const BLOOD = ['haemoglobin', 'red_blood_cell'], AROUND = /\b(?:vessel|capillar(?:y|ies)|artery|vein|bloodstream)\b/i, spaced = t => String(t || '').replace(/[_-]+/g, ' ');
function arrangeBlood(plan, lib, log) {
  const kind = Object.fromEntries((plan.assets || []).map(a => [a.id, lib.matchThing(a, {})])), hb = Object.keys(kind).find(k => kind[k] === 'haemoglobin'); if (!hb) return;
  const outer = (plan.assets || []).filter(a => kind[a.id] === 'red_blood_cell' || (!kind[a.id] && AROUND.test(spaced(a.id)))).map(a => a.id);
  const said = s => (s.lines || []).map(l => l.text || l).join(' ');
  for (const [i, s] of (plan.shots || []).entries()) {
    if (!Array.isArray(s.uses) || !s.uses.includes(hb) || s.beat === 'meet') continue; // the shot that meets the hero may open its cell to show it inside
    const out = s.uses.filter(u => outer.includes(u)); if (!out.length) continue;
    s.uses = s.uses.filter(u => !out.includes(u)); if (Array.isArray(s.carry)) s.carry = s.carry.filter(c => !out.includes(c?.thing));
    s.idea = `${s.idea || ''} SIZE: ${hb} is one molecule inside a red blood cell, seen hugely magnified. Do not draw ${out.map(spaced).join(' or ')} in this shot, whatever the text above says: the place behind it already shows where we are.`;
    log(`shot ${i + 1}: ${out.join(' and ')} taken out, ${hb} is a molecule inside it and would stand beside it at the same size`);
  }
  const used = new Set((plan.shots || []).flatMap(s => s.uses || []));
  for (const id of outer) if (!used.has(id) && plan.assets.length > 1) { plan.assets = plan.assets.filter(a => a.id !== id); log(`asset ${id}: no shot shows it any more, taken out`); }
  const MUSCLE = /\bmuscles?\b/i, want = (plan.shots || []).filter((s, i) => i > 0 && !s.chart && s.view !== 'close' && Array.isArray(s.uses) && MUSCLE.test(said(s)));
  if (want.length && !Object.values(kind).includes('muscle_cell') && plan.assets.length < 5) {
    plan.assets.push({ id: 'muscle_cell', kind: 'prop', description: 'A muscle cell.', w: 900, h: 420 });
    for (const s of want) { s.uses.push('muscle_cell'); s.idea = `${s.idea || ''} The muscle is the asset muscle_cell, at the side the oxygen flies to: the oxygen that leaves ${hb} ends inside it.`; }
    log(`asset muscle_cell: added, ${want.length} shot${want.length > 1 ? 's' : ''} say it`);
  }
}
// the spoken lines of a plan, a text for each shot: some things are drawn for one story only (#199, engine/ready.js)
export const saidIn = plan => (plan?.shots || []).map(s => (s.lines || []).map(l => l.text || l).join(' '));
// asset a becomes the ready drawing id: its box, params, states and code are the library's
export function takeReady(a, id, look = 'ink') {
  const lib = library(), t = lib.THINGS[id];
  Object.assign(a, { ready: id, description: describe(t, look), ...(look === 'soft' ? { w: softSize(t).w, h: softSize(t).h } : { w: t.w, h: t.h }), animated: t.animated, params: t.params.map(p => ({ ...p })), states: t.states.map(s => ({ ...s })), code: lib.assetCode(id, a.id) });
  delete a.poses; delete a.look3d; return a;
}
export function applyReady(plan, log = () => {}, only = null, look = 'ink') {
  const lib = library(), places = {}, ids = {}, oldW = {}, arranged = !only || !!only.arranged; // a folder drawn before #188 keeps its own arrangement
  if (arranged) arrangeBlood(plan, lib, log);
  for (const a of plan.assets || []) {
    const why = {}, id = lib.matchThing(a, why, saidIn(plan));
    if (why.story) log(`asset ${a.id}: not a ready drawing, the ${why.story.thing} drawing is only for the story of the colour of our own sky, and ${why.story.word ? `this plan names "${why.story.word}"` : `the lines never say ${why.story.needs}`}; the model draws it`);
    if (why.blocked) log(`asset ${a.id}: not a ready drawing, it names "${why.blocked.word.replace(/\*$/, '')}", which the ${why.blocked.thing} drawing cannot show; the model draws it`);
    if (!id || (only && only.things?.[a.id] !== id)) continue;
    const t = lib.THINGS[id], was = a.w;
    oldW[a.id] = was;
    takeReady(a, id, look); ids[a.id] = id;
    log(`asset ${a.id}: ready drawing "${id}", no model call; its params are ${t.params.map(p => p.name).join(', ')}`);
  }
  // a carried thing is held across a cut at the plan's own size: when the library's box differs from the plan's by more than 10% in
  // width it would jump on screen, so that carry is dropped (never rescaled). The plan's own params are unknown to the drawing: a shot
  // is never told about them
  for (const [i, s] of (plan.shots || []).entries()) if (Array.isArray(s.carry)) s.carry = s.carry.filter(c => {
    const id = ids[c?.thing]; if (!id) return true;
    const was = oldW[c.thing], now = plan.assets.find(x => x.id === c.thing)?.w;
    if (was > 0 && Math.abs(now - was) / was > 0.1) { log(`shot ${i + 1}: the carry of ${c.thing} is dropped, the ready drawing is ${now} wide and the plan's was ${was}`); return false; }
    return true;
  });
  for (const s of plan.shots || []) for (const c of s.carry || []) {
    const id = ids[c?.thing]; if (!id || !c.look || typeof c.look !== 'object') continue;
    const known = new Set(library().THINGS[id].params.map(p => p.name)); c.look = Object.fromEntries(Object.entries(c.look).filter(([k]) => known.has(k)));
  }
  for (const b of plan.style?.backgrounds || []) {
    const why = {}; let id = lib.matchPlace(b, look, why);
    // #188: in a blood story a place the model invented for the blood ("circulation_counter") is the vessel; one in the lungs is the lungs
    if (arranged && !id && !why.blocked && !b.plain && Object.values(ids).some(v => BLOOD.includes(v))) { const t = spaced(b.name); id = /\b(?:lungs?|alveol\w*)\b/i.test(t) ? 'lungs' : /\b(?:blood|circulat\w*|plasma)\b/i.test(t) || AROUND.test(t) ? 'vessel' : null; }
    if (why.blocked) log(`background ${b.name}: not a ready place, it names "${why.blocked.word.replace(/\*$/, '')}", which the ${why.blocked.place} place cannot show; the model draws it`);
    if (!id || (only && only.places?.[b.name] !== id)) continue;
    places[b.name] = id; log(`background ${b.name}: ready place "${id}" replaces the kit's drawing of it`);
  }
  plan.ready = Object.keys(ids).length || Object.keys(places).length ? { places, things: ids, look, ...(arranged ? { arranged } : {}) } : null;
  return plan.ready;
}
