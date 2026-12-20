// cutroom-v2 #141: a storyboard is repaired in code before it is judged. Run 20261213-180619 paid for a script and four plans and then
// died, because one shot stood on another stop's background and the model gave the same answer again. A check may end a paid run only for
// something code cannot repair and that would make the Reel unusable. Only templates with "journey: strip", "charts: explained" or
// "close hero width" in their checks come here (asset_reel.mjs productionPlan). Every change is said in one line for the log.
import { BOARD_AT, mendedText, orderedTexts, carriedHeroErrors, carryLabelErrors, chartErrors, journeyErrors, roleErrors, saidIn, shotChecks, unsaidWords, viewErrors } from './plan_checks.mjs';

const obj = v => !!v && typeof v === 'object' && !Array.isArray(v), text = v => (typeof v === 'string' ? v.trim() : '');
const shotsOf = p => (Array.isArray(p?.shots) && p.shots.length > 1 && p.shots.every(obj) ? p.shots : null);
const rangeOf = s => { const m = String(s || '').split(/\s*(?:-|to)\s*/).map(Number); return m.length === 2 && m.every(Number.isFinite) ? m : null; };

// the palette's jobs when the plan gives none, or colours that cannot be told apart (the first palette of breakdown-explainer.md)
export const ROLE_COLOURS = { hero: '#3f46c8', hero2: '#5b7cf0', follow: '#ffc61a', other: '#158a78', strong: '#c8321f', ink: '#1d1a4a', paper: '#fffaf0' };
// ... and the template's second palette, for a traveller that is blue in real life
export const COLD_COLOURS = { ...ROLE_COLOURS, hero: '#8c2f93', hero2: '#b667c4', follow: '#35b6e8' };
const HEX = /^#[0-9a-f]{6}$/i, apart = (a, b) => [1, 3, 5].reduce((t, i) => t + (parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) ** 2, 0);
// the hero and the traveller come from ONE of the two palettes, never half of each (run 20261213-183155: a blue "follow" got the blue hero of
// the other palette): the one nearest to the colours the plan does give
const wholePalette = c => { const near = P => ['hero', 'hero2', 'follow', 'accent', 'accent2'].filter(k => HEX.test(String(c[k] || ''))).reduce((t, k) => t + Math.min(...(P[k] ? [P[k]] : [P.hero, P.hero2, P.follow]).map(v => apart(c[k], v))), 0); return near(COLD_COLOURS) < near(ROLE_COLOURS) ? COLD_COLOURS : ROLE_COLOURS; };
function repairPalette(p) {
  if (obj(p?.style) && !obj(p.style.palette)) { p.style.palette = { ...ROLE_COLOURS }; return ['style had no palette, now the template\'s first one']; }
  const c = p?.style?.palette; if (!obj(c) || !roleErrors(c).length) return [];
  const whole = wholePalette(c), main = ['hero', 'hero2', 'follow'];
  if (main.some(k => !HEX.test(String(c[k] || '')))) { const had = main.filter(k => c[k]).map(k => `${k} ${c[k]}`).join(', '); for (const k of Object.keys(ROLE_COLOURS)) if (main.includes(k) || !HEX.test(String(c[k] || ''))) c[k] = whole[k]; return [...(roleErrors(c).length ? (Object.assign(c, whole), []) : []), `style.palette: the hero's and the traveller's colours were not all there (${had || 'none of them'}), now the template's ${whole === COLD_COLOURS ? 'second' : 'first'} palette: hero ${c.hero}, hero2 ${c.hero2}, follow ${c.follow}`]; }
  const bad = Object.keys(ROLE_COLOURS).filter(k => !/^#[0-9a-f]{6}$/i.test(String(c[k] || ''))), was = { ...c };
  for (const k of bad) c[k] = whole[k];
  if (!roleErrors(c).length) return [`style.palette: ${bad.map(k => `"${k}" ${was[k] ? `was ${JSON.stringify(was[k])}` : 'was missing'}, now ${c[k]}`).join('; ')}`];
  const why = roleErrors(c).length; Object.assign(c, whole);
  return [`style.palette: ${why} pair${why > 1 ? 's' : ''} of colours too alike, so every job takes the template's own colour`];
}

// ---- what is already known before anything is guessed: the spine names each shot's beat and place
const STEP = ['show', 'why', 'so'], stemsOf = t => (text(t).toLowerCase().match(/[a-z]{4,}/g) || []).map(w => w.replace(/s$/, ''));
const alike = (a, b) => { const B = stemsOf(b); return stemsOf(a).some(w => B.includes(w)); };
// a stop's name fits the strip (2 words, 12 letters): "WORKING MUSCLE" keeps its noun
const shortStop = t => { const w = text(t).split(/\s+/), fits = q => q.length && q.length <= 2 && q.join(' ').length <= 12; return [w, w.slice(-2), w.slice(-1)].find(fits)?.join(' ') ?? text(t); };
// the stops of the script's own places: {journey, stops}, or null when the spine names none. A place the story comes back to is no way
export function storyWay(story) {
  const beats = story.map(s => String(s.beat || '').toLowerCase()), J = [], stops = []; let at = '';
  for (let i = 0; i < story.length; i++) {
    if (!STEP.includes(beats[i])) { stops.push(0); continue; }
    const t = text(story[i].place); if (t) at = t; else if (beats[i] === 'show') at = ''; if (!at) return null;
    let k = J.findIndex(j => j.toLowerCase() === at.toLowerCase() || alike(j, at)); if (k < 0) k = J.push(shortStop(at).toUpperCase()) - 1; if (k < J.length - 1) return { journey: [], stops: story.map(() => 0) };
    stops.push(k + 1);
  }
  return !J.length ? null : J.length < 2 || J.length > 4 ? { journey: [], stops: story.map(() => 0) } : { journey: J, stops };
}
const viewOf = beat => (beat === 'why' ? 'close' : ['show', 'so', 'meet'].includes(beat) ? 'middle' : 'wide');
// views that hold (viewErrors): what is given is kept; a missing one comes from the beat; a chart is never close; a Reel of five shots or
// more has one close view: the "why" shot, else a "so", else a "show", else any shot without a chart (a spine may have no "why", and a "why"
// may be the chart); never three alike in a row. The plan request, the request for missing fields and the repair all read them here
const VIEWS = ['wide', 'middle', 'close'];
function holdViews(given, beats, { chart = [], hero = null, say = () => {} } = {}) {
  const v = [...given], n = v.length, has = i => !hero || hero[i], set = (i, to, why) => { say(i, v[i], to, why); v[i] = to; };
  v.forEach((q, i) => { if (!VIEWS.includes(q)) set(i, viewOf(beats[i]), 'one of wide, middle, close'); if (chart[i] && v[i] === 'close') set(i, 'wide', 'it has a chart'); });
  if (n > 4 && !v.includes('close')) {
    const rank = i => { const b = ['why', 'so', 'show'].indexOf(beats[i]); return (has(i) ? 0 : 10) + (b >= 0 ? b : i && i < n - 1 ? 3 : 4); }, can = v.map((_, i) => i).filter(i => !chart[i]).sort((a, b) => rank(a) - rank(b) || a - b);
    if (can.length) set(can[0], 'close', `no shot was close, and this "${beats[can[0]] || 'shot'}" carries the moment`);
  }
  for (let i = 2; i < n; i++) if ([i, i - 1, i - 2].every(has) && v[i] === v[i - 1] && v[i] === v[i - 2]) { const j = chart[i - 1] ? i : i - 1; set(j, v[j] === 'middle' ? 'wide' : 'middle', 'three alike in a row'); }
  return v;
}
const beatsOf = story => story.map(s => String(s.beat || '').toLowerCase());
const storyViews = story => { const b = beatsOf(story); return holdViews(b.map(() => null), b, { chart: b.map(q => q === 'picture') }); };
// each step shot's stop read from the plan itself: its background's name and words, then its idea, then its lines
function planWay(p, story) {
  const J = (Array.isArray(p.journey) ? p.journey : []).map(t => text(obj(t) ? t.name ?? t.label : t)).filter(Boolean); if (J.length < 2) return null;
  const said = b => `${b || ''} ${(p.style?.backgrounds || []).find(x => x?.name === b)?.description || ''}`.replace(/_/g, ' '); let last = 0, found = 0;
  const stops = p.shots.map((s, i) => {
    if (!STEP.includes(String(story[i].beat || '').toLowerCase())) return 0;
    let k = 0; for (const t of [String(s.background || '').replace(/_/g, ' '), story[i].place, said(s.background), (story[i].lines || []).map(l => l.text).join(' '), s.idea]) { const hit = J.flatMap((j, n) => (alike(j, t) ? [n + 1] : [])); if (hit.length === 1) { k = hit[0]; found++; break; } }
    last = Math.max(last, Math.min(k || last || 1, last + 1)); return last;
  });
  return found ? { journey: J.map(shortStop), stops } : null;
}
// "stop", "journey" or "view" left out of EVERY shot is no slip of one shot: the model never saw that the field exists. It is asked for once,
// with the very JSON to add (returned here), and filled from the evidence if it still does not come
export function missingFields(p, story, { journey = false, view = false, charts = false } = {}) {
  const shots = shotsOf(p); if (!shots || shots.length !== story.length) return [];
  const E = [], none = k => shots.every(s => s[k] == null), way = storyWay(story) || planWay(p, story), list = f => shots.map((s, i) => `shot ${i + 1}: ${f(s, i)}`).join('; ');
  const noStop = journey && none('stop') && (p.journey == null || p.journey.length > 0);
  if (noStop || (journey && p.journey == null)) E.push(`${p.journey == null ? 'the top level has no "journey"' : 'no shot has a "stop"'}. Add them as in the example JSON${way ? `. At the top level: "journey": ${JSON.stringify(way.journey)}. In the shots: ${list((s, i) => `"stop": ${way.stops[i]}`)}` : ': "journey" lists the places of the steps in order ([] when there are none), and every shot has "stop", the number of its place (0 in the question, the puzzle, the picture and the answer)'}`);
  if (view && none('view')) { const v = storyViews(story); E.push(`no shot has a "view". Add to the shots: ${list((s, i) => `"view": "${v[i]}"`)}`); }
  const pic = story.findIndex(s => String(s.beat || '').toLowerCase() === 'picture'); if (charts && pic >= 0 && !shots[pic].chart) E.push(`shot ${pic + 1} is the "picture" beat and has no "chart": add one as in the example JSON, with names the script says`);
  if (charts) shots.forEach((q, i) => { const c = q?.chart; if (c && typeof c === 'object' && !c.simple && (!String(c.means || '').trim() || !Array.isArray(c.marks) || c.marks.length !== 2)) E.push(`shot ${i + 1}'s chart has no "means" or no two "marks": add them as in the example JSON (one everyday sentence and a label for each end of the bottom axis)`); });
  const c = p.style?.palette; if (journey && obj(c) && !c.hero) E.push(`style.palette has no "hero": use these names with these values: ${JSON.stringify(wholePalette(c))}`);
  return E;
}
function fillWay(p, story) {
  const shots = shotsOf(p); if (!shots.every(s => s.stop == null)) return [];
  const own = storyWay(story), way = p.journey == null ? own : planWay(p, story) || own; if (!way || (Array.isArray(p.journey) && !p.journey.length)) return [];
  p.journey = way.journey; shots.forEach((s, i) => { s.stop = way.stops[i]; });
  return [`no shot had a "stop": read from the script's places and the backgrounds: journey ${JSON.stringify(way.journey)}, stops ${way.stops.join(' ')}`];
}
// what the script already settles, for the plan request: the model completes it and does not have to find it out
export function planStart(story, { journey = false, view = false, charts = false } = {}) {
  if (!journey && !view && !charts) return '';
  const way = journey && storyWay(story), views = view && storyViews(story), beat = s => String(s.beat || '').toLowerCase();
  return `\n\nALREADY SETTLED BY THE SCRIPT: copy these fields into your JSON, then fill in the rest.${way ? `\n"journey": ${JSON.stringify(way.journey)}` : ''}\n${story.map((s, i) => `shot ${i + 1}: ${[way && `"stop": ${way.stops[i]}`, views && `"view": "${views[i]}"`, charts && (beat(s) === 'picture' ? '"chart": {this shot needs one, as in the example JSON}' : '"chart": null')].filter(Boolean).join(', ')}`).join('\n')}`;
}

// a molecule or a kettle called a "character" is given body poses and judged by its face (run 20261213-183155). The plan's word holds unless
// we are sure: what the id or the first words of the description call it is a thing ("blood_cell", "A large haemoglobin molecule built from"),
// and nothing gives it a face or limbs. A spider, a surgeon or "two runners" is on no list here and stays what the plan says
const THING = /^(molecule|protein|enzyme|atom|ion|cell|membrane|vessel|haemoglobin|hemoglobin|kettle|fridge|refrigerator|oven|machine|engine|motor|pump|valve|gear|switch|circuit|battery|wire|pipe|tube|tank|spring|disc|disk|lever|lock|key|pin|blade|lens|magnet|chip|wheel|planet|rock|cloud)(s|es)?$/i, BODY = /\b(faces?|eyes|mouth|smil\w*|arms|legs|hands)\b/i;
const calls = t => { const w = t.split(/[.:;,(]| (?:with|that|which|of|in|on|at|from|built|made|holding|seen|standing|and|for|by|to) /)[0].trim().split(/\s+/); return THING.test(w[w.length - 1]); };
const repairKinds = p => (Array.isArray(p.assets) ? p.assets : []).filter(a => a?.kind === 'character' && (calls(String(a.id).replace(/[_-]+/g, ' ')) || calls(String(a.description || ''))) && !String(a.description || '').split(/[.;]/).some(t => BODY.test(t) && !/\b(no|not|never|without)\b/i.test(t)))
  .map(a => { a.kind = 'prop'; return `asset "${a.id}" was a "character" but is a thing, now a "prop"`; });

// small slips of the form, where only one reading is possible (each one ended or spoiled a paid run, or could have)
const keyOf = t => text(t).toLowerCase().replace(/[^a-z0-9]+/g, '');
function repairForm(p, { host = false } = {}) {
  const log = [], shots = shotsOf(p), assets = Array.isArray(p.assets) ? p.assets : [], bgs = Array.isArray(p.style?.backgrounds) ? p.style.backgrounds : [];
  // {"param": "state", "value": "unbound", "oxygen_bound": 0}: the example's own words copied as names, so the previews never showed the
  // state (run 20261213-183155). Also in what a carried thing looks like
  const named = (q, a) => { if (!obj(q) || !text(q.param) || !('value' in q) || (a?.params || []).some(n => ['param', 'value'].includes(n?.name))) return q; const { param, value, ...rest } = q; return { [text(param)]: value, ...rest }; };
  for (const a of assets) if (Array.isArray(a?.states)) {
    const was = JSON.stringify(a.states); a.states = a.states.map(q => (Array.isArray(q) ? Object.assign({}, ...q.map(n => named(n, a))) : named(q, a)));
    if (JSON.stringify(a.states) !== was) log.push(`asset "${a.id}": its states were written as "param" and "value", now ${JSON.stringify(a.states)}`);
  }
  for (const s of shots) if (Array.isArray(s.carry)) s.carry.forEach(c => { if (obj(c?.look)) c.look = named(c.look, assets.find(a => a?.id === c.thing)); });
  // the subject's asset is the hero, and the hero comes first. A low-poly reel lists its one host first and the hero right after it
  // (planLpErrors): moving the hero in front of the host made every such plan refused four times over, "no usable plan" (runs 20261220-013030,
  // -021133, -021333, -021933)
  const at = assets.findIndex(a => a?.id && a.id === p.subject?.asset), hero = at >= 0 ? assets[at] : null;
  const hosts = host ? assets.filter(a => a?.kind === 'character') : [], one = hosts.length === 1 ? hosts[0] : null, hostAt = one ? assets.indexOf(one) : -1;
  if (at > 0) assets.unshift(...assets.splice(at, 1));
  if (one && assets.indexOf(one) > 0) assets.unshift(...assets.splice(assets.indexOf(one), 1));
  const now = hero ? assets.indexOf(hero) : -1;
  if (hero && hero !== one && now !== at) log.push(`the subject's asset "${hero.id}" was number ${at + 1} in "assets", now ${one ? 'right after the host' : 'first'}`);
  if (one && hostAt > 0) log.push(`the host "${one.id}" was number ${hostAt + 1} in "assets", now first (a low-poly reel lists its host first)`);
  bgs.forEach(b => { if (obj(b) && !text(b.name) && text(b.id)) b.name = b.id; });
  const same = (v, names) => { if (names.includes(v)) return null; const hit = names.filter(n => keyOf(n) && keyOf(n) === keyOf(v)); return hit.length === 1 ? hit[0] : null; };
  shots.forEach((s, i) => {
    const b = same(s.background, bgs.map(q => q?.name)); if (b) { log.push(`shot ${i + 1}'s background "${s.background}" is "${b}"`); s.background = b; }
    if (Array.isArray(s.uses)) s.uses = s.uses.map(u => same(u, assets.map(a => a?.id)) ?? u);
  });
  // nothing is carried out of the last shot
  const last = shots[shots.length - 1]; if (last.carry != null) { if (last.carry.length) log.push(`shot ${shots.length} (the last) carried something out, now nothing`); delete last.carry; }
  return log;
}

// the way: each shot's stop, and each stop's background
function repairJourney(p, beats) {
  const shots = shotsOf(p), log = [], n = shots.length;
  let J = (Array.isArray(p.journey) ? p.journey : []).map(t => text(obj(t) ? t.name ?? t.label : t)); const key = t => t.toUpperCase();
  const long = J.filter(t => t !== shortStop(t)); if (long.length) { log.push(`journey: ${long.map(t => `"${t}" is too long for the strip, now "${shortStop(t)}"`).join(', ')}`); shots.forEach(s => { if (typeof s.stop === 'string' && J.includes(text(s.stop))) s.stop = shortStop(s.stop); }); J = J.map(shortStop); }
  // a stop as its number, or as its name
  const read = v => { if (Number.isInteger(v)) return v >= 0 && v <= J.length ? v : null; const t = text(v); if (!t) return null; if (/^\d+$/.test(t)) return +t <= J.length ? +t : null; const i = J.findIndex(j => key(j) === key(t)); return i < 0 ? null : i + 1; };
  let stops = shots.map(s => read(s.stop));
  // a shot put on another background keeps the old one's name in "moved": its idea may still speak of that place (asset_reel makeShot says so)
  const was = shots.map(s => s.background), done = () => { p.journey = J; shots.forEach((s, i) => { s.stop = stops[i]; delete s.moved; if (text(was[i]) && was[i] !== s.background) s.moved = was[i]; }); return log; };
  if (!J.some(Boolean)) { J = []; stops = shots.map(() => 0); return done(); }
  // a stop named twice is one stop
  const one = J.map(t => J.findIndex(u => key(u) === key(t)) + 1);
  if (one.some((k, i) => k !== i + 1)) { log.push(`journey: ${[...new Set(J.filter((t, i) => one[i] !== i + 1))].map(t => `"${t}"`).join(', ')} named twice, now one stop`); stops = stops.map(k => (k ? one[k - 1] : k)); }
  // the answer is given where the question was asked
  if (stops[n - 1]) log.push(`shot ${n} (the last) stood at stop ${stops[n - 1]}, now 0`); stops[n - 1] = 0;
  const first = shots[0].background, last = shots[n - 1].background;
  if (first && last !== first) { log.push(`shot ${n} (the last) was on "${last}", now on "${first}", where the question was asked`); shots[n - 1].background = first; }
  if (stops[0] == null) stops[0] = 0;
  const others = k => shots.filter((s, j) => stops[j] === k && !s.chart).map(s => s.background);
  for (let i = 1; i < n - 1; i++) {
    const seen = Math.max(0, ...stops.slice(0, i).filter(k => k > 0)), later = stops.slice(i + 1).some(k => k > 0);
    // a chart after the last step may stand on a ground of its own, outside the way
    if (shots[i].chart && seen && !later && stops[i] && others(stops[i]).length && !J.some((_, k) => others(k + 1).includes(shots[i].background))) { log.push(`shot ${i + 1} (the chart) is on a ground of its own ("${shots[i].background}"), so its stop is 0 (was ${stops[i]})`); stops[i] = 0; continue; }
    if (stops[i]) continue;
    if (!seen || (shots[i].chart && !later)) { stops[i] = 0; continue; }
    // between two stops: a "show" shot opens the next step, every other one belongs to the step before it
    const next = stops.slice(i + 1).find(k => k > 0), to = beats[i] === 'show' && next === seen + 1 ? next : seen;
    log.push(`shot ${i + 1}'s stop was ${shots[i].stop ?? 'missing'} in the middle of the way, now ${to} ("${J[to - 1]}")`); stops[i] = to;
  }
  // a stop no shot happens at
  const used = J.map((t, i) => !!t && stops.includes(i + 1));
  if (used.includes(false)) { const gone = J.filter((t, i) => !used[i] && one[i] === i + 1 && t); if (gone.length) log.push(`journey: no shot happens at ${gone.map(t => `"${t}"`).join(', ')}, taken out`); const to = used.map((u, i) => used.slice(0, i + 1).filter(Boolean).length * (u ? 1 : 0)); stops = stops.map(k => (k ? to[k - 1] : 0)); J = J.filter((_, i) => used[i]); }
  if (J.length < 2) return done(); // one place: no strip, and nothing to keep apart
  // each stop's own background: the one most of its shots use; one two stops share stays with the stop that uses it most, or first
  const count = new Map();
  shots.forEach((s, i) => { const k = stops[i]; if (!k || !s.background || (s.chart && others(k).length)) return; const id = `${k}|${s.background}`, c = count.get(id) || { k, b: s.background, n: 0, i }; c.n++; count.set(id, c); });
  const own = new Map(), taken = new Set();
  for (const c of [...count.values()].sort((a, b) => b.n - a.n || a.i - b.i)) if (!own.has(c.k) && !taken.has(c.b)) { own.set(c.k, c.b); taken.add(c.b); }
  // a stop left without one takes a background that names it, or the only one no shot uses
  const all = (p.style?.backgrounds || []).filter(b => b?.name), free = () => all.filter(b => !taken.has(b.name));
  J.forEach((t, i) => {
    if (own.has(i + 1)) return;
    const stems = (t.toLowerCase().match(/[a-z]{3,}/g) || []).map(w => w.replace(/s$/, '')), says = b => stems.some(w => JSON.stringify(b).toLowerCase().includes(w));
    const idle = free().filter(b => !shots.some(s => s.background === b.name)), b = free().find(says) || (idle.length === 1 ? idle[0] : null);
    if (b) { own.set(i + 1, b.name); taken.add(b.name); }
  });
  shots.forEach((s, i) => { const k = stops[i], b = k && own.get(k); if (b && s.background !== b) { log.push(`shot ${i + 1} is at stop ${k} ("${J[k - 1]}") but was on "${s.background}", now on "${b}"`); s.background = b; } });
  return done();
}

// how near each shot stands
function repairViews(p, beats) {
  const shots = shotsOf(p), log = [], hero = p.assets?.[0]?.id;
  const v = holdViews(shots.map(s => text(s.view).toLowerCase()), beats, { chart: shots.map(s => !!s.chart), hero: shots.map(s => !hero || !Array.isArray(s.uses) || s.uses.includes(hero)),
    say: (i, from, to, why) => log.push(`shot ${i + 1}'s view was ${from ? `"${from}"` : 'missing'}, now "${to}" (${why})`) });
  shots.forEach((s, i) => { s.view = v[i]; });
  return log;
}

// what stays on screen over a cut: nothing that the two shots cannot both show
function repairCarry(p, { beats, lines, checks, labels, small }) {
  const shots = shotsOf(p), log = [], hero = p.assets?.[0];
  const num = v => typeof v === 'number' && Number.isFinite(v), ids = (p.assets || []).map(a => a?.id);
  const size = i => shotChecks(checks, { ...shots[i], beat: beats[i] })['hero width'];
  shots.forEach((s, i) => {
    const next = shots[i + 1]; if (s.carry != null && !Array.isArray(s.carry)) { log.push(`shot ${i + 1}'s "carry" was no list: dropped`); s.carry = []; } if (!Array.isArray(s.carry) || !s.carry.length || !next) return;
    const drop = why => log.push(`shot ${i + 1} carried ${s.carry.map(c => `"${c?.label ?? c?.thing}"`).join(', ')} into shot ${i + 2}, now nothing (${why})`);
    if (s.view && next.view && s.view !== next.view) { drop(`its view is "${s.view}", the next one's "${next.view}"`); s.carry = []; return; }
    s.carry = s.carry.filter(c => {
      // carrying is a nicety: an entry nobody can place is left out, never a reason to send the whole plan back
      if (!obj(c) || !num(c.x) || !num(c.y) || (c.label == null ? !ids.includes(c.thing) || !num(c.scale) || c.scale <= 0 || (c.look != null && !obj(c.look)) : !String(c.label).trim())) { log.push(`shot ${i + 1} carried ${JSON.stringify(c)}, which has no known thing, place or size: dropped`); return false; }
      if (c.alpha != null && !(num(c.alpha) && c.alpha > 0 && c.alpha <= 1)) delete c.alpha;
      if (c?.label != null) { if (!labels || !carryLabelErrors([{ lines: lines[i], carry: [c] }, {}]).length) return true; log.push(`shot ${i + 1} carried the label "${c.label}", which its lines never say: dropped`); return false; }
      if (!hero || c?.thing !== hero.id) return true;
      if (size(i) !== size(i + 1)) { log.push(`shot ${i + 1} carried "${hero.id}" into shot ${i + 2}, which shows it at another size (${size(i)} and ${size(i + 1)} of the frame): dropped`); return false; }
      const lo = small && rangeOf(size(i))?.[0], w = +c.scale * hero.w; if (lo && w > 0 && w < lo * 1080) { log.push(`shot ${i + 1} carried "${hero.id}" only ${Math.round(w)} px wide (at least ${Math.round(lo * 1080)}): dropped`); return false; }
      if (small && carriedHeroErrors({ assets: [hero], shots: [{ chart: s.chart, carry: [c] }, { chart: next.chart }] }, rangeOf(checks['hero width'])).length) { log.push(`shot ${i + 1} carried "${hero.id}" smaller than the hero is ever shown: dropped`); return false; }
      return true;
    });
  });
  return log;
}

// a chart's small slips: an unmarked end, a place off the axis or on top of another, one place too many
// #188: "more carbon dioxide shifts the line right": a line that moves is drawn by the engine (h.chart): the old line stays, the new one slides off it on the word,
// and the dot stays at the first place and drops (or climbs) from one to the other. way and word come from the script's lines, never from the model
const LINE_SHIFT = /\b(?:shift|move|slide|push)(?:s|es|ed|ing)?\b[^.]{0,20}\b(?:line|curve|graph)\b[^.]{0,20}\b(right|left)\b|\b(?:line|curve|graph)\b[^.]{0,25}\b(?:shift|move|slide|push)(?:s|es|ed|ing)?\b[^.]{0,20}\b(right|left)\b/i;
export function chartShift(c, lines) {
  const m = LINE_SHIFT.exec(lines.map(l => (typeof l === 'string' ? l : l?.text || '')).join(' ')), way = m && (m[1] || m[2]).toLowerCase();
  if (!way || !Array.isArray(c.lines) || c.lines.length !== 1 || Array.isArray(c.lines[0]?.points) || !(c.x?.places || []).length) return null;
  return { way, word: way };
}
export function repairCharts(p, lines = []) {
  const log = [];
  (shotsOf(p) || []).forEach((s, i) => {
    const c = s.chart; if (c == null) return; if (!obj(c)) { if (!c) delete s.chart; return; } if (!Object.keys(c).length) { delete s.chart; return; }
    delete c.shift; const sh = chartShift(c, lines[i] || []); if (sh) { c.shift = sh; log.push(`shot ${i + 1}'s chart: its lines say the line moves ${sh.way}, so the engine draws it before and after`); }
    for (const [k, low, high] of [['x', 'LOW', 'HIGH'], ['y', 'NONE', 'ALL']]) if (obj(c[k]) && text(c[k].name)) for (const [end, word] of [['low', low], ['high', high]]) if (!text(c[k][end])) { c[k][end] = word; log.push(`shot ${i + 1}'s chart had no "${end}" end on "${k}", now "${word}"`); }
    if (obj(c.x) && Array.isArray(c.x.places)) {
      const kept = [], was = c.x.places.filter(q => text(q?.name) && Number.isFinite(+q.at));
      for (const q of was) { const at = Math.max(0.1, Math.min(0.9, +q.at)); if (kept.length < 3 && kept.every(o => Math.abs(o.at - at) >= 0.3)) kept.push({ ...q, at }); else log.push(`shot ${i + 1}'s chart: the place "${q.name}" is too near another, taken out`); }
      c.x.places = kept;
    }
    // #155: the dot on the chart is the subject itself (the haemoglobin), not what it carries ("the oxygen"): its legend names the subject
    const sub = text(p?.subject?.name); if (text(c.dot) && sub && sub.split(/\s+/).length <= 2 && sub.length <= 14 && text(c.dot).toLowerCase() !== sub.toLowerCase()) { log.push(`shot ${i + 1}'s chart: the dot's legend was "${c.dot}", now the subject "${sub}"`); c.dot = sub; }
  });
  return log;
}

// #182: a board, tag or label the plan orders in words its shot's lines never say (the shot check refuses them, in "labels: from narration"
// templates). A shortened text is kept only if it still says the same (mendedText: two words or more, half of the original's meaningful words,
// no negation dropped: "GRAB OXYGEN IN LUNGS, RELEASE IT IN ACTIVE TISSUE" keeps "GRAB OXYGEN IN LUNGS"). Otherwise the quoted order becomes
// "a few words this shot's lines say" and the shot writer picks allowed words
function repairBoards(p, lines) {
  const log = [], shots = shotsOf(p).map((s, i) => ({ s, lines: lines[i], carry: s.carry }));
  shots.forEach(({ s }, i) => {
    const said = saidIn(shots, i);
    const fix = (t, field) => (typeof t !== 'string' ? t : t.replace(BOARD_AT, (all, q, text) => {
      if (!unsaidWords(text, said).length) return all;
      const run = mendedText(text, said), why = `shot ${i + 1}'s ${field} orders the text "${text}", which its lines do not all say (${unsaidWords(text, said).join(', ')})`;
      if (run) { log.push(`${why}, now "${run}"`); return all.replace(text, () => run); }
      log.push(`${why}, now "a few words this shot's lines say"`); return `${all.slice(0, all.length - text.length - 2)}a few words this shot's lines say`;
    }));
    s.idea = fix(s.idea, 'idea'); if (obj(s.demo)) for (const k of ['how', 'start', 'end']) s.demo[k] = fix(s.demo[k], `demo ${k}`);
  });
  return log;
}

// #182: in a template with "charts: explained" a shot without a "chart" shows the thing itself: it plans no graph, curve or axes (drawn by
// hand it avoids every chart check: no named axes, a line off the card). What names a graph: graph, chart, a drawn axis or axes (x-axis, axis
// labels, drawn axes), a curve that is a line on a graph ("the oxygen curve", "S-curve", "the curve shifts"). Not: an axis a thing turns on, an
// eye chart, a bend ("the curve of the vessel wall", "an arrow curves"), or a negated mention ("no graph, no axes")
const GRAPHY = /\b(?:graph(?:s|_\w+)?|charts?|[xy][- ]ax[ie]s|axis labels?|axes labels?|(?:drawn|draw|draws|drawing|thin|labell?ed)\s+(?:\w+\s+){0,2}axes|axes\s+(?:drawn|with|labell?ed)|plotted|s-curve|(?:oxygen|dissociation|saturation|binding|completed|whole|full|sigmoid)\s+curve|curve\s+(?:shifts?|sits?|rises?|levels?|moves?))\b/i;
// the broad words, for cleaning what a graph shot says (all forms of curve): "the curve draws itself", "curve shifted"
const BROAD = /\b(?:curv\w*|graph(?:s|_\w+)?|charts?|axes|axis|plotted)\b/i;
const NOT_CHART = /\b(?:eye|seating|flow|org|star|birth|tide|wall) charts?\b/gi, NEGATED = /\b(?:no|not|never|without|nor|neither)\b|n['\u2019]t\b/i;
const sentencesOf = t => String(t ?? '').split(/(?<=[.!?])\s+/).filter(Boolean);
// whether the sentence names the thing re (and not as "no ...")
const names = (q, re) => { const t = q.replace(NOT_CHART, ''), m = re.exec(t); return !!m && !NEGATED.test(t.slice(0, m.index + m[0].length)); };
const graphy = t => sentencesOf(t).some(q => names(q, GRAPHY));
const CALM = { how: 'The thing itself acts out what the lines say.', start: 'The thing itself, before the change the lines describe.', end: 'The thing itself, after the change the lines describe.' };
function repairHandGraphs(p) {
  const log = [], all = shotsOf(p) || [];
  all.forEach((s, i) => {
    if (s.chart || s.plain || String(s.idea).startsWith('Show the thing itself doing')) return;
    if (![s.idea, ...(obj(s.demo) ? [s.demo.how, s.demo.start, s.demo.end] : [])].some(graphy)) return;
    const ordered = i === all.length - 1 ? orderedTexts({ idea: s.idea }).map(o => o.text).filter(t => !/['"]/.test(t) && !BROAD.test(t)).pop() : null;
    // the demo and its "until" part first, so that the idea does not repeat them; then the idea keeps its sentences that name no graph
    if (obj(s.demo)) for (const k of Object.keys(CALM)) if (BROAD.test(String(s.demo[k] ?? ''))) s.demo[k] = CALM[k];
    const rest = sentencesOf(s.idea).filter(q => !names(q, BROAD));
    plainShot(s);
    if (rest.length) s.idea = `${rest.join(' ')} Pictures of the thing only: no graph, curve or drawn axes.`;
    // the answer shot keeps its closing board even when its sentence named the graph (the text is mended with the other ordered texts)
    if (ordered && !s.idea.includes(ordered)) s.idea += ` End on a paper board reading '${ordered}'.`;
    log.push(`shot ${i + 1} has no "chart" but plans a graph or curve, so it shows the thing itself instead`);
  });
  return log;
}

// repair the plan in place; story: the script's shots (beat, lines); on: which of the template's checks apply; checks: the checks
// themselves. Returns what was changed, one line each
export function repairPlan(p, story, { journey = false, charts = false, view = false, labels = false, checks = {}, ink = false, host = false } = {}) {
  if (!shotsOf(p) || p.shots.length !== story.length) return [];
  const beats = beatsOf(story), lines = story.map(s => s.lines || []);
  return [...repairForm(p, { host }), ...(ink ? repairKinds(p) : []), ...(journey || charts ? repairPalette(p) : []), ...(charts ? [...repairCharts(p, lines), ...repairHandGraphs(p)] : []), ...(journey ? [...fillWay(p, story), ...repairJourney(p, beats)] : []), ...(view ? repairViews(p, beats) : []),
    ...(journey || view ? repairCarry(p, { beats, lines, checks, labels, small: journey }) : []), ...(labels ? repairBoards(p, lines) : [])];
}

// a shot whose chart is taken out shows the thing itself instead
// what a plain shot's script lines say about the graph is not told to the shot writer (asset_reel mergePlan): its cue, see and point
export const plainStory = s => ({ ...(s.cue?.show && BROAD.test(s.cue.show) ? { cue: { ...s.cue, show: CALM.how } } : {}), ...(s.see && BROAD.test(s.see) ? { see: 'The thing itself, doing what the lines say.' } : {}), ...(s.point && BROAD.test(s.point) ? { point: 'The thing itself shows what the lines say.' } : {}) });
export function plainShot(s) { s.plain = true; delete s.chart; s.idea = `Show the thing itself doing what the lines say${s.demo?.end && !BROAD.test(s.demo.end) ? `, until: ${s.demo.end.replace(/[.\s]+$/, '')}` : ''}. Pictures of the thing only: no graph, curve or drawn axes.`; }
// the last word on a plan whose only problems are the way, a chart or a view, after they were asked for once: a way that does not hold goes
// without its strip; a chart whose words the Reel does not say keeps them; a chart that cannot be drawn, or one too many, is taken out;
// the views are set to ones that hold, and nothing is carried over a cut between two sizes. story, checks, labels: as for repairPlan
export function settlePlan(p, { journey = false, charts = false, said = [], facts = [], max = 2, view = false, story = [], checks = {}, labels = false } = {}) {
  const log = [], shots = shotsOf(p); if (!shots) return log;
  if (journey) { const E = journeyErrors(p, said); if (E.length) { log.push(`the way does not hold (${E[0]}), so this Reel has no strip`); p.journey = []; shots.forEach(s => { s.stop = 0; }); } }
  if (charts) {
    let n = 0;
    const plain = (s, i, why) => { plainShot(s); log.push(`shot ${i + 1}: ${why}, so the thing itself is shown`); };
    shots.forEach((s, i) => {
      // #176: a bad text of the simple form, or a place that only repeats an axis end, costs only that: the chart goes on without it
      const c = s.chart; if (c && typeof c === 'object') {
        const nw = t => String(t ?? '').split(/\s+/).filter(Boolean).length, one = String(c.means ?? '').trim();
        if (c.means != null && (!one || nw(one) > 12)) { delete c.means; log.push(`shot ${i + 1}: the chart's "means" was not one sentence of at most 12 words, so it is left out`); }
        if (c.marks != null && (!Array.isArray(c.marks) || c.marks.length !== 2 || c.marks.some(m => !String(m ?? '').trim() || nw(m) > 5))) { delete c.marks; log.push(`shot ${i + 1}: the chart's "marks" were not two labels of at most 5 words, so they are left out`); }
        const ends = ['low', 'high'].map(e => String(c.x?.[e] ?? '').trim().toLowerCase()).filter(Boolean);
        if (Array.isArray(c.x?.places) && c.x.places.some(q => ends.includes(String(q?.name ?? '').trim().toLowerCase()))) { delete c.x.places; delete c.dot; log.push(`shot ${i + 1}: a place of the chart only repeated an end of the bottom axis, so the places and the dot are left out (the chart is shown without them)`); }
      }
      const E = chartErrors([s], { lines: said, facts, max: 1 }); if (s.chart && n >= max) { plain(s, i, 'one chart too many'); return; }
      if (E.some(e => !/ uses the words? /.test(e))) plain(s, i, `its chart cannot be drawn (${E.find(e => !/ uses the words? /.test(e))})`); else if (s.chart) n++;
    });
  }
  if (view && story.length === shots.length) {
    const beats = beatsOf(story); log.push(...repairViews(p, beats), ...repairCarry(p, { beats, lines: story.map(s => s.lines || []), checks, labels, small: journey }));
    for (const e of viewErrors(p)) log.push(`kept as it is: ${e}`);
  }
  return log;
}
