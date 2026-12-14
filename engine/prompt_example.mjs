import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { roleErrors } from './plan_checks.mjs';

// cutroom-v2 #141: a step's prompt made to agree with the template. Run 20261213-183155: plan.txt shows a complete example JSON without
// "stop", "view", "journey" and "chart", and the pages after it only describe them; the model filled in the example and left out the rest.
// So every field this template needs stands IN the example, at its place, with a value, and no line of a prompt says the opposite of the
// template. There is one source: engine/prompts/*.txt and templates/_base.md. This file only replaces named lines of them, and only for a
// template whose checks ask for it ("story: one why", "journey: strip", "charts: explained", "drawing: ink"); every other template gets
// the files as they are. A line that is no longer there throws, so a later edit of a prompt cannot silently drop a field.

// [from, to] pairs: each "from" must be in the text exactly once. A "from" ending in "..." stands for its whole line
export function swapText(name, text, pairs) {
  text = text.replace(/\r\n/g, '\n');
  for (const [from, to] of pairs) {
    let at = from;
    if (from.endsWith('...')) { const head = from.slice(0, -3).trimStart(), lines = text.split('\n').filter(l => l.trimStart().startsWith(head)); if (lines.length !== 1) throw new Error(`prompt_example: "${head}" is ${lines.length ? `on ${lines.length} lines` : 'no longer a line'} of ${name}`); at = lines[0]; }
    const n = text.split(at).length - 1; if (n !== 1) throw new Error(`prompt_example: "${at.slice(0, 80)}" is ${n ? `${n} times` : 'no longer'} in ${name}`);
    text = to === null ? text.replace(`${at}\n`, () => '').replace(at, () => '') : text.replace(at, () => to);
  }
  return text;
}

const CHART = '{"x": {"name": "STEAM IN THE CHANNEL", "low": "NONE", "high": "FULL", "places": [{"name": "DISC", "at": 0.75}, {"name": "SWITCH", "at": 0.25}]}, "y": {"name": "HOW FAR IT BENDS", "low": "FLAT", "high": "BENT"}, "lines": [{"name": "", "shape": "s-curve", "mid": 0.5}], "dot": "the disc", "means": "The more steam there is, the more the disc bends.", "marks": ["LITTLE STEAM: STAYS FLAT", "LOTS OF STEAM: BENDS FULLY"]}';
const PALETTE = '"palette": {"hero": "#3f46c8", "hero2": "#5b7cf0", "follow": "#ffc61a", "other": "#158a78", "strong": "#c8321f", "ink": "#1d1a4a", "paper": "#fffaf0"},';

const PLAN = on => [
  ...(on.example && !on.ink ? [['- Art direction: pick ONE distinctive...', '- Art direction: the template gives the art style, the palette and the font. Describe this topic in them; never choose another style.']] : []),
  ...(on.journey || on.charts ? [['"palette": {"bg"...', `    ${PALETTE}`]] : []),
  ...(on.ink ? [
    ['"font": "Barlow"...', '    "font": "Nunito",'],
    ['"description": "2 to 4 sentences: the art style...', '    "description": "light, flat cutaway drawn in ink: pale places, strong flat colours, rounded shapes, one even 7 px ink outline; then one sentence on this topic",'],
    ['"kind": "character" | "vehicle"...', '      "kind": "prop",   ("prop": a thing or a part, a molecule, a machine; "character": only a person or an animal; "vehicle"; "scenery": what the hero sits in)'],
    // "param" is a word for a name here, and run 20261213-183155 copied it: {"param": "state", "value": "unbound"}
    ['"params": [ {"name": "param"...', '      "params": [ {"name": "seats", "type": "number", "description": "how many of its four seats are filled, 0 to 4"} ],'],
    ['"states": [ { "param": value...', '      "states": [ {"seats": 0}, {"seats": 4} ]   (1 to 3 sets of params to preview it with: each has the param\'s own name and a real value, never the words "param" or "value")'],
    ['- Art direction: pick ONE distinctive...', '- Art direction: the template gives the art style, the palette and the font. Describe this topic in them; never choose another style.'],
    ['(tools, icons, particles, arrows, labels)', '(the traveller, arrows, tags)'],
  ] : []),
  ...(on.journey ? [['"cast": { "<every speaker id...', '  "cast": {},   (a narrator only; another speaker is "<speaker id>": {"asset": "<asset id>"})\n  "journey": ["DISC", "SWITCH"],']] : []),
  ...(on.journey || on.view || on.charts ? [['"background": "<background name>",', `"background": "<background name>",${on.journey ? '\n      "stop": 1,' : ''}${on.view ? '\n      "view": "middle",' : ''}${on.charts ? `\n      "chart": null,   (in the one "picture" shot instead: ${CHART}; "at" says how much of the bottom axis is in that place, never the order of the visit: the first stop, DISC, has the most steam, so it stands on the RIGHT; "dot" is the subject itself)` : ''}`]] : []),
];
const SPINE = (on, n) => [
  ['"question": "the question the hook opens...', '  "question": "How does your kettle know when to stop?",   (the request\'s subject asked about the viewer\'s own life: "you" or "your", under 14 words, words a twelve-year-old uses; never the request\'s title)'],
  ['"answer": "the answer the payoff shot gives",', '"answer": "the answer the payoff shot gives",\n  "why": "Its own steam bends a metal disc that opens the switch.",   (the one reason that answers the question: one short sentence, no "and", no second reason)'],
  ['"beat": "the template beat this shot covers",', `"beat": "${n ? n.steps[0] : 'show'}",${on.journey ? `\n      "place": "HANDLE",   (where this shot happens, one or two plain words the viewer hears, at most 12 letters: the same words in every shot of one step; "" in the ${n ? `${list(n.beats.filter(b => !n.steps.includes(b) && !n.after.includes(b)))} shots` : 'question, puzzle, picture and answer shots'}, and everywhere when the steps have no real places)` : ''}`],
  ["'so: what that distance means in time'", "'so: the hot disc now bends'"], ["'but: the gap is not fixed'", "'but: nobody tells it'"],
];
const SCRIPT = [["- The hook opens the fact sheet's question (never another one)...", "- The hook opens the spine's question and holds the answer back. The payoff shot says the answer plainly, so it lands. The last line calls back to the hook."],
  ['- The script answers the request as asked...', "- The script answers the spine's question, with its cause. The request names the subject area: parts of it the spine leaves out stay out."]];
const FACTS = [['"missing": "empty, or what the request asks that no fact on the sheet can answer"', '"missing": "empty, or what your question needs that no fact on the sheet can answer"'],
  ['"question": "the one question this reel answers...', '  "question": "How does your kettle know when to stop?",   (one question about the viewer\'s own life, under 14 words, ends with ?)'],
  ["- When the request asks a question, that question is the reel's question...", "- The request names a subject area, often as a title with a line under it. It is no list to cover: choose the ONE question in it that touches the viewer's own life and has one clear reason, and leave the other parts out. The payoff fact answers it."],
  ["- The sheet answers the request's question as asked...", '- The sheet answers its own "question", with the cause. When the REFERENCE lacks what that needs: ask for it in "need"; when it is a well-known standard value, add it as "general" (neither of the two when the REFERENCE is the caller\'s own list of facts); when neither can give it, say what is still missing in "missing" and answer as much as the sheet can. A part of the request this one question leaves out is not missing.']];
const VIEWER = [['"answers_request": "yes, or no: what your request asked...', '  "answers_request": "yes, or no: the opening question is about something else than your request, or it never got its reason. One part of your request explained well is yes: parts the reel leaves out are no fault",'],
  ['"question": "the question the opening made you want answered (empty if it made you want nothing)",', '"question": "the question the opening made you want answered, in the reel\'s own words, never your request\'s (empty if it made you want nothing)",'],
  ['"want": "what you still want to know at the end",', '"want": "what about the opening question is still open at the end (empty when it is answered)",']];
// the quoting rule is in factcheck.txt for every template (run 20261213-183155: the checker judged its own paraphrase of the line)
const FACTCHECK = [['- Simplifying is fine (rounding, plain words); changing the meaning is not.', '- Simplifying is fine (rounding, plain words); changing the meaning is not. This script is in everyday pictures, and a picture is a claim: "takes its place", "pushes it out", "swaps", "grabs", "opens the door" each say what does what to what. Judge what a viewer would see happen. "Carbon dioxide takes its place" is wrong when the sheet only says that carbon dioxide binds too: the fix says what the sheet says.']];

const KIT = [['  // ...\n  return { palette, font, bg, panel, title, post };', `  const look = h.look({ hero: '#3f46c8', hero2: '#5b7cf0', follow: '#ffc61a', other: '#158a78', strong: '#c8321f', ink: '#1d1a4a', paper: '#fffaf0' });   // the style guide's own palette: font, panel, title and post are ready
  const bg = (ctx, lt, name) => {
    if (name === 'steam_channel') {                                 // inside a kettle's handle: a tube with a wall above and below
      h.tiles(0, 620, lt, { colours: ['#dfe6e4', '#cfd8d6'], w: 260, h: 190 });      // 1. the place above the stage, from y 0
      h.tiles(1440, 1920, lt, { colours: ['#dfe6e4', '#cfd8d6'], w: 260, h: 190 });  // 2. the place below the captions, to y 1920
      h.channel(620, 1440, lt, { fill: '#dfe6e4', wall: 'pipe', speed: 120,          // 3. the stage: pale, with real things going by
        crowd: { n: 5, alpha: 0.5, draw: i => h.bit(0, 0, 1.4, { kind: 'puff', colour: '#fffaf0' }) } });
    } else if (name === 'kitchen') h.indoors(lt, { y: 1300 });       // the viewer's world: things stand on y 1300
    else { h.fibres(0, 620, lt); h.channel(620, 1440, lt, { fill: '#d9b8d6' }); h.fibres(1440, 1920, lt); }
  };
  return { ...look, bg };`],
  ['- bg: function (ctx, lt, name) that paints...', '- bg: function (ctx, lt, name) that paints the WHOLE 1080x1920 frame for each background name in the style guide: a place a viewer would recognise, built as in the example from the place helpers below, in three bands: above the stage (y 0 to 620), the stage (620 to 1440, pale and calm: the hero stands here) and below the captions (1440 to 1920). Give every helper lt, so the place itself moves.'],
  ['- title: function (ctx, text, x, y...', '- title, font, panel, post: h.look gives them ready. Write none of your own.'], ['- post: function (ctx, lt) drawn over...', null], ['- panel: function...', null], ['- font: function (size, weight...', null],
  ["- palette: the style guide's palette object...", "- palette: the style guide's palette, given to h.look with the same names and values."]];
const PLACES = `READY PLACES (call them; write your own only for what they lack). y0, y1: the band's top and bottom; each fills the whole width and moves by itself with lt. Colours are palette names or hex.
- h.channel(y0, y1, lt, {fill, wall: 'cells' | 'pipe' | 'none', speed, colours: [two wall colours], crowd: {n, size, alpha, colour, draw: i => {}}}): a tube seen from the side with things carried along in it (left out: round cells). Vessel, pipe, duct, wire.
- h.rooms(y0, y1, lt, {fill, edge, size}): big round rooms side by side that breathe. Lungs, foam, dough.
- h.fibres(y0, y1, lt, {fill, lines, core: false, pull}): long bundles pulling past each other. Muscle, rope, cable, wood.
- h.tiles(y0, y1, lt, {colours: [two], w, h, core: true, speed}): rows of blocks. core: true is tissue; without it bricks, tiles, crates, panels.
- h.cells(y, 'floor' | 'roof', lt, {colours, core: false, fill}): a wall's edge: one row of flat cells at y, and the solid wall behind it out to the frame's edge (floor: open above y, wall down to y 1920; roof: open below y, wall up to y 0). For a whole band use h.channel, h.fibres, h.rooms or h.tiles.
- h.machine(lt, {fill, part, warm, speed}): inside a machine: plates, pipes above, gears below. Whole frame.
- h.outdoors(lt, {ground: 'track' | 'road' | 'grass', y: 1300, speed: 1, sky}): sky, sun, hills, ground. speed 0 stands still. Whole frame.
- h.indoors(lt, {y: 1300, wall, counter}): a room: window, lamp, shelf, counter at y. Whole frame.
- h.crowd(y0, y1, lt, {n, size, speed, alpha, draw: i => {}}): real things drifting by; draw draws one around (0, 0), about 300 px wide.
- h.pipe([[x, y], ...], lt, {r, fill, flow: a colour or false}), h.gear(x, y, r, angle, fill), h.slab(x, y, w, hgt, fill, {bolts: true}): single parts.
Keep from the example: the three bands, lt in every call, the pale stage. Change: which places, their colours, what drifts by. No glow, no vignette, no grain, no loose dots, nothing written.`;

const DRAW = [['  // draw the asset centred on (0, 0)...', `  // EXAMPLE: a mill wheel with three buckets that carry water. Your asset: its own shape, parts and params, built the same way
  const full = p.full ?? 2, open = h.clamp(p.open ?? 0), out = {};
  h.ball(0, 0, 250, 'hero2', { seams: 1 });                                      // 1. what holds the parts together, at the back
  for (let i = 0; i < 3; i++) {                                                  // 2. each part the viewer counts: whole, with its own outline
    const a = -Math.PI / 2 + i * Math.PI * 2 / 3, d = h.lerp(170, 205, open);    //    the state MOVES the parts, so the outline changes
    const x = Math.cos(a) * d, y = Math.sin(a) * d, sx = x + Math.cos(a) * 118, sy = y + Math.sin(a) * 118;
    h.ball(x, y, 148, i % 2 ? 'hero2' : 'hero', { seams: 2, seats: [[sx, sy, h.lerp(58, 76, open)]] });   // a seat: a round place cut out of the outer edge
    if (i < full) h.bit(sx, sy, 0.85, { kind: 'drop' });                         // 3. the traveller, drawn at the seat's own centre: IN it, not beside it
    out['seat' + (i + 1)] = [sx, sy];                                            // 4. where the seats are, for the shots
  }
  h.ball(0, 0, 64, 'hero');
  return out;`],
  ['- ctx is already translated and scaled...', "- ctx is already translated and scaled by the caller: (0, 0) is the middle of the box, x from -w/2 to w/2, y from -h/2 to h/2. A person stands on the bottom edge (y = h/2). No shadow on the ground."],
  ['- Characters: return where...', '- Return the points the shots need, each as name: [x, y] in the box\'s coordinates (seat1, seat2, tip, hand): h.asset gives them back in the shot\'s own coordinates, and the traveller is sent exactly there.'],
  ['Stick people (only when...', null]];
const BODIES = `READY DRAWING (it fills, outlines in ink and adds the highlight: never outline again). Colours are palette names or hex.
- h.body([[x, y], ...], colour, {seats: [[x, y, r]], seams: 2, sharp: true}): any solid from 4 to 10 points around its outline, smooth, or with corners (sharp). h.ball(x, y, r, colour, {ry, turn, seats, seams}): a round or oval one. h.slab(x, y, w, hgt, colour, {r, seats, seams, bolts: true}): a box, x, y its top left.
  seats: round places cut out of the edge, r 50 to 80; put the centre ON the outline. All three return {x, y, x0, y0, x1, y1, seats: [[x, y], ...]}.
- h.bit(x, y, size, {kind: 'pair' | 'triple' | 'drop' | 'puff' | 'spark' | 'ball', colour, turn, alpha}): the traveller, about 120 px at size 1: 'pair' two touching balls (a gas, oxygen), 'triple' three in a row (carbon dioxide), 'drop' water, 'puff' steam or air, 'spark' electricity, 'ball' anything else. Same kind and colour in the whole Reel.
- h.person(x, y, hgt, {pose: 'run' | 'walk' | 'stand' | 'reach' | 'hold' | 'sit', t: p.t, hot: 'thigh' | 'calf' | 'arm' | 'chest' | 'belly' | 'head', heat: 0 to 1, top, bottom, skin, hair, long: true, tail: false}): a person from the side, facing right, feet at x, y; hot lights one part up. Returns {head, hand, chest, belly, thigh, calf, foot}: [x, y] each. A person asset is this one call, returned: const q = h.person(0, hgt / 2, hgt * 0.95, {...}); return q;
- h.gear(x, y, r, angle, colour), h.pipe([[x, y], ...], p.t, {r, fill, flow}), h.arrow([x1, y1], [x2, y2], {bow, w}).
Keep from the example: back to front, one outline per countable part, seats on the outer edge, the traveller at the seat's centre, the points returned. Change: the shapes, how many, what the state does. Never parts on a wire frame: they touch or overlap.`;
const SHOT = [['Stick people (only when...', null], ['h.speedlines(cx, cy, lt, colour), h.burst(x, y, k, colour) radial burst k seconds after an impact.', "\nh.bit(x, y, size, {kind: 'pair' | 'triple' | 'drop' | 'puff' | 'spark' | 'ball', colour, turn, alpha}): the traveller, outlined, about 120 px at size 1; the same kind and colour in every shot.\nh.bow([x1, y1], [x2, y2], u, bow): the point at u (0 to 1) on a bowed, eased way. A traveller arriving IN the hero's seat: const hb = h.asset('<hero>', 540, 980, 1, {...}), k = h.clamp((lt - h.cue('lands') + 0.7) / 0.7), q = h.bow([60, 700], hb.seat1, k, 90); if (k < 1) h.bit(q[0], q[1], 0.9, {kind: 'pair'}); and the hero's own state shows it from k = 1 on.\nh.inset(x, y, r, [px, py], k, R => {...}): a round window that opens k seconds after its start beside the part at px, py and shows its inside, drawn around (0, 0).\nh.arrow([x1, y1], [x2, y2], {bow, w, colour}); small props: h.ball(x, y, r, colour), h.slab(x, y, w, hgt, colour), h.body([[x, y], ...], colour), h.gear(x, y, r, angle, colour). These fill and outline by themselves."],
  [", base, shadow and highlight values, a contact shadow when something sits on a surface. A thing", ', flat colour, one ink outline, no shadows. A thing'], ['(tools, icons, small props, particles, arrows, lines, badges)', '(the traveller, small props, arrows)']];
const SHEET = [['You are the lead character designer...', 'You are the lead designer of a short animated reel drawn as a flat cutaway in ink. Before any shot is animated, you check the sprite sheet: every asset in each of its states, drawn on grey. Fixing a drawing now is cheap; after the shots use it, every shot shows the mistake.'],
  ['1. Face: every character...', '1. The thing itself: would a viewer recognise it without its name? One solid body whose parts touch or overlap, never loose blobs on a wire frame.'],
  ["2. On model: each character is...", '2. States: the same thing in every state, and the outline or a filled place changes from one state to the next, as its params say.'],
  ['3. Sizes and proportions between...', '3. Seats and openings sit on the outer edge, and what fills them sits inside them, not beside them.'],
  ['4. Each pose does what...', '4. Parts the viewer counts are separate, each with its own full outline, neighbours in two colours. People are seen from the side with a plain head: no face is right.'],
  ['5. Craft, by the directions...', '5. Craft: flat colours, one even ink outline, one pale highlight, no ground shadow, no glow.']];


// "## example" in a template (cutroom-v2 #172): the plan's example JSON in the template's own words, {style, asset, shot}. The model copies
// the example and skips the prose, so a template that has one shows its own palette, font, backgrounds, asset and shot idea instead of the
// generic lines of plan.txt. The section is read here only: it is in no guide, so no step gets it as prose.
// the fonts the stage has (the one list: its @font-face lines)
const FONTS = [...fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'stage_asset.html'), 'utf8').matchAll(/@font-face\{font-family:"([^"]+)"/g)].map(m => m[1]);
export function templateExample(name, text) {
  if (!String(text || '').trim()) return null;
  const bad = why => { throw new Error(`template "${name}": ## example ${why}`); };
  let o; try { o = JSON.parse(text); } catch (e) { bad(`is not valid JSON (${e.message})`); }
  const obj = v => v && typeof v === 'object' && !Array.isArray(v);
  if (!obj(o)) bad('must be one JSON object {"style", "asset", "shot"}');
  const need = (part, keys) => { if (!obj(o[part])) bad(`has no "${part}" object`); for (const k of keys) if (o[part][k] == null) bad(`has no "${part}.${k}"`); };
  // "asset" is one object, or a list of two (a 3D template: the host, then the subject); a 3D example has no "carry" and its assets "look3d", "size", "parts"
  const list = [].concat(o.asset ?? []); if (!list.length || list.length > 2 || !list.every(obj)) bad('has no "asset" object (or a list of two)');
  need('style', ['name', 'description', 'palette', 'font', 'backgrounds']); need('shot', ['idea', 'background', 'uses', 'demo', 'sfx']);
  list.forEach((a, i) => { const at = Array.isArray(o.asset) ? `asset[${i}]` : 'asset'; for (const k of ['id', 'kind', 'description', 'animated', 'params', 'states']) if (a[k] == null) bad(`has no "${at}.${k}"`); if (!(a.size || (a.w != null && a.h != null))) bad(`has no "${at}.w" and "${at}.h" (or "${at}.size")`); for (const k of ['params', 'states']) if (!Array.isArray(a[k])) bad(`"${at}.${k}" must be a list`); });
  if (!obj(o.style.palette)) bad('"style.palette" must be an object of named colours');
  if (!Array.isArray(o.style.backgrounds)) bad('"style.backgrounds" must be a list');
  for (const k of ['uses', 'carry', 'sfx']) if (o.shot[k] != null && !Array.isArray(o.shot[k])) bad(`"shot.${k}" must be a list`);
  if (o.shot.carry == null) delete o.shot.carry;
  if (!obj(o.shot.demo)) bad('"shot.demo" must be {"how", "start", "end"}');
  return o;
}
// what the template's own plan checks (asset_reel.mjs checkProduction) say about a plan made of its example alone
export function exampleErrors(ex, ck = {}) {
  const E = [], { style, shot } = ex, assets = [].concat(ex.asset), ids = assets.map(a => a.id), num = v => typeof v === 'number' && Number.isFinite(v), words = t => String(t).trim().split(/\s+/).length, within = (t, lo, hi) => words(t) >= lo && words(t) <= hi;
  const names = (style.backgrounds || []).map(b => b?.name);
  if (!FONTS.includes(style.font)) E.push(`font "${style.font}" is none of ${FONTS.join(', ')}`);
  if (Object.keys(style.palette).length > 16 || !Object.values(style.palette).every(c => /^#[0-9a-f]{6}$/i.test(c))) E.push('palette: at most 16 colours, each #rrggbb');
  if (names.length < 2 || names.length > 5 || names.some(n => !n)) E.push('style needs 2 to 5 backgrounds, each with a name');
  for (const asset of assets) {
  if (!/^[a-z][a-z0-9_]*$/.test(asset.id)) E.push(`asset id "${asset.id}" is not snake_case`);
  if (!['character', 'vehicle', 'prop', 'object', 'icon', 'ui', 'scenery'].includes(asset.kind)) E.push(`asset kind "${asset.kind}" is not one of the plan's kinds`);
  if (!asset.size && !(asset.w > 0 && asset.h > 0)) E.push(`asset ${asset.id} needs w and h`);
  if (!within(asset.description, 40, asset.size ? 110 : 90)) E.push(`asset description is ${words(asset.description)} words, 40 to ${asset.size ? 110 : 90} asked`);
  if (typeof asset.animated !== 'boolean') E.push('asset "animated" is true or false');
  if (!asset.states.length || asset.states.length > 3) E.push('asset has 1 to 3 states');
  const pn = new Set(asset.params.map(p => p?.name)); if (asset.params.some(p => !p?.name || !p.type || !p.description)) E.push('each param has name, type and description');
  for (const st of asset.states) for (const k of Object.keys(st)) if (!pn.has(k)) E.push(`a state sets "${k}", which is no param of the asset`);
  }
  if (!within(shot.idea, 60, 110)) E.push(`shot idea is ${words(shot.idea)} words, 60 to 110 asked`);
  if (!names.includes(shot.background)) E.push(`shot background "${shot.background}" is none of ${names.join(', ')}`);
  if (!shot.uses.length || shot.uses.some(u => !ids.includes(u))) E.push(`shot uses must be the example's assets (${ids.join(', ')})`);
  if (!['how', 'start', 'end'].every(k => typeof shot.demo[k] === 'string' && shot.demo[k].trim())) E.push('shot demo needs how, start and end');
  for (const c of shot.carry || []) { if (c?.label != null) { if (!num(c.x) || !num(c.y)) E.push('a carried label needs x and y'); } else if (!ids.includes(c?.thing) || !num(c.x) || !num(c.y) || !(c.scale > 0)) E.push(`carry needs thing (${ids.join(', ')}), x, y and scale`); }
  for (const f of shot.sfx) if (!SFX.includes(f?.kind) || !['start', 'end'].includes(f.at) || !num(f.line) || !num(f.offset)) E.push('each sfx has line, at, offset and a kind of the plan');
  const rolesNeeded = ck.journey === 'strip' || ck.charts === 'explained'; if (rolesNeeded) E.push(...roleErrors(style.palette));
  return E;
}
const SFX = ['pop', 'whoosh', 'boom', 'knock', 'splash', 'thunder', 'zap'];

// plan.txt's example lines, filled with the template's: each line is found by its indent and key (once), and a short note in brackets after it,
// such as "(2 to 5)", stays. A line already changed by PLAN(on) is found the same way and keeps its extra lines
// JSON on one line, spaced like the rest of plan.txt
const show = v => (Array.isArray(v) ? `[${v.map(show).join(', ')}]` : v && typeof v === 'object' ? `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${show(x)}`).join(', ')}}` : JSON.stringify(v));
function fillLines(text, rows) {
  const lines = text.split('\n');
  for (const [indent, key, value, text] of rows) {
    const head = `${' '.repeat(indent)}"${key}":`, at = lines.map((l, i) => (l.startsWith(head) ? i : -1)).filter(i => i >= 0);
    if (at.length !== 1) throw new Error(`prompt_example: the example line ${head.trim()} is ${at.length ? `on ${at.length} lines` : 'no longer a line'} of plan.txt`);
    if (value === undefined) { lines.splice(at[0], 1); continue; }
    const old = lines[at[0]], note = / {3}\(.*\)\s*$/.exec(old)?.[0] ?? '', body = note ? old.slice(0, -note.length) : old;
    lines[at[0]] = `${head} ${value?.raw ?? show(value)}${body.trimEnd().endsWith(',') ? ',' : ''}${text ?? note}`;
  }
  return lines.join('\n');
}
// the keys of an example part that plan.txt has no line for (look3d, size, parts, flags, ...) follow its last line, as lines of their own
function addAfter(text, indent, key, part, known) {
  const more = Object.keys(part).filter(k => !known.includes(k)); if (!more.length) return text;
  const lines = text.split('\n'), head = `${' '.repeat(indent)}"${key}":`, at = lines.findIndex(l => l.startsWith(head));
  const note = / {3}\(.*\)\s*$/.exec(lines[at])?.[0] ?? '', body = note ? lines[at].slice(0, -note.length) : lines[at];
  lines[at] = `${body.trimEnd().endsWith(',') ? body : `${body},`}${note}`;
  lines.splice(at + 1, 0, ...more.map((k, i) => `${' '.repeat(indent)}${JSON.stringify(k)}: ${show(part[k])}${i < more.length - 1 ? ',' : ''}`));
  return lines.join('\n');
}
const STYLE = ['name', 'description', 'palette', 'font', 'backgrounds'], ASSET = ['id', 'kind', 'description', 'w', 'h', 'animated', 'params', 'states'], SHOTKEYS = ['idea', 'background', 'uses', 'demo', 'carry', 'sfx'];
// what the generic carry and sfx lines say about their format: the example's own values show one case, never the whole format
const CARRY_NOTE = '   (a tag that stays is {"label": "its exact words", "x": centre x, "y": centre y, "alpha": only when under 1})';
const SFX_NOTE = '   (one entry is {"line": 0, "at": "start", "offset": 0.2, "kind": "pop"}; "at": "start" | "end"; kinds: pop, whoosh, boom, knock, splash, thunder, zap; [] when the shot has none)';
const styleRows = ({ style }) => [[4, 'name', style.name], [4, 'description', style.description], [4, 'palette', style.palette], [4, 'font', style.font], [4, 'backgrounds', style.backgrounds]];
const shotRows = ({ shot }) => [[6, 'idea', shot.idea], [6, 'background', shot.background], [6, 'uses', shot.uses], [6, 'demo', shot.demo], [6, 'carry', shot.carry, CARRY_NOTE], [6, 'sfx', shot.sfx, SFX_NOTE]];
// an asset's lines in the block of plan.txt
const assetBlock = (block, a) => addAfter(fillLines(block, [[6, 'id', a.id], [6, 'kind', a.kind], [6, 'description', a.description], [6, 'w', a.w == null ? undefined : { raw: `${show(a.w)}, "h": ${show(a.h)}` }], [6, 'animated', a.animated], [6, 'params', a.params], [6, 'states', a.states]]), 6, 'states', a, ASSET);
// the plan.txt text with the template's example in place of the generic lines
function fillExample(text, ex) {
  const found = /\n {4}\{\n {6}"id":[\s\S]*?\n {4}\}/.exec(text); if (!found) throw new Error('prompt_example: the asset of the example is no longer in plan.txt');
  const block = found[0].slice(1), filled = [].concat(ex.asset).map(a => assetBlock(block, a)).join(',\n');
  const t = fillLines(fillLines(text.slice(0, found.index + 1) + filled + text.slice(found.index + found[0].length), styleRows(ex)), shotRows(ex));
  return addAfter(addAfter(t, 4, 'backgrounds', ex.style, STYLE), 6, 'sfx', ex.shot, SHOTKEYS);
}

// the beats a "story: one why" template names: the question and the answer are its first and last required beats, its steps the beats of
// "steps: ..." (show when it says none), and "why" and "so" after a step only exist where the template has those beats. breakdown-explainer
// is the default: null here means its text stays as it is, byte for byte
export function beatNames({ beats = [], required = [], steps = [] } = {}) {
  const first = required[0] || 'question', last = required.at(-1) || 'answer', own = steps.length ? steps : ['show'], after = ['why', 'so'].filter(b => !beats.length || beats.includes(b));
  const plain = own.join() === 'show' && after.length === 2 && first === 'question' && last === 'answer';
  return plain ? null : { first, last, steps: own, after, beats };
}
const list = l => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l.join());
const quoted = l => l.map(b => `"${b}"`).join(' or ');
const WHYSTEPS = (n, on) => [['- The middle is made of steps. A step is a "show" shot...', n.after.length === 2
  ? `- The middle is made of steps. A step is a ${quoted(n.steps)} shot (what happens), then a "why" shot (why it happens), then a "so" shot (what that means for the question). A step may skip "why" or "so", never both. These shots stay in one place with one subject: go closer, or watch the same moment again slower. That is wanted here: a shot that goes deeper into the last one is not a repetition. A new topic per shot is the mistake to avoid.`
  : `- The middle is made of steps: the ${quoted(n.steps)} shots. Each one follows from the one before and serves the one question. A new topic per shot is the mistake to avoid.`],
  ['- Keep the question open: after it...', '- Keep the question open: after it, show why it is a puzzle, or the guess a viewer would make and where it fails. The answer comes after the steps, in the beat where the template puts it; the last shot says it once more in the question\'s own words.'],
  ['- The first and the last shot are in the viewer\'s world...', '- The first and the last shot show the same thing in the same place. Their "point" says who or what we see there.'],
  ...(n.beats.length && !(n.beats.includes('picture') && on.charts) ? [['- "picture" is an optional beat...', null]] : [])];

// the prompt of a step as the template's checks want it; on: {onewhy, journey, charts, view, ink}
export function promptFor(step, text, on) {
  const any = on && (on.onewhy || on.journey || on.charts || on.view || on.ink || on.example); if (!any) return text;
  const swap = (pairs, more = '') => swapText(`${step}.txt`, text, pairs) + (more ? `\n\n${more}` : '');
  if (step === 'plan') { const t = swap(PLAN(on)); return on.example ? fillExample(t, on.example) : t; }
  if (on.onewhy) {
    const n = beatNames(on.names), P = { spine: SPINE(on, n), script: SCRIPT, facts: FACTS, viewer: VIEWER, factcheck: FACTCHECK, ...(n ? { spinewhy: WHYSTEPS(n, on), scriptwhy: [...(n.beats.length && !(n.beats.includes('picture') && on.charts) ? [['- A chart shot (beat "picture")...', null]] : []), ...(on.journey ? [] : [["- When a step begins in a new place...", '- When a step begins in a new place, its first line says that place\'s name in one or two plain words ("inside the fridge", "under your skin").']])] } : {}) }[step];
    if (P?.length) return swap(P);
  }
  if (on.ink) { const P = { kit: [KIT, PLACES], draw: [DRAW, BODIES], shot: [[...SHOT, ...(on.journey ? [['- h.route(pts, k, o)...', null]] : [])]], sheet: [SHEET] }[step]; if (P) return swap(...P); }
  return text;
}

// the lines of templates/_base.md that "drawing: ink" forbids: glow, vignette, particles, three-tone shading, ground shadows
const BASE = {
  look: [['- Backgrounds are calm but never flat...', '- Backgrounds are real places that fill the frame from top to bottom and keep moving by themselves.']],
  motion: [['- Speed reads through motion lines...', null]],
  assets: [['- Every surface gets 3 values...', null], ['- Use gradients sparingly...', null], ['- Add small "read" details...', null], ['- Ground every object that sits...', null], ['- Example of the rendering level...', null],
    ["ctx.fillStyle = 'rgba(0,0,0,0.3)'...", null], ['const g = ctx.createLinearGradient...', null], ['ctx.fillStyle = g; h.rr(-140...', null], ["ctx.fillStyle = h.rgba('#ffffff'...", null], ['ctx.strokeStyle = kit.palette.ink...', null]],
  shots: [['- Glows and highlights hug...', null], ['- Everything you draw yourself...', '- Everything you draw yourself follows the same craft as the assets: palette colours, flat fills, the 7 px ink outline.'], ['- Every label: set the font...', null]],
};
// "journey: strip": the way from place to place is the strip the engine draws, so no shot draws a route of its own
const WAY = [['- A number that changes over time is a line graph drawn with h.graph...', '- A number that changes over time is a line graph drawn with h.graph, its count following the tip; a journey from one place to another is the strip along the top, which the engine draws. Never draw a graph, a route or a map by hand.']];
export const baseFor = (key, text, on) => { const P = [...(on?.ink ? BASE[key] || [] : []), ...(on?.journey && key === 'shots' ? WAY : [])]; return text && P.length ? swapText(`_base.md ${key}`, text, P) : text; };
