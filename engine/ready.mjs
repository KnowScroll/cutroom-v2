// cutroom-v2 #183: the Node side of the ready-made drawings (engine/ready.js). It reads the library's names, boxes and params from that
// file (no canvas call runs when it loads), matches a plan's assets and backgrounds to it, and rewrites the matched assets so that every
// later step sees what really exists: no model call draws them, their params, states and box are the library's, and the shots are told
// only those. Ready drawings are switched on by "ready drawings: on" in a template's checks.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

let LIB = null;
export function library() {
  if (LIB) return LIB;
  const window = {}; vm.runInNewContext(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'ready.js'), 'utf8'), { window });
  return (LIB = window.READY);
}

// match the plan's assets and backgrounds; changes the matched assets in place and returns the spec the stage needs ({places}), or null
// when nothing matched. A restored plan gets the same answer: the plan itself is never saved with these changes.
export function applyReady(plan, log = () => {}) {
  const lib = library(), places = {}, ids = {};
  for (const a of plan.assets || []) {
    const id = lib.matchThing(a); if (!id) continue;
    const t = lib.THINGS[id];
    Object.assign(a, { ready: id, description: t.description, w: t.w, h: t.h, animated: t.animated, params: t.params.map(p => ({ ...p })), states: t.states.map(s => ({ ...s })), code: lib.assetCode(id) });
    delete a.poses; delete a.look3d; ids[a.id] = id;
    log(`asset ${a.id}: ready drawing "${id}", no model call; its params are ${t.params.map(p => p.name).join(', ')}`);
  }
  // the plan's own params for a matched thing are unknown to the drawing: a shot is never told about them
  for (const s of plan.shots || []) for (const c of s.carry || []) {
    const id = ids[c?.thing]; if (!id || !c.look || typeof c.look !== 'object') continue;
    const known = new Set(library().THINGS[id].params.map(p => p.name)); c.look = Object.fromEntries(Object.entries(c.look).filter(([k]) => known.has(k)));
  }
  for (const b of plan.style?.backgrounds || []) {
    const id = lib.matchPlace(b); if (!id) continue;
    places[b.name] = id; log(`background ${b.name}: ready place "${id}" replaces the kit's drawing of it`);
  }
  plan.ready = Object.keys(ids).length || Object.keys(places).length ? { places, things: ids } : null;
  return plan.ready;
}
