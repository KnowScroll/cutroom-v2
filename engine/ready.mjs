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
export function applyReady(plan, log = () => {}, only = null, look = 'ink') {
  const lib = library(), places = {}, ids = {}, oldW = {};
  for (const a of plan.assets || []) {
    const why = {}, id = lib.matchThing(a, why);
    if (why.blocked) log(`asset ${a.id}: not a ready drawing, it names "${why.blocked.word.replace(/\*$/, '')}", which the ${why.blocked.thing} drawing cannot show; the model draws it`);
    if (!id || (only && only.things?.[a.id] !== id)) continue;
    const t = lib.THINGS[id], was = a.w;
    oldW[a.id] = was;
    Object.assign(a, { ready: id, description: describe(t, look), ...(look === 'soft' ? { w: softSize(t).w, h: softSize(t).h } : { w: t.w, h: t.h }), animated: t.animated, params: t.params.map(p => ({ ...p })), states: t.states.map(s => ({ ...s })), code: lib.assetCode(id, a.id) });
    delete a.poses; delete a.look3d; ids[a.id] = id;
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
    const why = {}, id = lib.matchPlace(b, look, why);
    if (why.blocked) log(`background ${b.name}: not a ready place, it names "${why.blocked.word.replace(/\*$/, '')}", which the ${why.blocked.place} place cannot show; the model draws it`);
    if (!id || (only && only.places?.[b.name] !== id)) continue;
    places[b.name] = id; log(`background ${b.name}: ready place "${id}" replaces the kit's drawing of it`);
  }
  plan.ready = Object.keys(ids).length || Object.keys(places).length ? { places, things: ids, look } : null;
  return plan.ready;
}
