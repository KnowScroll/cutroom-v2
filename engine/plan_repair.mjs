// cutroom-v2 #141: a storyboard is repaired in code before it is judged. Run 20261213-180619 paid for a script and four plans and then
// died, because one shot stood on another stop's background and the model gave the same answer again. A check may end a paid run only for
// something code cannot repair and that would make the Reel unusable. Only templates with "journey: strip", "charts: explained" or
// "close hero width" in their checks come here (asset_reel.mjs productionPlan). Every change is said in one line for the log.
import { carryLabelErrors, chartErrors, journeyErrors, roleErrors, shotChecks } from './plan_checks.mjs';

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
  if (view && none('view')) E.push(`no shot has a "view". Add to the shots: ${list((s, i) => `"view": "${viewOf(String(story[i].beat || '').toLowerCase())}"`)}`);
  const pic = story.findIndex(s => String(s.beat || '').toLowerCase() === 'picture'); if (charts && pic >= 0 && !shots[pic].chart) E.push(`shot ${pic + 1} is the "picture" beat and has no "chart": add one as in the example JSON, with names the script says`);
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
  const way = journey && storyWay(story), beat = s => String(s.beat || '').toLowerCase();
  return `\n\nALREADY SETTLED BY THE SCRIPT: copy these fields into your JSON, then fill in the rest.${way ? `\n"journey": ${JSON.stringify(way.journey)}` : ''}\n${story.map((s, i) => `shot ${i + 1}: ${[way && `"stop": ${way.stops[i]}`, view && `"view": "${viewOf(beat(s))}"`, charts && (beat(s) === 'picture' ? '"chart": {this shot needs one, as in the example JSON}' : '"chart": null')].filter(Boolean).join(', ')}`).join('\n')}`;
}

// a molecule or a kettle called a "character" is given body poses and judged by its face (run 20261213-183155): a thing is a "prop"
const LIVING = /\b(person|people|man|woman|boy|girl|child|runner|walker|athlete|swimmer|cyclist|driver|doctor|nurse|patient|cook|baker|worker|farmer|figure|human|viewer|animal|dog|cat|bird|fish|horse|insect|bee)\b/i;
const repairKinds = p => (Array.isArray(p.assets) ? p.assets : []).filter(a => a?.kind === 'character' && !LIVING.test(`${String(a.id).replace(/_/g, ' ')} ${String(a.description || '').split(/[.:]/)[0]}`)).map(a => { a.kind = 'prop'; return `asset "${a.id}" was a "character" but is no person or animal, now a "prop"`; });

// the way: each shot's stop, and each stop's background
function repairJourney(p, beats) {
  const shots = shotsOf(p), log = [], n = shots.length;
  let J = (Array.isArray(p.journey) ? p.journey : []).map(t => text(obj(t) ? t.name ?? t.label : t)); const key = t => t.toUpperCase();
  const long = J.filter(t => t !== shortStop(t)); if (long.length) { log.push(`journey: ${long.map(t => `"${t}" is too long for the strip, now "${shortStop(t)}"`).join(', ')}`); shots.forEach(s => { if (typeof s.stop === 'string' && J.includes(text(s.stop))) s.stop = shortStop(s.stop); }); J = J.map(shortStop); }
  // a stop as its number, or as its name
  const read = v => { if (Number.isInteger(v)) return v >= 0 && v <= J.length ? v : null; const t = text(v); if (!t) return null; if (/^\d+$/.test(t)) return +t <= J.length ? +t : null; const i = J.findIndex(j => key(j) === key(t)); return i < 0 ? null : i + 1; };
  let stops = shots.map(s => read(s.stop));
  const done = () => { p.journey = J; shots.forEach((s, i) => { s.stop = stops[i]; }); return log; };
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
const VIEWS = ['wide', 'middle', 'close'];
function repairViews(p, beats) {
  const shots = shotsOf(p), log = [], hero = p.assets?.[0]?.id, has = s => !hero || !Array.isArray(s.uses) || s.uses.includes(hero);
  const set = (i, v, why) => { log.push(`shot ${i + 1}'s view was ${shots[i].view ? `"${shots[i].view}"` : 'missing'}, now "${v}" (${why})`); shots[i].view = v; };
  shots.forEach((s, i) => {
    const v = text(s.view).toLowerCase(); if (VIEWS.includes(v)) s.view = v;
    else set(i, viewOf(beats[i]), 'one of wide, middle, close');
    if (s.chart && s.view === 'close') set(i, 'wide', 'it has a chart');
  });
  if (shots.length > 4 && !shots.some(s => s.view === 'close')) { const i = shots.findIndex((s, j) => beats[j] === 'why' && !s.chart && has(s)); if (i >= 0) set(i, 'close', 'no shot was close, and this one says why'); }
  for (let i = 2; i < shots.length; i++) {
    const three = [shots[i - 2], shots[i - 1], shots[i]]; if (!three.every(has) || !three.every(s => s.view === three[0].view)) continue;
    const j = shots[i - 1].chart ? i : i - 1; set(j, shots[j].view === 'middle' ? 'wide' : 'middle', 'three alike in a row');
  }
  return log;
}

// what stays on screen over a cut: nothing that the two shots cannot both show
function repairCarry(p, { beats, lines, checks, labels, small }) {
  const shots = shotsOf(p), log = [], hero = p.assets?.[0];
  const size = i => shotChecks(checks, { ...shots[i], beat: beats[i] })['hero width'];
  shots.forEach((s, i) => {
    const next = shots[i + 1]; if (!Array.isArray(s.carry) || !s.carry.length || !next) return;
    const drop = why => log.push(`shot ${i + 1} carried ${s.carry.map(c => `"${c?.label ?? c?.thing}"`).join(', ')} into shot ${i + 2}, now nothing (${why})`);
    if (s.view && next.view && s.view !== next.view) { drop(`its view is "${s.view}", the next one's "${next.view}"`); s.carry = []; return; }
    s.carry = s.carry.filter(c => {
      if (c?.label != null) { if (!labels || !carryLabelErrors([{ lines: lines[i], carry: [c] }, {}]).length) return true; log.push(`shot ${i + 1} carried the label "${c.label}", which its lines never say: dropped`); return false; }
      if (!hero || c?.thing !== hero.id) return true;
      if (size(i) !== size(i + 1)) { log.push(`shot ${i + 1} carried "${hero.id}" into shot ${i + 2}, which shows it at another size (${size(i)} and ${size(i + 1)} of the frame): dropped`); return false; }
      const lo = small && rangeOf(size(i))?.[0], w = +c.scale * hero.w; if (lo && w > 0 && w < lo * 1080) { log.push(`shot ${i + 1} carried "${hero.id}" only ${Math.round(w)} px wide (at least ${Math.round(lo * 1080)}): dropped`); return false; }
      return true;
    });
  });
  return log;
}

// a chart's small slips: an unmarked end, a place off the axis or on top of another, one place too many
function repairCharts(p) {
  const log = [];
  (shotsOf(p) || []).forEach((s, i) => {
    const c = s.chart; if (c == null) return; if (!obj(c)) { if (!c) delete s.chart; return; } if (!Object.keys(c).length) { delete s.chart; return; }
    for (const [k, low, high] of [['x', 'LOW', 'HIGH'], ['y', 'NONE', 'ALL']]) if (obj(c[k]) && text(c[k].name)) for (const [end, word] of [['low', low], ['high', high]]) if (!text(c[k][end])) { c[k][end] = word; log.push(`shot ${i + 1}'s chart had no "${end}" end on "${k}", now "${word}"`); }
    if (obj(c.x) && Array.isArray(c.x.places)) {
      const kept = [], was = c.x.places.filter(q => text(q?.name) && Number.isFinite(+q.at));
      for (const q of was) { const at = Math.max(0.1, Math.min(0.9, +q.at)); if (kept.length < 3 && kept.every(o => Math.abs(o.at - at) >= 0.3)) kept.push({ ...q, at }); else log.push(`shot ${i + 1}'s chart: the place "${q.name}" is too near another, taken out`); }
      c.x.places = kept;
    }
  });
  return log;
}

// repair the plan in place; story: the script's shots (beat, lines); on: which of the template's checks apply; checks: the checks
// themselves. Returns what was changed, one line each
export function repairPlan(p, story, { journey = false, charts = false, view = false, labels = false, checks = {}, ink = false } = {}) {
  if (!shotsOf(p) || p.shots.length !== story.length) return [];
  const beats = story.map(s => String(s.beat || '').toLowerCase()), lines = story.map(s => s.lines || []);
  return [...(ink ? repairKinds(p) : []), ...(journey || charts ? repairPalette(p) : []), ...(charts ? repairCharts(p) : []), ...(journey ? [...fillWay(p, story), ...repairJourney(p, beats)] : []), ...(view ? repairViews(p, beats) : []),
    ...(journey || view ? repairCarry(p, { beats, lines, checks, labels, small: journey }) : [])];
}

// the last word on a plan whose only problems are the way or a chart, after they were asked for once: a way that does not hold goes
// without its strip; a chart whose words the Reel does not say keeps them; a chart that cannot be drawn, or one too many, is taken out
export function settlePlan(p, { journey = false, charts = false, said = [], facts = [], max = 2 } = {}) {
  const log = [], shots = shotsOf(p); if (!shots) return log;
  if (journey) { const E = journeyErrors(p, said); if (E.length) { log.push(`the way does not hold (${E[0]}), so this Reel has no strip`); p.journey = []; shots.forEach(s => { s.stop = 0; }); } }
  if (charts) {
    let n = 0;
    const plain = (s, i, why) => { delete s.chart; s.idea = `Show the thing itself doing what the lines say${s.demo?.end ? `, until: ${s.demo.end}` : ''}. Pictures of the thing only, no drawn axes.`; log.push(`shot ${i + 1}: ${why}, so the thing itself is shown`); };
    shots.forEach((s, i) => {
      const E = chartErrors([s], { lines: said, facts, max: 1 }); if (s.chart && n >= max) { plain(s, i, 'one chart too many'); return; }
      if (E.some(e => !/ uses the words? /.test(e))) plain(s, i, `its chart cannot be drawn (${E.find(e => !/ uses the words? /.test(e))})`); else if (s.chart) n++;
    });
  }
  return log;
}
