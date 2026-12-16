// cutroom-v2 #191 (D31): the simple version of a scene, a drawing or a kit, made by code with no model call. The engine uses one when the model's try and its
// one retry were both refused, or when the review asked twice for the same fix: the shot's own place, its main subject large and centred, one
// short label in the narration's words when they are said, one calm movement. Nothing here guesses: what the subject does comes from the line itself
// (a ready drawing's level, engine/ready.js) or from the plan's own states; with neither it is simply shown. Each builder returns a few layouts in
// order of preference; the caller (asset_reel.mjs) takes the first that passes the same checks a drawn one must pass.
import { library } from './ready.mjs';
import { simpleChart } from './chart_facts.mjs';

const J = v => JSON.stringify(v), low = t => String(t || '').toLowerCase(), bare = w => low(w).replace(/[’]/g, "'").replace(/'s$/, '').replace(/[^\p{L}\p{N}%]/gu, '');
const near = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b.slice(0, -1)) || b.startsWith(a.slice(0, -1))));
const spoken = text => String(text || '').split(/\s+/).filter(Boolean), nameWords = id => low(id).split(/[^a-z0-9]+/).filter(w => w.length > 2);
const STOP = new Set('the a an of to in on at by for from with without into onto over under above below beneath between through toward towards that this these those is are was were be been being it its they them their you your we our he she his her as than then there here what which who whom how why when where do does did can will would could should just very too also has have had again now'.split(' '));
const OPEN_END = new Set('makes make made keeps keep kept gives give gave gets get got takes take took becomes become became lets let turns turn turned more most enough such each every other about almost still'.split(' '));
const NUMBER = /^(?:[\d.,%]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty(?:-\w+)?|hundred|thousand|[mb]illion|trillion|point|half)$/;
const JOIN = new Set(['and', 'or', 'but', 'so', 'because', 'while', 'if', 'before', 'after', 'where', 'until', 'than', 'which']), NOT = /^(?:not|never|no|nothing|cannot|without|\w+n't)$/;

// ---------- the label: the words around the cue word, cut from the line as it is said ----------
// {text, l, k}: the words, and where they start (line l, word k), so that the label lands with them. A "not" before the words stays with them
// moves: what the line does to the subject (actionOf): each change gets its own words (turns), shown one after the other as they are said
export function labelOf(shot, moves = []) {
  const lines = shot.lines || [], cue = spoken(shot.cue?.word).map(bare).filter(Boolean), toks = lines.map(ln => spoken(ln.text).map(w => ({ w, b: bare(w), n: low(w).replace(/[^a-z']/g, '') })));
  // whole: the rest of the clause is taken when it is short, so the words make sense on their own
  const phrase = (l, a, b, whole = false) => {
    const T = toks[l], ends = k => /[.,;:!?…—–]["')”’]?$/.test(T[k].w), words = (i, j) => T.slice(i, j + 1).map(t => t.w), size = (i, j) => words(i, j).join(' ').length, free = t => t.b && !STOP.has(t.b) && !JOIN.has(t.b);
    let i = a, j = b, e = b; while (e + 1 < T.length && !ends(e) && !JOIN.has(T[e + 1].b)) e++;
    if (whole && e > b && e - i < 6 && size(i, e) <= 28) j = e;
    else while (j + 1 < T.length && !ends(j) && free(T[j + 1]) && j - i < 4 && size(i, j + 1) <= 32) j++;
    if (j === b) for (let q = a - 1; q >= 0 && !ends(q) && !JOIN.has(T[q].b) && b - q < 5 && size(q, j) <= 28; q--) if (free(T[q]) || NOT.test(T[q].n)) i = q;
    while (j < e && j > i && OPEN_END.has(T[j].b)) j--; // "its shape makes": a verb with nothing after it
    if (j < e && OPEN_END.has(T[j].b)) return null;
    while (i > 0 && !ends(i - 1) && NUMBER.test(T[i].n || T[i].b) && NUMBER.test(T[i - 1].n || T[i - 1].b)) i--; // a number is shown whole ("ten thousand", never "thousand")
    while (j + 1 < T.length && !ends(j) && NUMBER.test(T[j].n || T[j].b)) j++;
    for (let q = i - 1; q >= 0 && q >= i - 3 && !ends(q); q--) if (NOT.test(T[q].n)) { i = q; break; }
    const text = words(i, j).map(w => w.replace(/^[^\p{L}\p{N}$£€]+|[^\p{L}\p{N}%]+$/gu, '')).filter(Boolean).map(w => (/\p{Ll}\p{Lu}/u.test(w) ? w : w.toUpperCase())).join(' ');
    return text && text.length <= 34 ? { text, l, k: i } : null;
  };
  const turns = moves.map(m => phrase(m.l, m.k, Math.min(toks[m.l].length, m.k + (m.n || 1)) - 1));
  if (turns.length && turns.every(Boolean)) return [turns];
  const out = [], add = p => { if (p && !out.some(q => q.text === p.text)) out.push(p); };
  if (cue.length) for (const [l, T] of toks.entries()) for (let k = 0; k + cue.length <= T.length; k++) if (cue.every((c, q) => near(T[k + q].b, c)) && cue.some(c => !STOP.has(c))) add(phrase(l, k, k + cue.length - 1, true));
  // no cue, or the cue is a small word: the longest word the lines say, later ones first (a line ends on what matters)
  const all = toks.flatMap((T, l) => T.map((t, k) => ({ ...t, l, k }))).filter(t => t.b.length >= 4 && !STOP.has(t.b) && !NOT.test(t.n));
  for (const t of all.sort((p, q) => q.b.length - p.b.length || q.l - p.l || q.k - p.k).slice(0, 3)) add(phrase(t.l, t.k, t.k, true));
  return out.map(p => [p]);
}

// ---------- the main subject and what it does ----------
const says = (a, text) => nameWords(a.id).some(w => spoken(text).some(t => near(bare(t), w)));
export function mainSubject(plan, shot) {
  const text = (shot.lines || []).map(l => l.text).join(' '), uses = (shot.uses || []).map(id => plan.assets.find(a => a.id === id)).filter(Boolean), things = uses.filter(a => a.kind !== 'scenery' || a === plan.assets[0]), hero = plan.assets[0];
  const named = things.filter(a => says(a, text));
  return (named.includes(hero) && hero) || named[0] || (things.includes(hero) && hero) || things[0] || uses[0] || hero;
}
// the moments a line sends a level up or down: [{l, k, n, up, one, no}] in the order they are said ("grab oxygen in your lungs and let it go": up, then down)
// no: the line says it does not happen. A word both ways ("the muscle takes the oxygen") is the down one
function levelMoves(level, lines) {
  const out = [], uncount = t => t.replace(/\b(?:one|first) (?=(?:place|side|end|spot)\b)/gi, 'a '); // "fill in one place" counts no oxygen
  for (const [l, ln] of lines.entries()) { const hits = [];
    for (const [re, up] of [[level.down, false], [level.up, true]]) for (const m of ln.text.matchAll(re)) {
      const at = m.index, end = at + m[0].length; if (hits.some(h => at < h.end && h.at < end)) continue;
      const before = spoken(ln.text.slice(0, at).split(/[.,;:!?]/).pop()).slice(-3).map(w => low(w).replace(/[^a-z']/g, '')), after = spoken(ln.text.slice(end).split(/[.,;:!?]/)[0]).slice(0, 2).join(' ');
      if (level.other && ((up && level.other.test(before.join(' '))) || level.other.test(after.split(/\boxygen\b/i)[0]))) continue; // carbon dioxide binds, or is released: no oxygen moves
      const said = `${ln.text.slice(0, at).split(/[.!?]/).pop()}${m[0]}`, one = level.hi > 1 && (/\b(?:first|one)\b[^,]*$/i.test(uncount(said)) || /\b(?:the first|one)\b/i.test(spoken(uncount(ln.text.slice(end)).split(/[.,;:!?]/)[0]).slice(0, 2).join(' ')));
      hits.push({ at, end }); out.push({ l, k: spoken(ln.text.slice(0, at)).length, n: spoken(m[0]).length, up, one, no: before.some(w => NOT.test(w)) });
    } }
  return out.sort((a, b) => a.l - b.l || a.k - b.k);
}
const changes = moves => moves.filter(m => !m.no).filter((m, i, all) => !i || m.up !== all[i - 1].up || (all[i - 1].one && !m.one)).slice(-3); // a long line keeps its last changes: it ends as the line does
// how a ready thing's level stands before and after a shot's lines: {from, moves: [{l, k, n, v}]}, or null when they say nothing about it
function levelIn(L, lines) {
  const text = lines.map(l => l.text).join(' '), all = levelMoves(L, lines), moves = changes(all), three = /\bother three\b/i.test(text);
  if (!moves.length) { const no = all.find(m => m.no); return no ? { from: no.up ? L.lo : L.hi, moves } : L.none?.test(text) ? { from: L.lo, moves } : L.full?.test(text) ? { from: L.hi, moves } : L.bare?.test(text) ? { from: L.lo, moves } : null; }
  const from = moves[0].up ? (L.hi > 1 && three && !moves[0].one ? L.lo + 1 : L.lo) : L.hi; let v = from;
  return { from, moves: moves.map(m => { v = m.one ? Math.max(L.lo, Math.min(L.hi, v + (m.up ? 1 : -1))) : m.up ? L.hi : L.hi > 1 ? L.lo + 1 : L.lo; return { ...m, v }; }) };
}
// two opposite states a param is named after: the line must say the same word as the param, so which end is which is never a guess; a param named after the second one runs the other way (closed: 0 open, 1 closed)
const PAIRS = [['open', 'clos|shut'], ['fill', 'empt'], ['grow', 'shrink'], ['ris', 'fall'], ['heat', 'cool'], ['warm', 'cool'], ['bend', 'straighten'], ['spread', 'fold'], ['melt', 'freez'], ['expand', 'shrink'], ['stretch', 'shrink'], ['swell', 'shrink']];
const WHOLE = /^(?:grow|progress|reveal|build|built|drawn?|appear|shown?|parts|complete|assembled)$/i; // a param that draws the thing bit by bit: the whole thing is shown
const statesOf = a => (a.states || []).filter(s => s && typeof s === 'object').map(s => Object.fromEntries(Object.entries(s).filter(([k]) => k !== 't')));
// the planned state whose words a text says most: {state, n}
const bestState = (states, text) => states.map(state => ({ state, n: Object.values(state).filter(v => typeof v === 'string').flatMap(nameWords).filter(w => spoken(text).some(t => near(bare(t), w))).length })).reduce((a, b) => (b.n > a.n ? b : a), { state: states[0] || {}, n: 0 });
// {from: params, moves: [{l, k, to: params}]}: what the subject looks like, and how the line changes it
export function actionOf(a, shot, i, plan, who = null) {
  const lines = shot.lines || [], text = lines.map(l => l.text).join(' '), t = a.ready && library().THINGS[a.ready];
  if (t?.level) {
    const L = t.level, look = v => ({ ...(L.with || {}), [L.param]: v }); let st = levelIn(L, lines);
    // the line says nothing about it: it stands as the story left it (full after the lungs)
    for (let j = i - 1; !st && L.full && j >= 0; j--) { const was = levelIn(L, plan.shots[j].lines || []); if (was) st = { from: was.moves.at(-1)?.v ?? was.from, moves: [] }; }
    // gives: the line ends with the oxygen leaving: the first of its last moves down, and how much was held then (#193: it goes into a cell, engine/ready.js)
    const vs = st ? [st.from, ...st.moves.map(m => m.v)] : []; let g = vs.length - 1; while (L.gives && g > 0 && vs[g] < vs[g - 1]) g--;
    const go = st?.moves[g], cell = L.gives && go && !L.gives.not.test(text) && !L.gives.elsewhere.test([spoken(lines[go.l].text).slice(go.k).join(' '), ...lines.slice(go.l + 1).map(l => l.text)].join(' '));
    return { from: look(st ? st.from : L.lo), moves: (st?.moves || []).map(m => ({ l: m.l, k: m.k, n: m.n, to: look(m.v) })), ...(cell ? { gives: { move: g, had: vs[g] } } : {}) };
  }
  if (a.ready) return { from: { ...(statesOf(a)[0] || {}) }, moves: [] };
  if (a.poses?.length) { // a figure with a pose list: who it is from the plan's own looks (a ball's flag), the pose planned for this shot
    const looks = (a.looks || a.states || []).map(({ t: _t, mouth: _m, ...s }) => s), own = who ? looks.filter(s => s.who === who) : looks, look = bestState(own.length ? own : looks, text).state, names = a.poses.map(p => p.name), here = a.poses.find(p => (p.shots || []).map(Number).includes(i + 1));
    return { from: { ...look, ...(who ? { who } : {}), pose: here?.name || (names.includes(look.pose) ? look.pose : names[0]) }, moves: [] };
  }
  let states = statesOf(a); if (!states.length) return { from: {}, moves: [] };
  if (who) { const own = states.filter(s => s.who === who); states = own.length ? own : states.map(s => ({ ...s, who })); }
  const atCue = labelOf(shot)[0]?.[0] || { l: 0, k: 0 }, nums = Object.keys(states[0]).filter(k => states.every(s => typeof s[k] === 'number') && new Set(states.map(s => s[k])).size > 1);
  for (const k of nums) { const name = k.replace(/_/g, ' '), vals = states.map(s => s[k]), lo = Math.min(...vals), hi = Math.max(...vals), named = u => new RegExp(`\\b(?:${u})`, 'i').test(name);
    const p = PAIRS.find(q => q.some(named)); if (!p) continue;
    const word = u => new RegExp(`\\b(?:${u})\\w*`, 'gi'), up = named(p[0]), moves = changes(levelMoves({ lo, hi: 1, up: word(p[0]), down: word(p[1]) }, lines)), end = m => (m.up === up ? hi : lo);
    if (moves.length) return { from: { ...states[0], [k]: end(moves[0]) === hi ? lo : hi }, moves: moves.map(m => ({ l: m.l, k: m.k, n: m.n, to: { ...states[0], [k]: end(m) } })) }; }
  const before = bestState(states, shot.demo?.start), after = bestState(states, shot.demo?.end);
  if (before.n && after.n && J(before.state) !== J(after.state)) return { from: before.state, moves: [{ l: atCue.l, k: atCue.k, to: after.state }] };
  const line = bestState(states, text), from = line.n ? line.state : bestState(states, `${shot.cue?.show || ''} ${shot.idea || ''}`).state, whole = nums.filter(k => WHOLE.test(k));
  return { from: { ...from, ...Object.fromEntries(whole.map(k => [k, Math.max(...states.map(s => s[k]))])) }, moves: [] };
}

// ---------- the plan of a simple shot ----------
export const SIMPLE_IDEA = 'A simple scene made by code', CELL_IDEA = ', beside one body cell: each oxygen that leaves travels into the cell and stays there';
const speakersOf = s => [...new Set((s.lines || []).map(l => l.who).filter(w => w !== 'narrator'))];
// changes the shot in the plan (its storyboard, what it uses, its chart) and drops what was carried over its two cuts: the review then judges what is meant
// pinned: a real photo or quote the plan shows in this shot, which is then its subject
export function simplifyPlan(plan, i, why, pinned = false) {
  const s = plan.shots[i], speakers = speakersOf(s), main = mainSubject(plan, s), chart = s.chart ? (s.chart.simple ? s.chart : simpleChart(s.chart)) : null;
  const own = speakers.map(w => plan.cast?.[w]?.asset).filter(Boolean);
  s.simple = { why: String(why).replace(/\s+/g, ' ').slice(0, 300) };
  s.uses = pinned ? [] : [...new Set(own.length ? own : [main.id])];
  if (chart) s.chart = chart; else delete s.chart;
  const action = own.length ? null : actionOf(main, s, i, plan), shows = (labelOf(s, action?.moves)[0] || []).map(p => `"${p.text}"`).join(', then ');
  s.idea = `${SIMPLE_IDEA}: ${s.chart ? 'a still chart, and below it ' : ''}${pinned ? 'the real photo or quote planned here, large' : own.length ? `${own.join(' and ')} large, side by side, speaking` : `"${main.id}" large in the middle${action.moves.length ? ', changing as the line says it' : ''}${action.gives ? CELL_IDEA : ''}`}${s.chart || !shows ? '' : `, and one label (${shows})`}. Nothing else is meant to be in it.`;
  if (s.cue) s.cue = { word: s.cue.word }; delete s.see; delete s.demo; delete s.view; delete s.carry; if (plan.shots[i - 1]) delete plan.shots[i - 1].carry;
  return s;
}

// ---------- the code of a simple 2D shot ----------
const CAPTION_TOP = { words: 1440, plain: 1480, line: 1380, phrases: 1400, select: 1400 };
const HEAD = `function draw(ctx, lt, sh, h, kit) {
  // a simple scene made by code (engine/simple.mjs)
  const said = (l, k) => { const ln = sh.lines[l], w = ln.words && ln.words[k]; return w ? w.start : ln.start + (ln.end - ln.start) * k / Math.max(1, ln.text.split(/\\s+/).length); };
  const at = (l, k) => Math.max(0.15, Math.min(said(l, k), sh.dur - 2));
  const flag = o => (typeof o.flag === 'string' && kit.flags ? { ...o, flag: kit.flags[o.flag] || kit.flags[o.flag.replace(/_?flag$/i, '')] || o.flag } : o); // a plan names a flag, the kit holds it`;
// numbers glide over 1.2 s, words and switches change at once
const acting = a => {
  if (!a.moves.length) return `const look = ${J(a.from)};`;
  return `let look = ${J(a.from)};
  for (const [l, k, to] of ${J(a.moves.map(m => [m.l, m.k, m.to]))}) { const q = h.easeInOut(h.clamp((lt - at(l, k)) / 1.2)); look = Object.fromEntries(Object.entries(to).map(([n, v]) => [n, typeof v === 'number' && typeof look[n] === 'number' ? h.lerp(look[n], v, q) : q > 0 ? v : look[n] ?? v])); }`;
};
// the same with oxygen that goes into a cell: each move is over before the next begins, so what leaves is what was held. T: when each begins, on its word,
// but early enough for the last one to land (words said close together or at the very end of the shot)
const giving = a => `const M = ${J(a.moves.map(m => [m.l, m.k, m.to]))}, T = M.map(([l, k]) => said(l, k)); T[T.length - 1] = Math.min(T[T.length - 1], sh.dur - 2.8);
  for (let i = T.length - 2; i >= 0; i--) T[i] = Math.min(T[i], T[i + 1] - 1.2); T.forEach((t, i) => { T[i] = Math.max(t, i ? T[i - 1] + 0.7 : 0.15); });
  let look = ${J(a.from)}; M.forEach(([, , to], i) => { const q = h.easeInOut(h.clamp((lt - T[i]) / Math.min(1.8, i + 1 < T.length ? T[i + 1] - T[i] : Math.max(0.7, sh.dur - 0.4 - T[i])))); look = Object.fromEntries(Object.entries(to).map(([n, v]) => [n, h.lerp(look[n], v, q)])); });`;
const lum = c => { const m = /^#?([0-9a-f]{6})$/i.exec(String(c)); if (!m) return null; const n = parseInt(m[1], 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
export function toneOf(palette = {}) {
  const cs = Object.entries(palette).map(([k, c]) => ({ k, c, l: lum(c) })).filter(q => q.l != null), by = [...cs].sort((a, b) => a.l - b.l), dark = cs.find(q => q.k === 'ink' && q.l < 0.4)?.c || (by[0]?.l < 0.4 ? by[0].c : '#16161e'), light = cs.find(q => /^(paper|cream|text|white)$/.test(q.k) && q.l > 0.75)?.c || (by.at(-1)?.l > 0.75 ? by.at(-1).c : '#fffaf0');
  const accent = cs.find(q => /^(hero|accent|strong)$/.test(q.k))?.c || dark;
  return { dark, light, accent };
}
// the label: a pill in the kit's font and the palette's lightest and darkest colours, so it reads on any place; inside kit.panel where the template writes only on panels
// byMove: the labels are the moves' own words (one each), so each comes with its move (T, in giving)
const label2d = (ps, y, tone, panel, byMove = false) => (!ps ? '' : `
  { const now = ${J(ps.map(p => [p.l, p.k, p.text]))}.map(([l, k, text]${byMove ? ', i' : ''}) => [lt - ${byMove ? 'T[i]' : 'at(l, k)'}, text]).filter(q => q[0] >= 0).pop();
    if (now) { const [k, text] = now; let size = 64; ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; do { ctx.font = kit.font(size, 800); size -= 2; } while (ctx.measureText(text).width > 800 && size > 40);
      const w = ctx.measureText(text).width + 72; ctx.globalAlpha = h.clamp(k / 0.2);
      ${panel ? `kit.panel(ctx, 540 - w / 2, ${y - 62}, w, 124, {}); kit.title(ctx, text, 540, ${y}, { size });` : `h.rr(540 - w / 2, ${y - 56}, w, 112, 30); ctx.fillStyle = ${J(tone.light)}; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = ${J(tone.dark)}; ctx.stroke(); ctx.fillStyle = ${J(tone.dark)}; ctx.fillText(text, 540, ${y + 3});`}
      ctx.restore(); } }`);
// o: {plan, i, checks (the template's), own (shotChecks: the hero's ranges in this shot), boxes: {assetId: the drawn part of its box}, strip: a journey strip is drawn, pins: [['photo'|'quote', id]], pics}
export function shotCandidates(o) {
  const { plan, i, checks, own, boxes, strip } = o, s = plan.shots[i], rg = v => { const m = String(v || '').match(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/); return m ? [+m[1], +m[2]] : null; };
  const tone = toneOf(plan.style?.palette), panel = checks.labels === 'panels only', act = s.uses.length ? actionOf(plan.assets.find(a => a.id === s.uses[0]), s, i, plan) : { moves: [] }, labels = s.chart ? [] : labelOf(s, speakersOf(s).length ? [] : act.moves), hero = plan.assets[0].id, out = [];
  const top = checks.captions === 'select' ? 560 : strip ? 340 : 200, bottom = CAPTION_TOP[checks.captions] || 1460;
  const speakers = speakersOf(s).filter(w => plan.cast?.[w]?.asset);
  const cast = speakers.length ? speakers.slice(0, 3).map(w => [plan.assets.find(a => a.id === plan.cast[w].asset), w]) : s.uses.map(id => [plan.assets.find(a => a.id === id), null]);
  const things = cast.filter(([a]) => a), n = things.length;
  // a real photo or quote the plan pins in this shot stays (documentary templates): it takes the top of the picture, the thing the rest
  let pinned = '', room = top; const pins = o.pins || [];
  for (const [kind, id] of pins) { if (kind === 'quote') { pinned += `\n  h.quote(${J(id)}, 90, ${room}, 900, { k: lt - 0.2 });`; room += 290; } else { const p = (o.pics || []).find(x => x.id === id) || { w: 3, h: 2 }, r = p.w / p.h, hh = Math.round(Math.min(pins.length > 1 ? 300 : 460, 860 / r)), w = Math.round(Math.max(360, Math.min(860, hh * r))); pinned += `\n  h.photo(${J(id)}, ${540 - w / 2}, ${room}, ${w}, ${hh}, { k: lt - 0.2 });`; room += hh + 130; } }
  const width = rg(own['hero width']), size = rg(own['hero size']), centre = rg(own['hero centre y']);
  // another place of the plan is the last resort: one whose drawing itself breaks a check would refuse every picture in it
  const spots = [...[...labels, null].flatMap(p => [0.5, 0.2, 0.8].map(q => [p, q, s.background])), ...(plan.style?.backgrounds || []).filter(b => b.name !== s.background && !b.plain).slice(0, 3).flatMap(b => [[labels[0] || null, 0.5, b.name]])];
  // #193: oxygen that leaves goes into a body cell beside the subject; with no room for one, or when no such layout passes, it leaves as it did
  const gives = n === 1 && !things[0][1] && !pins.length ? act.gives : null;
  for (const [p, q, background, cell] of gives ? [...spots.map(v => [...v, true]), ...spots] : spots) {
    const band = p ? 150 : 0, y0 = room + (p ? band : 0), draws = [];
    for (const [k, [a, who]] of (pins.length ? [] : things).entries()) {
      const b = boxes[a.id] || { fx: 0.9, fy: 0.9, ox: 0, oy: 0 }, isHero = a.id === hero, dw = a.w * b.fx, dh = a.h * b.fy, share = isHero && width ? width[0] + (width[1] - width[0]) * q : 0.62 + 0.3 * q;
      let z = share * 1080 / n / dw; const tall = s.chart ? 420 : Math.max(260, bottom - y0 - 20);
      if (!(isHero && width)) z = Math.min(z, tall / dh); // a subject with no width of its own must fit between the label and the captions
      if (isHero && size) { const full = Math.min(1080 / dw, 1920 / dh); z = Math.max((size[0] + 0.02) * full, Math.min((size[1] - 0.08) * full, z)); } if (who) z *= 0.9;
      if (cell) { const z0 = z; z = Math.min(z, 0.5 * 1080 / dw); if (isHero && width) z = Math.max(z, (width[0] + 0.01) * 1080 / dw); if (isHero && size) z = z0; }
      const cy = isHero && centre ? (centre[0] + centre[1]) / 2 : who ? Math.min(1120, y0 + 190 + dh * z / 2) : (y0 + bottom) / 2, cx = 1080 * (k + 0.5) / n;
      const wide = dw * z, r = Math.min(215, (1080 - wide - 120) / 2);
      if (cell) { if (r < 130) continue; const cxl = 40 + wide / 2, cellX = 1040 - r;
        // the cell is there from the start, or comes when the line turns to letting go
        draws.push(`\n  ${giving(act)}
  { const s = ${z.toFixed(4)} * push, go = T[${gives.move}], k = ${gives.move ? 'h.easeInOut(h.clamp((lt - go + 0.9) / 0.8))' : '1'}, x = h.lerp(540, ${cxl.toFixed(0)}, k) - ${(b.ox * a.w).toFixed(1)} * s, y = ${cy.toFixed(0)} - ${(b.oy * a.h).toFixed(1)} * s;
    h.asset(${J(a.id)}, x, y, s, { ...look, into: { x: (${cellX.toFixed(0)} - x) / s, y: (${(cy + 20).toFixed(0)} - y) / s, r: ${r.toFixed(0)} / s, k, had: lt >= go ? ${gives.had} : 0 } }); }`); continue; }
      draws.push(`\n  { ${acting(actionOf(a, s, i, plan, who))}
    const s = ${z.toFixed(4)} * push; h.asset(${J(a.id)}, ${cx.toFixed(0)} - ${(b.ox * a.w).toFixed(1)} * s, ${cy.toFixed(0)} - ${(b.oy * a.h).toFixed(1)} * s, s, { ...flag(look)${who ? `, who: ${J(who)}` : ''} }); }`);
    }
    if (cell && !draws.length) continue;
    const chart = s.chart ? '\n  h.chart(60, 330, 960, 560, lt - 0.1);' : '', y = pins.length ? Math.min(bottom - 70, room + 60) : top + 70;
    out.push({ label: p?.map(q => q.text) || null, background, cell: !!cell, code: `${HEAD}
  kit.bg(ctx, lt, ${J(background)});
  const push = 0.95 + 0.05 * h.easeInOut(h.clamp(lt / Math.max(1, sh.dur - 0.8))); // the one calm movement: the picture comes a little closer${chart}${pinned}${draws.join('')}${label2d(p, y, tone, panel, cell && p?.length === act.moves.length && p.every((q, j) => q.l === act.moves[j].l && q.k <= act.moves[j].k))}
}` });
  }
  return out;
}

// ---------- the code of a simple 3D shot ----------
const POSES = ['present', 'point', 'count', 'hands_hips', 'think', 'arms_up', 'wave', 'shrug'];
export function shot3dCandidates({ plan, i, lowpoly, sliced, step, steps }) {
  const s = plan.shots[i], labels = labelOf(s), out = [], chars = plan.assets.filter(a => a.kind === 'character'), props = plan.assets.filter(a => a.kind !== 'character');
  if (lowpoly) {
    const host = chars[0], main = mainSubject(plan, { ...s, uses: (s.uses || []).filter(id => id !== host.id) }), thing = main.kind === 'character' ? props[0] : main, text = s.lines.map(l => l.text).join(' ');
    const first = p => { const k = spoken(text).findIndex(t => nameWords(p).some(w => near(bare(t), w) || (w.length > 4 && bare(t).includes(w)))); return k < 0 ? 1e9 : k; }, part = [...(thing.parts || [])].sort((a, b) => first(a) - first(b))[0] || '', named = first(part) < 1e9;
    for (const [p] of labels) for (const [fill, x] of [[0.95, 0.3], [0.9, 0.45], [1, 0.2]]) {
      const name = named ? part.toUpperCase() : p.text;
      for (const words of [...new Set([name, p.text])]) out.push({ label: words, code: `${HEAD}
  const S = h.d3, t = at(${p.l}, ${p.k}), open = ${sliced ? 'h.easeOut(h.clamp((lt - t) / 0.6))' : '0'};
  S.set(${J(s.background)});
  S.thing(${J(thing.id)}, { x: ${x}, z: -0.6${sliced ? ', slice: open' : ''} });
  S.actor(${J(host.id)}, { x: -0.75, z: 0.5, face: 15, expr: 'happy', pose: S.sentences().map((q, n) => [q.start, ${J(POSES)}[n % ${POSES.length}]]) });
  S.cam('wide', { on: [${J(host.id)}, ${J(thing.id)}], fill: ${fill}, angle: -6 + 10 * lt / sh.dur });
  S.render();
  kit.header(ctx, ${step ? `${step}, ${steps}` : 'null, 0'}, ${J(words)}, { k: lt });${sliced ? `
  if (lt >= t + 0.6) S.label(${J(thing.id)}, ${J(part)}, ${J(words)}, { k: lt - t - 0.6 });` : ''}
}` });
    }
    return out;
  }
  const speakers = speakersOf(s), used = [...new Set([...speakers.map(w => plan.cast?.[w]?.asset), ...(s.uses || [])])].map(id => plan.assets.find(a => a.id === id)).filter(Boolean);
  const people = used.filter(a => a.kind === 'character').slice(0, 2), prop = used.find(a => a.kind !== 'character'), who = people.length || prop ? people : chars.slice(0, 1), tone = toneOf(plan.style?.palette);
  const roleOf = a => Object.keys(a.look3d?.roles || {}).find(r => nameWords(r).some(w => low(`${s.lines.map(l => l.text).join(' ')} ${s.idea}`).includes(w)));
  const xs = who.length > 1 ? [-0.6, 0.6] : [prop ? -0.5 : 0];
  for (const p of [...labels, null]) for (const cam of who.length > 1 ? ['two', 'wide'] : who.length && !prop ? ['medium', 'wide'] : ['wide', 'free']) out.push({ label: p?.map(q => q.text) || null, code: `${HEAD}
  const S = h.d3, push = h.easeInOut(h.clamp(lt / Math.max(1, sh.dur - 0.8)));
  S.room(${J(s.background)});${prop ? `
  S.thing(${J(prop.id)}, { x: ${who.length ? 0.55 : 0}, z: -0.6 });` : ''}${who.map((a, k) => `
  S.actor(${J(a.id)}, { x: ${xs[k]}, z: -0.4, face: 'camera', pose: lt < at(${(p || labels[0] || [{ l: 0, k: 0 }])[0].l}, ${(p || labels[0] || [{ l: 0, k: 0 }])[0].k}) ? 'stand' : 'point', expr: 'neutral'${roleOf(a) ? `, role: ${J(roleOf(a))}` : ''} });`).join('')}
  S.cam(${J(cam)}, ${cam === 'two' ? `{ on: ${J(who.map(a => a.id))}, push }` : cam === 'medium' ? `{ on: ${J(who[0].id)}, push }` : cam === 'free' ? '{ pos: [0, 1.1, 2.2 - 0.2 * push], look: [0, 0.6, -0.5], fov: 45 }' : '{ push, fill: 0.9 }'});
  S.render();${label2d(p, 330, tone, true)}
}` });
  return out;
}

// ---------- a simple drawing ----------
const WORD = id => String(id).replace(/[^a-zA-Z0-9]+/g, ' ').trim().toUpperCase();
// the ready drawing (engine/ready.js) an asset matches, or null
export const readyMatch = a => library().matchThing(a, {});
// a plain clean shape with the thing's own name on it: a round body, or a person's head and shoulders for a character
export function plainAsset(a, palette) {
  const tone = toneOf(palette), person = a.kind === 'character', w = 720, h = person ? 860 : 620;
  const body = person ? `const b = new Path2D(); b.moveTo(-320, 400); b.bezierCurveTo(-320, 60, -190, -40, 0, -40); b.bezierCurveTo(190, -40, 320, 60, 320, 400); b.closePath();
  const head = new Path2D(); head.ellipse(0, -230, 165, 180, 0, 0, Math.PI * 2); part(b, fill); part(head, light);
  ctx.fillStyle = dark; for (const x of [-60, 60]) { ctx.beginPath(); ctx.arc(x, -240, 18, 0, Math.PI * 2); ctx.fill(); }
  const open = Math.max(0, Math.min(1, +p.mouth || 0)); ctx.lineWidth = 12; ctx.lineCap = 'round'; ctx.beginPath(); if (open > 0.1) { ctx.ellipse(0, -155, 34, 6 + 30 * open, 0, 0, Math.PI * 2); ctx.fill(); } else { ctx.moveTo(-40, -155); ctx.quadraticCurveTo(0, -143, 40, -155); ctx.stroke(); }`
    : `const b = new Path2D(); b.ellipse(0, 0, 335, 285, 0, 0, Math.PI * 2); part(b, fill);
  ctx.save(); ctx.clip(b); ctx.globalAlpha = 0.25; ctx.fillStyle = light; ctx.beginPath(); ctx.ellipse(-120, -190, 190, 70, -0.4, 0, Math.PI * 2); ctx.fill(); ctx.restore();`;
  return { w, h, animated: false, params: [], states: [{}], description: `A plain shape with its name on it (${WORD(a.id)}): ${a.description || ''}`.slice(0, 400), code: `function drawAsset(ctx, p, h, kit) {
  // a plain shape made by code (engine/simple.mjs)
  const fill = ${J(tone.accent)}, light = ${J(tone.light)}, dark = ${J(tone.dark)};
  const part = (path, c) => { ctx.fillStyle = c; ctx.fill(path); ctx.lineWidth = 12; ctx.lineJoin = 'round'; ctx.strokeStyle = dark; ctx.stroke(path); };
  ${body}
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  // a figure that plays several (a ball for each country) wears the name of the one it is now
  const words = (typeof (p.who || p.which) === 'string' ? (p.who || p.which).replace(/[^a-zA-Z0-9]+/g, ' ').toUpperCase() : ${J(WORD(a.id))}).split(' '), mid = Math.ceil(words.length / 2), lines = words.length > 1 && words.join(' ').length > 10 ? [words.slice(0, mid).join(' '), words.slice(mid).join(' ')] : [words.join(' ')];
  let size = 92; do { ctx.font = kit.font(size, 800); size -= 4; } while (Math.max(...lines.map(l => ctx.measureText(l).width)) > 440 && size > 36);
  const wide = Math.max(...lines.map(l => ctx.measureText(l).width)) + 56, tall = lines.length * (size + 14) + 36, y = ${person ? 210 : 20};
  h.rr(-wide / 2, y - tall / 2, wide, tall, 24); ctx.fillStyle = light; ctx.fill(); ctx.lineWidth = 6; ctx.stroke(); ctx.fillStyle = dark;
  lines.forEach((l, i) => ctx.fillText(l, 0, y + (i - (lines.length - 1) / 2) * (size + 14)));
  return { head: [0, ${person ? -410 : -285}], handL: [-300, ${person ? 250 : 0}], handR: [300, ${person ? 250 : 0}] };
}` };
}
// a plain solid for a 3D reel; in a low-poly one its named inside parts stand side by side in it, so it can still be opened and labelled
export function plainProp(a, palette, lowpoly) {
  const [w, h, d] = a.size, cs = Object.entries(palette || {}).filter(([k, c]) => lum(c) > 0.2 && lum(c) < 0.85 && !/^(bg|sky|sky2|ground|wall|wall2|floor|ink)$/.test(k)).map(([k]) => k), c = n => J(cs[n % Math.max(1, cs.length)] || '#8a94a6'), f = v => +v.toFixed(3), parts = a.parts || [], cell = (w * 0.84) / Math.max(1, parts.length);
  const inside = lowpoly ? parts.map((p, n) => `    k.box(${f(cell * 0.78)}, ${f(h * 0.62)}, ${f(d * 0.6)}, ${c(n + 1)}, { at: [${f(-w * 0.42 + cell * (n + 0.5))}, ${f(h * 0.45)}, 0], name: ${J(p)}, inner: true }),`) : [];
  return { code: `function buildAsset(k, p) {
  // a plain solid made by code (engine/simple.mjs)
  return k.group(
    k.box(${f(w)}, ${f(h * 0.92)}, ${f(d)}, ${c(0)}, { at: [0, ${f(h * 0.46)}, 0]${lowpoly ? ", name: 'casing'" : ''} }),
    k.box(${f(w * 0.8)}, ${f(h * 0.08)}, ${f(d * 0.8)}, ${c(cs.length - 1)}, { at: [0, ${f(h * 0.96)}, 0] }),
${inside.join('\n')}
  );
}` };
}

// ---------- a place made by code (#197): what the plan says it is, when that is certain, else a calm pattern that shows no thing ----------
// The old plain kit drew blood cells, muscle and bricks behind every story (run 20261216-111150: why the sky is blue). Words with another meaning are taken
// out first ("cell tower", "vein of ore", "heart of the city"); a word that can still mean two things needs a second one, and no word of the outside world.
const ORGAN = '(?:hearts?|lungs?|veins?|arter(?:y|ies)|brains?|muscles?|nerves?|skins?|stomachs?|livers?|blood|bod(?:y|ies)|cells?|tissues?)', OWNER = '(?:human|body|bodies|person|people|man|woman|child|runner|athlete|patient|animal|mammal|chest|leg|arm|lungs?|muscles?|blood)';
const OTHER_SENSE = [new RegExp(`\\b${ORGAN} of (?!(?:(?:the|a|an|our|your|its|his|her) )?${OWNER}\\b)`, 'g'), /\b(?:prison|jail|police|holding|monks?|solar|photovoltaic|fuel|battery|electric|storm|thunder|convection|hadley|phone|mobile|radio|network|honeycomb) (?:cells?|bod(?:y|ies))\b/g, /\bcells? (?:towers?|phones?|doors?|blocks?|masts?|bars?)\b/g, /\btissue (?:papers?|box(?:es)?)\b/g,
  /\bmuscle cars?\b/g, /\b(?:iron|aqua) lungs?\b/g, /\bblood (?:red|orange|oranges|moons?)\b/g, /\barterial roads?\b/g, /\bcapillary (?:action|waves?)\b/g, /\bbod(?:y|ies) of water\b/g, /\b(?:car|celestial|heavenly|rocky|engine|vehicle) bod(?:y|ies)\b/g];
const IN_BODY = /\b(?:tissues?|lungs?|alveol\w*|bronch\w*|capillar(?:y|ies)|muscles?|bloodstream|blood (?:vessels?|cells?|streams?|flow|plasma)|intestin\w*|bone marrow|ha?emoglobin)\b/, MAYBE_BODY = /\b(?:(blood|vein|arter|heart|ventricle|brain|nerve|neuron|stomach|liver|kidney|anatomical|human)|(?:cell|skin|plasma|vessel|membrane))(?:s|y|ies)?\b/g;
const NO_BODY = /\b(?:leaf|plants?|xylem|phloem|petals?|chloroplasts?|yeast|dough|onions?|towels?)\b/, WORLD = /\b(?:outdoors?|sky|skies|sunset|clouds?|sun|solar|stars?|moon|planets?|orbit|galax\w*|nebula|(?:deep|outer) space|space ?(?:ship|station|craft|suit)|sea|ocean|ships?|harbou?r|prison|jail|castle|tower|temple|museum|battle\w*|soldiers?|city|town|streets?|ore|gold|rocks?|stone|quartz|mine|cave|kitchen|counter|table|room|office|window|lab(?:oratory)?|hospital|battery|machine|engine|computer|phone)\b/;
const OUTSIDE = /\b(?:outdoors?|landscapes?|countryside|hills?|hillsides?|meadows?|grass(?:y|land)?|pastures?|prairie|valleys?|farmland)\b/, SKY = /\b(?:sky|skies)\b/, LAND = /\b(?:horizon|land|ground)\b/;
const NOT_OUTSIDE = /\b(?:night|midnight|dark|starry|stars?|starfield|moon\w*|space|orbit|planets?|galax\w*|mars|martian|venus|jupiter|saturn|titan|black hole|globe|sea|ocean|underwater|seabed|waves?|beach|coast|shore|island|ships?|harbou?r|inside|interior|indoors?|rooms?|window|kitchen|counter|office|lab(?:oratory)?|tunnel|cave|underground|mine|city|town|streets?|desert|dunes?|snow\w*|ice|icy|glaci\w*|volcan\w*|lava|map|diagram|graph|chart|screen|chamber|cutaway|cross section|painting|model)\b/;
const plainText = (t, said = false) => { t = String(t || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(); if (said) t = t.replace(/\b(?:no|not|never|without|nothing)\b[^.;:]*/g, ' ').replace(/(?<![-_])\b(?:like|as if|resembl\w+|instead of|unlike)\b[^,.;:]*/g, ' '); t = t.replace(/[^a-z0-9.,;:]+/g, ' '); return OTHER_SENSE.reduce((s, re) => s.replace(re, ' '), t); };
// 'lungs', 'muscle' or 'tissue' (in a body), 'outdoors', or null: nothing certain
export function placeKind(b) {
  const name = plainText(b.name), text = `${name}. ${plainText(b.description, true)}`, maybe = [...text.matchAll(MAYBE_BODY)], parts = new Set(maybe.map(m => m[0].slice(0, 4)));
  if (!NO_BODY.test(text) && (IN_BODY.test(name) || (!WORLD.test(text) && (IN_BODY.test(text) || (parts.size > 1 && maybe.some(m => m[1])))))) { const m = /\b(?:(lung|alveol|bronch)|muscle)/.exec(text); return m ? (m[1] ? 'lungs' : 'muscle') : 'tissue'; }
  return !NOT_OUTSIDE.test(text) && (OUTSIDE.test(text) || (SKY.test(text) && LAND.test(text))) ? 'outdoors' : null;
}
const BODY_PLACE = { lungs: 'h.rooms(0, 640, lt); h.channel(640, 1440, lt); h.rooms(1440, 1920, lt);', muscle: 'h.fibres(0, 560, lt); h.channel(560, 1400, lt); h.fibres(1400, 1920, lt);', tissue: 'h.tiles(0, 640, lt, { core: true, speed: 12 }); h.channel(640, 1440, lt); h.tiles(1440, 1920, lt, { core: true, speed: 12 });' };
// the body of one place's function (ctx, lt); n: which of the plan's places it is, so that two of them differ
function placeCode(b, n, style, ink) {
  const P = style.palette || {}, tone = toneOf(P);
  if (!ink) { const base = lum(P.bg) == null ? tone.dark : P.bg, other = lum(base) > 0.5 ? tone.dark : tone.light;
    return `const R = h.rng(${11 + 7 * n}), cell = ${90 + 24 * (n % 3)}, dy = (lt * 14) % cell;
    ctx.fillStyle = ${J(base)}; ctx.fillRect(0, 0, h.W, h.H);
    const cols = Math.ceil(h.W / cell) + 1, rows = Math.ceil(h.H / cell) + 2, tones = Array.from({ length: cols * 29 }, () => R());
    for (let j = -1; j < rows; j++) for (let i = 0; i < cols; i++) { const row = ((j - Math.floor(lt * 14 / cell)) % 29 + 29) % 29, t = tones[row * cols + i]; ctx.fillStyle = h.mix(${J(base)}, ${J(other)}, 0.04 + 0.2 * t); h.rr(i * cell + 4, j * cell + dy + 4, cell - 8, cell - 8, 14); ctx.fill(); }`; }
  const paper = lum(P.paper) == null ? tone.light : P.paper, line = lum(P.ink) == null ? tone.dark : P.ink, dark = /^(?:black|void)(?:_|$)/i.test(b.name);
  if (b.plain || /^(black|blank|white|plain|void|title|end)(_(card|screen|slide|field|bg|background))?$/i.test(b.name)) return `ctx.fillStyle = ${J(dark ? line : paper)}; ctx.fillRect(0, 0, h.W, h.H);`;
  // outdoors with a footpath: the bare hills are only just over the detail the template asks for
  const kind = placeKind(b); if (kind === 'outdoors') return `h.outdoors(lt, { y: 1240, ground: 'grass', speed: 0 }); ctx.fillStyle = ${J(line)}; ctx.fillRect(0, 1310, h.W, 84); ctx.fillStyle = h.mix(${J(paper)}, '#e0b070', 0.45); ctx.fillRect(0, 1317, h.W, 70);`;
  if (kind) return BODY_PLACE[kind];
  const cs = Object.entries(P).filter(([k, c]) => !/^(?:ink|paper|strong)$/.test(k) && lum(c) != null && lum(c) < 0.95).map(([, c]) => c), tint = k => cs[(n + k) % Math.max(1, cs.length)] || tone.accent, dir = n & 1 ? -1 : 1, seen = Math.min(0.8, 0.28 / Math.max(0.3, Math.abs(lum(paper) - lum(line)))); // the lines show as much in any palette
  // broad slanted bands in pale tints of the plan's colours, sliding slowly, calmer behind the stage
  return `const w = ${180 + 15 * (n % 3)}, off = (lt * 22) % (4 * w), C = [${J(paper)}, h.mix(${J(paper)}, ${J(tint(0))}, 0.2), ${J(paper)}, h.mix(${J(paper)}, ${J(tint(1))}, 0.2)];
    ctx.fillStyle = C[0]; ctx.fillRect(0, 0, h.W, h.H); ctx.save(); if (${dir} < 0) { ctx.translate(h.W, 0); ctx.scale(-1, 1); }
    for (let i = -5; i * w < h.W + 900; i++) { const x = i * w + off; ctx.beginPath(); ctx.moveTo(x, -20); ctx.lineTo(x + w, -20); ctx.lineTo(x + w - 900, h.H + 20); ctx.lineTo(x - 900, h.H + 20); ctx.closePath(); ctx.fillStyle = C[((i % 4) + 4) % 4]; ctx.fill(); ctx.globalAlpha = ${seen.toFixed(2)}; ctx.lineWidth = 7; ctx.strokeStyle = ${J(line)}; ctx.stroke(); ctx.globalAlpha = 1; }
    ctx.restore();`;
}
const placesOf = (style, names, ink) => `new Map([${(style.backgrounds || []).map((b, n) => [b, n]).filter(([b]) => !names || names.includes(b.name)).map(([b, n]) => `
    [${J(b.name)}, (ctx, lt) => { ${placeCode(b, n, style, ink)} }],`).join('')}
  ])`;

// ---------- a simple kit: the plan's palette and font, and a place made by code per background; only for a model with no kit that runs ----------
export function plainKit(style, ink) {
  const P = style.palette || {}, tone = toneOf(P), font = style.font || 'Nunito', bg = `const places = ${placesOf(style, null, ink)};
  const bg = (ctx, lt, name) => (places.get(name) || [...places.values()][0])(ctx, lt);`;
  if (ink) return `function makeKit(h) {
  // a plain kit made by code (engine/simple.mjs)
  ${bg}
  return { ...h.look(${J(P)}), bg };
}`;
  return `function makeKit(h) {
  // a plain kit made by code (engine/simple.mjs)
  const palette = ${J(P)}, light = ${J(tone.light)}, dark = ${J(tone.dark)};
  const font = (size, weight = 700) => weight + ' ' + size + 'px ${J(font).replace(/'/g, '')}, "Nunito", sans-serif';
  ${bg}
  const panel = (ctx, x, y, w, hgt, o = {}) => { ctx.save(); ctx.globalAlpha *= o.alpha == null ? 1 : o.alpha; h.rr(x, y, w, hgt, 22); ctx.fillStyle = light; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = dark; ctx.stroke(); ctx.restore(); };
  const title = (ctx, text, x, y, o = {}) => { const k = o.k == null ? 9 : o.k; if (k < 0) return; ctx.save(); ctx.globalAlpha *= h.clamp(k / 0.2); ctx.font = font(o.size || 64, 800); ctx.textAlign = o.align || 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.lineWidth = 12; ctx.strokeStyle = light; ctx.strokeText(text, x, y); ctx.fillStyle = dark; ctx.fillText(text, x, y); ctx.restore(); };
  return { palette, font, bg, panel, title, post: () => {} };
}`;
}
// the model's kit with the named places made by code; everything else it returns stays its own
export function mendKit(code, style, names, ink) {
  return `const modelKit = (() => {
${code}
return makeKit;
})();
function makeKit(h) {
  // the model's kit, some of its places made by code (engine/simple.mjs)
  const kit = modelKit(h), bg0 = kit.bg, places = ${placesOf(style, names, ink)};
  kit.bg = function (ctx, lt, name, ...r) { const made = places.get(name); return made ? made(ctx, lt) : bg0.call(this, ctx, lt, name, ...r); };
  return kit;
}`;
}
