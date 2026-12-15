// fastreel plan checks (asset_reel.mjs productionPlan): the hero asset is the brief's subject, and every place a globe or map shot
// names is a real place with its real coordinates (Wikipedia). Plain functions, so test/ can call them on recorded responses.
import { log } from './lib.mjs';
import { STOP, numWords, requestOf } from './writer.mjs';

// ---------- subject: the hero asset draws the brief's subject (findings §A: an Earth globe stood in for Venus and every check passed) ----------
const toks = s => String(s || '').toLowerCase().match(/[a-z0-9]+/g) || [];
// two letters count ("AI", "UK", "Io"); one word matches its plural ("cat", "cats"; "body", "bodies") and longer forms of it
const content = s => toks(s).filter(w => w.length > 1 && !STOP.has(w));
const one = w => w.replace(/ies$/, 'y').replace(/(s|x|z|ch|sh)es$/, '$1').replace(/([^s])s$/, '$1');
const near = (w, n) => { let k = 0; while (k < w.length && k < n.length && w[k] === n[k]) k++; return w === n || one(w) === one(n) || (k >= 4 && k >= 0.7 * Math.min(w.length, n.length)); };
const unsaid = (ws, text) => { const t = toks(text); return ws.filter(w => !t.some(n => near(w, n))); };
// the words the request capitalises ("Moon", "Norway", "Venus", "AI"): things, places, bodies and people. A sentence's first word
// counts too ("Venus spins slower than Earth."), so a subject is never checked on fewer words than its names ("How", "Why" are stop words)
const namesIn = text => (String(text).match(/\b[A-Z][A-Za-z0-9]*/g) || []).flatMap(content);
const THING = 'the thing, place, body or person the reel shows (for an action or event, its main thing: the one who acts or the place it goes to, never the action)';
// p: the plan as M3 wrote it, with "subject": {"name", "asset"}; d3: a 3D reel (its host may come first, so the subject need not)
// The subject's main thing is the names among its words ("walk to the Moon": Moon; "Norway leaving Sweden": Norway, Sweden), or
// all its words when it holds none of the request's names; the hero must name that thing (QC3: "moon" was rejected for never
// naming "walk", and the hero became a composite "walk_to_the_moon" with no Moon in the hook)
// supplied: the caller's facts [{id, text}] with research off. Their words may name the subject too ("Hertzsprung–Russell diagram"
// for a brief about "the chart's bands"); the capitalised names are still the brief's, and the hero must still name the thing.
// null or empty: only the brief's words count
export function subjectErrors(p, brief, { d3 = false, supplied = null } = {}) {
  const sub = p?.subject, assets = Array.isArray(p?.assets) ? p.assets : [], ids = assets.map(a => a?.id);
  if (!sub || typeof sub !== 'object' || !String(sub.name || '').trim() || !sub.asset) return [`state the brief's subject: "subject": {"name": "<${THING}, in the brief's own words>", "asset": "<the id of the asset that draws it>"}`];
  const name = String(sub.name).trim(), ws = content(name), E = [];
  if (!ws.length) return [`"subject" "name" must name the brief's subject in its own words (one to four words: ${THING}), not "${name}"`];
  const names = namesIn(requestOf(brief)), things = ws.filter(w => names.some(n => near(w, n))), main = things.length ? things : ws;
  const facts = Array.isArray(supplied) && supplied.length ? supplied.map(f => f?.text).join('\n') : '';
  const notInBrief = unsaid(main, `${requestOf(brief)}\n${facts}`);
  if (notInBrief.length) E.push(`the subject "${name}" is not the brief's subject: the brief ${facts ? 'and the supplied facts never say' : 'never says'} ${notInBrief.map(w => `"${w}"`).join(', ')}. Name ${THING}, in ${facts ? 'the words of the brief or the supplied facts' : "the brief's own words"}`);
  const a = assets.find(x => x?.id === sub.asset);
  if (!a) return [...E, `"subject" "asset" "${sub.asset}" is not one of the assets (${ids.join(', ')}): name the asset that draws the subject`];
  // what the asset says it is: its id, description, params and states, and the cast ids it shows
  const cast = Object.entries(p.cast || {}).filter(([, c]) => c?.asset === a.id).map(([k]) => k);
  const missing = unsaid(main, `${String(a.id).replace(/[_-]+/g, ' ')} ${a.description || ''} ${JSON.stringify(a.params || [])} ${JSON.stringify(a.states || [])} ${cast.join(' ')}`);
  if (missing.length) E.push(`the brief's subject is "${name}", but the asset "${a.id}" that should draw it never names ${missing.map(w => `"${w}"`).join(', ')} (its id and description describe something else): the hero draws the subject itself, never a stand-in (a reel about a planet draws that planet, not Earth) and never a scene of an action or event (a walk to a place draws that place; a country that acts draws that country). The subject is ${THING}; make the hero that very thing, described as it really looks; a place is drawn by the scenery it lies in (a globe, a map), whose description names it`);
  if (!d3 && ids[0] !== a.id) E.push(`the subject's asset "${a.id}" must be the hero, FIRST in "assets" (the shots treat the first asset as the subject); it is listed after ${ids.slice(0, ids.indexOf(a.id)).map(x => `"${x}"`).join(', ')}`);
  return E;
}

// ---------- places (template check "places: wikipedia"): real coordinates and distances for globe and map reels ----------
// M3 misremembers coordinates (it put Dubai at 51.5 E, which is Doha) and distances. Every MARKER, LINE end and RING centre in the
// shot ideas ("MARKER at Name [lon, lat]") is looked up on Wikipedia, and a LINE's km counter is compared with the great-circle distance.
// A page's Earth coordinates, primary first: a page with no primary point can still list the place among its others ("Point Nemo"
// redirects to "Pole of inaccessibility", whose 71 points include the oceanic pole). null: the lookup failed (no network)
const PLACES = {};
async function wikiCoords(name) {
  if (name in PLACES) return PLACES[name];
  let c = null;
  try {
    const r = await fetch(`https://en.wikipedia.org/w/api.php?action=query&prop=coordinates&coprimary=all&colimit=max&redirects=1&format=json&titles=${encodeURIComponent(name)}`, { headers: { 'User-Agent': 'fastreel-reference/1.0' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const page = Object.values((await r.json()).query?.pages || {})[0]; if (!page) throw new Error('no page in the answer');
    const pts = (page.coordinates || []).filter(k => (k.globe || 'earth') === 'earth').sort((a, b) => (b.primary !== undefined) - (a.primary !== undefined));
    c = { title: page.title, missing: page.missing !== undefined || page.invalid !== undefined, primary: pts[0]?.primary !== undefined, pts: pts.map(k => [k.lon, k.lat]), globes: [...new Set((page.coordinates || []).map(k => k.globe).filter(g => g && g !== 'earth'))] };
  } catch (e) { log(`places: "${name}" not looked up (${String(e.message).slice(0, 80)})`); }
  return (PLACES[name] = c);
}
const gcKm = (lo1, la1, lo2, la2, R = 6371) => { const d = Math.PI / 180, a = Math.sin((la2 - la1) * d / 2) ** 2 + Math.cos(la1 * d) * Math.cos(la2 * d) * Math.sin((lo2 - lo1) * d / 2) ** 2; return 2 * R * Math.asin(Math.min(1, Math.sqrt(a))); };
// the body a shot's places lie on: globe-zoom starts an idea on another body with "BODY: Name, radius R km" (the Earth without one);
// an orbit view ("CAMERA: ORBIT of X around Y") shows bodies on their paths, no places on a surface. null: the Earth
const bodyOf = idea => { const m = idea.match(/\bBODY:\s*([^,.;\n]+?)\s*(?:,\s*radius\s+([\d,]+(?:\.\d+)?)\s*km\b|[.;\n]|$)/i), name = m ? m[1].trim() : null;
  if (name && !/^(the\s+)?earth$/i.test(name)) return { name, r: m[2] ? +m[2].replace(/,/g, '') : null };
  return /\bCAMERA:\s*ORBIT\b/i.test(idea) ? { name: 'an orbit view', r: null } : null; };
const placeName = s => { let n = String(s).replace(/^(the)\s+/i, '').replace(/[“”"']/g, '').trim(); if (n === n.toUpperCase()) n = n.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()); return n; };
// p: the merged plan (its shots' ideas). A point the plan pins (MARKER, LINE end, RING centre) must be a place Wikipedia locates on
// Earth: a body in space (Venus at [0, 0] on Earth's globe) or a made-up name is a plan error. A camera move's "to Name" and a LABEL
// may name an area Wikipedia gives no point for (Africa, a sea, a current), so they are checked only when it does
export async function placeErrors(p) {
  const E = [], NUM = '(-?\\d+(?:\\.\\d+)?)', PT = `\\[\\s*${NUM}\\s*,\\s*${NUM}\\s*\\]`, NAME = '([^\\[\\];:"]{2,40}?)';
  // named points: "MARKER at Name [lon, lat]", "around Name [..]", "LINE from Name [..] to Name [..]", and LABEL "NAME" at [lon, lat]
  const AT = new RegExp(`(MARKER at|around|LINE from|to)\\s+${NAME}\\s*${PT}`, 'g'), LAB = new RegExp(`LABEL\\s+"([^"]{2,40})"\\s+at\\s+(?:[^\\[\\];:"]{0,40}?)${PT}`, 'g');
  const LINE = new RegExp(`LINE from\\s+(?:${NAME}\\s*)?${PT}\\s*to\\s+(?:${NAME}\\s*)?${PT}`, 'g');
  const fmt = n => (Math.round(n * 10) / 10).toFixed(1), key = (lon, lat) => `${+lon},${+lat}`, atPoint = {}, reported = new Set();
  const check = async (i, raw, lon, lat, tol, pinned) => {
    const name = placeName(raw); if (/^(lon|lat|longitude|latitude|\d)/i.test(name)) return;
    const w = await wikiCoords(name); if (!w) return;
    if (!w.pts.length) { if (pinned && !reported.has(`none:${name}`)) { reported.add(`none:${name}`); E.push(`shot ${i + 1}: "${name}" cannot be located: ${w.missing ? `Wikipedia has no article "${name}"` : `Wikipedia "${w.title}" gives no coordinates on Earth`}. A MARKER, LINE end or RING centre is a real place on Earth, named by its Wikipedia title (a city, an island, a mountain, a point at sea) with its real coordinates; a body in space or a thing that is not a place is never a point on the Earth: draw a body as itself (a shot on another body starts its idea with "BODY: Name, radius R km"), or leave it out${w.globes.length ? ` (Wikipedia places "${w.title}" on ${w.globes.join(', ')})` : ''}`); } return; }
    // a page's other points are places it mentions ("Soviet Union" lists only Moscow): good enough for a pinned point, not for a label
    if (!w.primary && !pinned) return;
    const [lo, la] = w.primary ? w.pts[0] : w.pts.reduce((b, q) => (gcKm(lon, lat, q[0], q[1]) < gcKm(lon, lat, b[0], b[1]) ? q : b));
    atPoint[`${name}|${key(lon, lat)}`] = atPoint[key(lon, lat)] = { lon: lo, lat: la, title: w.title, name };
    const off = gcKm(lon, lat, lo, la);
    if (off > tol && !reported.has(name + key(lon, lat))) { reported.add(name + key(lon, lat)); E.push(`shot ${i + 1}: "${name}" is at [${fmt(lo)}, ${fmt(la)}] (longitude, latitude; Wikipedia "${w.title}"), not [${lon}, ${lat}] (${Math.round(off)} km off). Use the real coordinates everywhere: overlays, cameras, counters and lines`); }
  };
  for (const [i, s] of p.shots.entries()) {
    const idea = String(s.idea || ''), body = bodyOf(idea);
    // places on another body are not Earth places: Wikipedia's coordinates are the Earth's (and a body's own page has none)
    if (body) { if ([...idea.matchAll(AT), ...idea.matchAll(LAB)].length) log(`places: shot ${i + 1} is on ${body.name}, not the Earth: its places are not looked up`); continue; }
    // pinned: a MARKER, a LINE's start, a RING's centre ("around" in prose, "spins around the globe to X [..]", is not one)
    for (const m of idea.matchAll(AT)) await check(i, m[2], +m[3], +m[4], 80, m[1] === 'MARKER at' || m[1] === 'LINE from' || (m[1] === 'around' && /\bRING\b(?:[^.;[\]]|\.(?=\d))*$/.test(idea.slice(0, m.index))));
    for (const m of idea.matchAll(LINE)) for (const [n, lon, lat] of [[m[1], m[2], m[3]], [m[4], m[5], m[6]]]) if (n) await check(i, n, +lon, +lat, 80, true);
    for (const m of idea.matchAll(LAB)) await check(i, m[1], +m[2], +m[3], 250, false); // a label may sit beside its place
  }
  for (const [i, s] of p.shots.entries()) { // a LINE's km counter against the great-circle distance between its (real) ends
    const idea = String(s.idea || ''), body = bodyOf(idea), R = body ? body.r : 6371, raw = (n, lon, lat) => ({ lon: +lon, lat: +lat, name: n ? placeName(n) : `[${lon}, ${lat}]` });
    // on another body: its ends as the plan gives them, on its radius; without a radius on the BODY line the km is not checked
    if (body && !R) { if ([...idea.matchAll(LINE)].length) log(`places: shot ${i + 1} is on ${body.name} with no radius on its BODY line: its LINE km is not checked`); continue; }
    for (const m of idea.matchAll(LINE)) {
      const end = (n, lon, lat) => (body ? null : (n && atPoint[`${placeName(n)}|${key(lon, lat)}`]) || atPoint[key(lon, lat)]) || raw(n, lon, lat);
      const a = end(m[1], m[2], m[3]), b = end(m[4], m[5], m[6]), km = gcKm(a.lon, a.lat, b.lon, b.lat, R), c = idea.match(/COUNTER\s+[a-z ]*?\s*([\d][\d,]*(?:\.\d+)?)\s*KM\b/i);
      if (c && km > 1) { const said = +c[1].replace(/,/g, ''); if (Math.abs(said - km) / km > 0.03) E.push(`shot ${i + 1}: the great-circle distance from ${a.name || a.title} to ${b.name || b.title} is ${Math.round(km).toLocaleString('en-US')} km, but its counter says ${c[1]} KM. Use ${Math.round(km).toLocaleString('en-US')} KM on the counter and "${numWords(Math.round(km)) || 'that number'}" kilometres in the line`); }
    }
  }
  return E;
}

// ---------- poses: the poses step may add and merge poses, but never drop one the plan already promised (#110) ----------
// Job 4 (mirror-parable): the plan gave the figure stand, reach, look and step and carried reach and look across the cuts; the poses
// reply listed one pose and replaced them, so shots 1-3 either crashed ("no pose reach") or failed their carry.
// the pose names a character must keep: its plan's "pose" param values and the poses its shots carry across a cut (carry look.pose)
export function requiredPoses(plan, asset) {
  const names = [];
  const add = n => { if (typeof n === 'string' && /^[a-z][a-z0-9_]*$/.test(n) && !names.includes(n)) names.push(n); };
  // carried poses first: they are the ones a shot fails without, and the drawing draws the first poses first
  for (const n of carriedPoses(plan, asset)) add(n);
  for (const p of asset.params || []) if (p?.name === 'pose') poseValues(p.allowedValues).forEach(add);
  return names;
}
// the pose names a pose param's allowedValues lists, in the formats planners write: "stand, reach", "Allowed poses: stand, reach, look, or step.", "One of a, b or c"
export function poseValues(allowed) {
  return String(allowed || '').replace(/^[^:]*:/, '').replace(/\bone of\b/gi, '').split(/[,;|]|\bor\b|\band\b/).map(s => s.trim().replace(/[.!]+$/, '').trim()).filter(Boolean);
}
// the poses the plan's shots carry across a cut for this asset, in shot order
export function carriedPoses(plan, asset) {
  const names = [];
  for (const s of plan.shots || []) for (const c of s.carry || []) if (c?.thing === asset.id && typeof c.look?.pose === 'string' && !names.includes(c.look.pose)) names.push(c.look.pose);
  return names;
}
// an accepted reply's poses with the carried ones first, so a drawing that keeps only its first poses still has them
export function carriedFirst(plan, asset, poses) {
  const carried = carriedPoses(plan, asset);
  const rank = p => { const i = carried.indexOf(p.name); return i < 0 ? carried.length : i; };
  return [...(poses || [])].map((p, i) => [p, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([p]) => p);
}
// one message per required pose the reply leaves out (empty: nothing dropped)
export function droppedPoseErrors(id, required, poses) {
  const have = new Set((poses || []).map(p => p?.name));
  const gone = required.filter(n => !have.has(n));
  return gone.length ? [`"${id}" drops the pose${gone.length > 1 ? 's' : ''} ${gone.map(n => `"${n}"`).join(', ')} that the plan's shots need; keep every pose in "must_keep_poses" (you may add poses, and merge only the others)`] : [];
}
// the reply's poses with every required pose back in: its own entry when it has one, else one made from the plan (its look is the
// character's description plus the pose's name, the shots are the ones that carry it); required poses first, then the reply's others
export function keepRequiredPoses(plan, asset, required, poses) {
  const have = new Map((poses || []).map(p => [p.name, p]));
  const shotsOf = n => (plan.shots || []).flatMap((s, i) => (s.carry || []).some(c => c?.thing === asset.id && c.look?.pose === n) ? [i + 1] : []);
  const kept = required.map(n => have.get(n) || { name: n, look: `${asset.description || asset.id} In its "${n}" pose.`, shots: shotsOf(n) });
  const others = (poses || []).filter(p => !required.includes(p.name));
  return [...kept, ...others.slice(0, Math.max(0, 6 - kept.length))];
}
// what the shot before shows at the cut, for the next shot's coder when the shot before carries something into it (a shot is coded
// apart and saw only its own storyboard, so a value the shot before drew was invented again: job 3, shot 7). Its planned last frame;
// when that has no number, the sentences of its storyboard that have one. Cut at a sentence end, "…" marks the cut. The reference
// and this shot's own notes win over it.
export function previousShotShows(prev) {
  if (!prev?.carry?.length) return '';
  const last = typeof prev.demo?.end === 'string' ? prev.demo.end.trim().replace(/[.\s]+$/, '') : '';
  const idea = typeof prev.idea === 'string' ? prev.idea.trim() : '';
  // sentences end at '.' or ';' followed by a space (a decimal point is not an end); a sentence counts only for a value it shows,
  // not for a line index or a time ("(line 1)", "1.5 s", "0.4-second")
  const shows = x => /\d/.test(x.replace(/\(?line \d+\)?/gi, '').replace(/\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?\s*(?:-\s*)?(?:s|sec|secs|second|seconds)\b/gi, ''));
  const withNumbers = !/\d/.test(last) ? idea.split(/(?<=[.;])\s+/).map(x => x.trim()).filter(shows).join(' ') : '';
  let text = [last, withNumbers].filter(Boolean).join('. ');
  if (!text) text = idea;
  if (!text) return '';
  if (text.length > 600) { const cut = text.slice(0, 600), end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; ')); text = `${end > 100 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '')} …`; }
  return `What the shot before planned to show at the cut ("…" marks where this was cut short): ${text.replace(/[.\s]+$/, '')}. Match its words and numbers where this shot shows the same thing, unless the reference or this shot's own notes say otherwise`;
}

// ---------- carried labels must be said (job 5: shot 3 carried "SMALL CASE", no line says it, so no drawing could pass) ----------
// The stage's "labels: from narration" rule (stage_asset.html validateShot) at plan time: every word of a label is a step or number word, or
// one this shot's lines (or a label carried in from the shot before, said there) say. The same word match, so the plan and the shot checks agree.
const LABEL_OK = /^(step|steps|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|left|right|upper|lower|top|bottom|front|back|and|the|per|mph|kph|rpm|psi)$/;
const labelNear = (w, n) => { let k = 0; while (k < w.length && k < n.length && w[k] === n[k]) k++; return w === n || (k >= 4 && k >= 0.7 * Math.min(w.length, n.length)); };
const labelWords = s => String(s).toLowerCase().match(/[a-z]+/g) || [];
const carriedLabels = shot => (Array.isArray(shot?.carry) ? shot.carry : []).filter(c => c && c.label != null).map(c => String(c.label));
// the labels carried out of shot i (0-based) whose words its lines (and the labels carried in) never say
export function unsaidCarryLabels(shots, i) {
  const s = shots[i]; if (!s) return [];
  const said = [...(s.lines || []).map(l => l.text), ...carriedLabels(shots[i - 1])].flatMap(labelWords);
  return carriedLabels(s).filter(label => unsaidWords(label, said).length);
}
export const unsaidWords = (label, said) => labelWords(label).filter(w => w.length > 2 && !LABEL_OK.test(w) && !said.some(n => labelNear(w, n)));

// ---------- a board or tag the plan orders must be said too (#182: shot 9's idea asked for a board "...RELEASE IT..." its lines never say) ----------
// The plan's text where it orders text on screen: a quoted text after "board", "tag", "label" ... and "reads", "says", "changes to" ...
// (the idea, and the demo's sentences). The shot check judges what is drawn with the very same words (unsaidWords above), so the plan
// is refused or mended before any drawing, not after eight refused attempts at the shot.
export const BOARD_AT = /\b(?:boards?|tags?|labels?|banners?|signs?|cards?|captions?|strips?)\b[^'"\u2018\u201c.]{0,60}?\b(?:reads?|reading|says?|saying|states?|stating|shows?|showing|spells?|labell?ed|changes? to)\s*:?\s*(['"\u2018\u201c])((?:(?!\1)[^'"\u2019\u201d]|'(?=[a-z]))+)['"\u2019\u201d]/gi;
const BOARD_FIELDS = s => [['idea', s?.idea], ['see', s?.see], ['demo how', s?.demo?.how], ['demo start', s?.demo?.start], ['demo end', s?.demo?.end]].filter(([, t]) => typeof t === 'string');
// the quoted texts a shot orders: [{ text, field }]
export const orderedTexts = shot => BOARD_FIELDS(shot).flatMap(([field, t]) => [...t.matchAll(BOARD_AT)].map(m => ({ text: m[2], field })));
// the words a shot's own lines say (and the labels carried in from the shot before)
export const saidIn = (shots, i) => [...(shots[i]?.lines || []).map(l => l.text), ...carriedLabels(shots[i - 1])].flatMap(labelWords);
// shots: [{ lines: [{ text }], idea, demo, carry }]
export function boardTextErrors(shots) {
  const E = [];
  shots.forEach((s, i) => {
    const said = saidIn(shots, i);
    for (const { text, field } of orderedTexts(s)) {
      const bad = unsaidWords(text, said);
      if (bad.length) E.push(`shot ${i + 1}'s ${field} orders the text "${text}", but its lines never say ${bad.map(w => `"${w}"`).join(', ')}: a board, tag or label on screen uses only words this shot's lines say, in their words (the shot check refuses it, so no drawing can pass). Order a text made of words the lines say, or none`);
    }
  });
  return E;
}
// a shortened text is kept only when it still says the same thing: at least two words, at least half of the original's meaningful words,
// and no negation dropped ("NOT FULL" is never "FULL"). Whether the cut took the text's verb cannot be told without a word list: not judged
const NEGATION = /\b(?:not|never|no|nor|without|none|neither)\b|n['\u2019]t\b/i;
const meaningful = t => labelWords(t).filter(w => w.length > 2 && !LABEL_OK.test(w));
// A text is cut only at its punctuation, so what stays is a whole phrase the plan wrote; a text with no punctuation, or two short phrases set
// against each other ("OXYGEN OUT, CARBON DIOXIDE IN"), is not cut
export function mendedText(text, said) {
  const parts = String(text).split(/\s*[,;:\u2013\u2014.!?]+\s*/).filter(Boolean), n = t => t.split(/\s+/).length;
  if (parts.length < 2 || (parts.length === 2 && parts.every(t => n(t) <= 3))) return '';
  const run = parts.filter(t => !unsaidWords(t, said).length).sort((a, b) => n(b) - n(a))[0] ?? ''; if (!run) return '';
  if (n(run) < 2 || meaningful(run).length * 2 < meaningful(text).length || (NEGATION.test(text) && !NEGATION.test(run))) return '';
  return run;
}
// the longest stretch of a text's words that the lines say (the same word rule), without a dangling comma; '' when no word of it is said
export function saidRun(text, said) {
  const toks = String(text).trim().split(/\s+/).filter(Boolean), ok = toks.map(t => !unsaidWords(t, said).length);
  let best = [0, 0];
  for (let a = 0; a < toks.length; a++) { let b = a; while (b < toks.length && ok[b]) b++; if (b - a > best[1] - best[0] && toks.slice(a, b).some(t => labelWords(t).some(w => w.length > 2 && !LABEL_OK.test(w)))) best = [a, b]; a = Math.max(a, b); }
  return toks.slice(best[0], best[1]).join(' ').replace(/[\s,;:\u2013-]+$/, '');
}
// shots: [{ lines: [{ text }], carry }]. The last shot's carry goes nowhere, so it is not checked
export function carryLabelErrors(shots) {
  const E = [];
  shots.forEach((s, i) => {
    if (i >= shots.length - 1) return;
    const said = [...(s.lines || []).map(l => l.text), ...carriedLabels(shots[i - 1])].flatMap(labelWords);
    for (const label of unsaidCarryLabels(shots, i)) {
      const bad = unsaidWords(label, said);
      E.push(`shot ${i + 1} carries the label "${label}" across the cut, but its lines never say ${bad.map(w => `"${w}"`).join(', ')}: a label on screen uses only words its shot's lines say, and the shot must still show the carried label in its last frame, so no drawing can pass. Carry only a label made of words this shot's lines say, in their words, or take it out of "carry"`);
    }
  });
  return E;
}

// ---------- a fix note that names a carried label overrides that carry ----------
// A note about a shot's labels or numbers (a keyword such as label, number, chip, tag, or a figure with commas such as 94,500,000)
// that also names a label the plan carried across the shot's cuts (its words, or its number) means that label is stale
export const notesChangeLabels = note => /\b(labels?|numbers?|values?|chips?|tags?|captions?|digits?|swapp?ed|mismatch\w*|crossed)\b|\d{1,3}(?:,\d{3})+/i.test(String(note || ''));
const numbersIn = t => String(t).match(/\d[\d,]*\d|\d/g) || [];
const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// whether the note names the label: it holds the label's number text (94,500,000) as a whole figure, or the label's words in any case
// ("closest" names CLOSEST), whole words only
export function labelNamed(label, note) {
  const text = String(note || ''), nums = numbersIn(label);
  // a number is a whole figure: not a digit of a decimal or a range, so the label "1" is not named by a time such as "1.2-4.1 s"
  if (nums.length) return nums.some(n => new RegExp(`(?<![\\d.,-])${esc(n)}(?!\\d|[.,]\\d|\\s*-\\s*\\d)`).test(text));
  const words = String(label).trim().split(/\s+/).map(esc).join('\\s+');
  return !!words && new RegExp(`(?<![A-Za-z0-9])${words}(?![A-Za-z0-9])`, 'i').test(text);
}
// Drops the label entries the test names from the carry on shot k's boundaries (0-based; thing carries stay), in place. sides: which cuts
// ('in' is the shot before's carry, 'out' its own). Returns the dropped labels and the 1-based shots to redraw: the neighbour after,
// which started with a dropped carry-out label drawn. settle: the shots whose own carry-out may now be unsaid: that neighbour, and shot k
// itself when it lost a carried-in label (a carried-out label legal only because the shot before carried those words in)
export function dropLabelCarries(shots, k, drop = () => true, sides = ['in', 'out']) {
  const dropped = [], redraw = [], settle = [];
  for (const [j, out] of [[k - 1, false], [k, true]]) {
    const s = shots[j]; if (!s || !Array.isArray(s.carry) || !sides.includes(out ? 'out' : 'in')) continue;
    const gone = s.carry.filter(c => c && c.label != null && drop(String(c.label))); if (!gone.length) continue;
    s.carry = s.carry.filter(c => !gone.includes(c)); dropped.push(...gone.map(c => String(c.label)));
    if (out && shots[j + 1]) { redraw.push(j + 2); settle.push(j + 2); } else if (!out) settle.push(k + 1);
  }
  return { dropped, redraw, settle };
}
// A redrawn shot's carried-out labels that are no longer said (the label was legal only as carried in, and the drop removed that) go too,
// and so on down the chain, until nothing changes (labels are only removed, so it ends). redraw: 1-based shots; onDrop(j, result) is
// called for each shot that lost labels and returns nothing
export function settleCarries(shots, redraw, onDrop) {
  const queue = [...redraw];
  while (queue.length) {
    const j = queue.shift(), bad = new Set(unsaidCarryLabels(shots, j - 1));
    if (!bad.size) continue;
    const r = dropLabelCarries(shots, j - 1, label => bad.has(label), ['out']);
    onDrop(j, r); queue.push(...r.settle);
  }
}

// The carry overrides of one fix round (asset_reel applyNotes). shots: the plan's shots (their carry is edited in place); shotNotes: the
// notes by 1-based shot (a neighbour redrawn because a carry was dropped gets an added note); relined: the 1-based shots whose lines
// changed; recheck: the shots whose old code is kept while it still passes (a neighbour the review did not note joins it, so an
// over-drop costs nothing when its code still passes). A note that names a carried label drops it on both cuts of its shot; changed lines
// drop the carried-out labels they no longer say; then every shot whose carry-in lost a label, or that was just redrawn, drops the
// carried-out labels it no longer says, down the chain. Returns the 0-based shots whose carry changed (plan.json needs them saved).
export function overrideCarries(shots, shotNotes, relined, recheck, log = () => {}) {
  const recarried = new Set(), first = [];
  const apply = (k, { dropped, redraw, settle }, why) => {
    if (!dropped.length) return;
    const names = dropped.map(d => `"${d}"`).join(', ');
    log(`shot ${k}: ${why}, so the carried label${dropped.length > 1 ? 's' : ''} ${names} ${dropped.length > 1 ? 'are' : 'is'} no longer carried across its cuts`);
    recarried.add(k - 1).add(k - 2);
    for (const j of redraw) if (shots[j - 1].code) {
      if (!shotNotes[j]) recheck.add(j);
      shotNotes[j] = `${shotNotes[j] ? `${shotNotes[j]}\n` : ''}The shot before was redrawn and no longer carries ${names} across the cut. Start from this shot's own storyboard, lines and facts; draw no label there that the lines do not call for.`;
    }
    first.push(...settle);
  };
  for (const [k, n] of Object.entries(shotNotes)) if (shots[+k - 1] && notesChangeLabels(n)) apply(+k, dropLabelCarries(shots, +k - 1, label => labelNamed(label, n)), 'its note names carried labels');
  for (const k of relined) { const bad = new Set(unsaidCarryLabels(shots, k - 1)); if (bad.size) apply(k, dropLabelCarries(shots, k - 1, label => bad.has(label), ['out']), 'its new lines no longer say them'); }
  settleCarries(shots, first, (j, r) => apply(j, r, 'the label was carried in and its lines do not say it'));
  return { recarried };
}

// ---------- journey strip and explained charts (template checks "journey: strip" and "charts: explained") ----------
// The plan declares them, because the stage draws their words itself (stage_asset.html journeyStrip and h.chart) and "labels: from
// narration" lets those words through. So they are checked here: every one is said in the Reel, on its fact sheet, or a plain scale word.
const SCALE_WORD = /^(low|lower|lowest|high|higher|highest|less|more|least|most|none|all|half|empty|full|slow|slower|fast|faster|cold|cool|warm|hot|small|large|big|weak|strong|early|late|start|end|before|after|now|later|time|how|much|many|of|in|on|at|to|is|are|around)$/;
const textOf = v => (typeof v === 'string' ? v.trim() : '');
// what is wrong with one piece of chart or strip text: too long, or words and numbers nothing in the Reel stands behind
function wordsProblem(t, words, chars, source, where) {
  const E = [], toks0 = t.split(/\s+/);
  if (toks0.length > words || t.length > chars) E.push(`${where} "${t}" is too long: at most ${words} word${words > 1 ? 's' : ''} and ${chars} characters`);
  const bad = labelWords(t).filter(w => w.length > 1 && !SCALE_WORD.test(w) && !LABEL_OK.test(w) && !source.words.some(n => labelNear(w, n)));
  if (bad.length) E.push(`${where} "${t}" uses the word${bad.length > 1 ? 's' : ''} ${bad.map(b => `"${b}"`).join(', ')}, which the Reel never says and the facts never state: name it with the script's own plain words`);
  const nums = numbersIn(t).filter(n => !source.numbers.includes(n.replace(/,/g, '')));
  if (nums.length) E.push(`${where} "${t}" has the number ${nums.join(', ')}, which neither the script nor the facts state`);
  return E;
}
// an idea that asks for a chart in words ("a line graph of...", "draw a chart", "the x axis"), not one that only has the word ("rather than
// as a chart", "no axes", "the two axes of the gearbox")
const CHART_ASKED = /\b(?:line|bar|pie) (?:graph|chart)s?\b|\b(?:graph|chart)s? (?:of|shows?|showing|with|plots?|draws?|appears?)\b|\b(?:draw|show|plot|add|animate)(?:s|ing)? (?:a|an|the|its) (?:[\w-]+ )?(?:graph|chart)\b|\b[xy][- ]axis\b|\bcurve on (?:a|the) (?:graph|chart)\b|\bh\.(?:graph|chart)\b/gi;
const asksForChart = idea => [...String(idea || '').matchAll(CHART_ASKED)].some(m => !/\b(?:no|not|never|without|rather than|instead of)\b[^.;:]{0,30}$/i.test(m.input.slice(0, m.index)));
export const CHART_SHAPES = ['rise', 'fall', 's-curve', 'levels-off', 'speeds-up', 'dies-away', 'hump'];
// problems with the charts the plan declares: shots[i].chart = {x: {name, low, high, places?}, y: {name, low, high}, lines: [{name?, shape
// or points, mid?, colour?}], dot?}. lines: the script's words (all shots); facts: the fact sheet's texts; max: charts per Reel
export function chartErrors(shots, { lines = [], facts = [], max = 2 } = {}) {
  const E = [], src = [...lines, ...facts].join(' '), source = { words: labelWords(src), numbers: numbersIn(src).map(n => n.replace(/,/g, '')) };
  const n = shots.filter(s => s?.chart).length; if (n > max) E.push(`${n} shots have a chart, at most ${max}: show the thing itself doing it in the others`);
  shots.forEach((s, i) => {
    const at = `shot ${i + 1}'s chart`, c = s?.chart;
    if (!c) { if (asksForChart(s?.idea)) E.push(`shot ${i + 1}'s idea has a chart or graph but the shot declares none: either add "chart" with both axes named, or (better) show the thing itself doing it and take the chart out of the idea`); return; }
    if (typeof c !== 'object' || Array.isArray(c)) { E.push(`${at} must be an object: {"x": {"name", "low", "high"}, "y": {"name", "low", "high"}, "lines": [{"shape"}], "dot"}`); return; }
    for (const [k, way] of [['x', 'going right'], ['y', 'going up']]) {
      const a = c[k];
      if (!textOf(a?.name)) E.push(`${at} has no "${k}" "name": say in plain words what ${way} means more of`); else E.push(...wordsProblem(textOf(a.name), 4, 22, source, `${at}: the ${k} name`));
      for (const end of ['low', 'high']) if (!textOf(a?.[end])) E.push(`${at} has no "${end}" end on "${k}": mark both ends of both axes`); else E.push(...wordsProblem(textOf(a[end]), 2, 10, source, `${at}: the ${end} end of ${k}`));
    }
    const pl = c.x?.places ?? []; if (!Array.isArray(pl) || pl.length > 3) E.push(`${at}: "places" is a list of at most 3 {"name", "at"}`);
    else { pl.forEach(p => { if (!textOf(p?.name)) E.push(`${at}: a place has no name`); else E.push(...wordsProblem(textOf(p.name), 2, 10, source, `${at}: the place`)); const same = ['low', 'high'].find(e => textOf(c.x?.[e]) && textOf(c.x[e]).toLowerCase() === textOf(p?.name).toLowerCase()); if (same) E.push(`${at}: the place "${textOf(p.name)}" only repeats the ${same} end of the bottom axis, which tells a viewer nothing about where the dot is: name the place with the real name the script's lines give it (the thing or the spot they talk about)`); if (!(+p?.at >= 0.1 && +p?.at <= 0.9)) E.push(`${at}: the place "${p?.name}" needs "at" from 0.1 to 0.9 (its spot along the bottom)`); });
      const o = [...pl].sort((a, b) => a?.at - b?.at); o.forEach((p, k) => { if (k && p.at - o[k - 1].at < 0.3) E.push(`${at}: the places "${o[k - 1].name}" and "${p.name}" are too close (under 0.3 apart), so their names would touch`); }); }
    const wc = t => textOf(t).split(/\s+/).filter(Boolean).length; // #176: the words of the simple form
    if (c.means != null && (!textOf(c.means) || wc(c.means) > 12)) E.push(`${at}: "means" is one everyday sentence of at most 12 words`);
    if (c.marks != null && (!Array.isArray(c.marks) || c.marks.length !== 2 || c.marks.some(m => !textOf(m) || wc(m) > 5))) E.push(`${at}: "marks" are two labels of at most 5 words, the first for the low end of the bottom axis and the second for the high end`);
    const ls = c.lines; if (!Array.isArray(ls) || !ls.length || ls.length > 3) { E.push(`${at} needs 1 to 3 "lines"`); return; }
    ls.forEach((l, k) => {
      const pts = Array.isArray(l?.points) && l.points.length > 1 && l.points.every(q => Array.isArray(q) && q.length === 2 && q.every(v => +v >= 0 && +v <= 1));
      if (!pts && !CHART_SHAPES.includes(l?.shape)) E.push(`${at}: line ${k + 1} needs a "shape": one of ${CHART_SHAPES.join(', ')} (or "points": [[x, y], ...] from 0 to 1, for numbers the facts state)`);
      if (ls.length > 1 && !textOf(l?.name)) E.push(`${at} has ${ls.length} lines and line ${k + 1} has no "name": with more than one line each needs a name for the legend`); else if (textOf(l?.name)) E.push(...wordsProblem(textOf(l.name), 2, 14, source, `${at}: the line name`));
    });
    // one legend row of 900 px: 96 px of swatch and gap per name, about 25 px per letter
    const legend = [...(ls.length > 1 ? ls.map(l => textOf(l?.name)) : []), textOf(c.dot)].filter(Boolean), room = Math.floor((939 - 96 * legend.length) / 25.5);
    if (legend.join('').length > room) E.push(`${at}: the legend (${legend.join(', ')}) is too long for one row: at most ${room} letters in all`);
    if (textOf(c.dot)) E.push(...wordsProblem(textOf(c.dot), 2, 14, source, `${at}: the dot's name`));
  });
  return E;
}
// problems with the journey: plan.journey = ["LUNGS", "BLOOD", "MUSCLE"], and each shot's "stop" (0: the whole journey, else the stop's
// number). The way only goes forward, every stop is visited, and each stop is its own place: its own background
export function journeyErrors(p, lines = []) {
  const J = p?.journey, shots = p?.shots || [], E = [], words = labelWords(lines.join(' ')), source = { words, numbers: numbersIn(lines.join(' ')) };
  if (!Array.isArray(J) || J.length > 4 || !J.every(textOf)) return ['"journey" must be a list of 2 to 4 stops in order, each one or two plain words the script says (e.g. ["LUNGS", "BLOOD", "MUSCLE"]): the engine draws them along the top. With one step, or no real places, it has one stop or is [], and no strip is drawn'];
  // under two stops there is no way to show; a Reel that walks through several places still has to name them
  const places = new Set(shots.filter(s => !s?.chart).map(s => s?.background).filter(b => b && b !== shots[0]?.background));
  if (J.length < 2 && places.size > 2) E.push(`the Reel goes to ${places.size} places (${[...places].map(b => `"${b}"`).join(', ')}) but "journey" has ${J.length ? 'one stop' : 'none'}: give "journey" a name the script says for each of them (and each shot its "stop"), or put these shots on fewer backgrounds`);
  J.forEach(t => E.push(...wordsProblem(textOf(t), 2, 12, source, 'the stop')));
  let last = 0; const place = {};
  if (J.length) shots.forEach((s, i) => {
    const k = s?.stop; if (!Number.isInteger(k) || k < 0 || k > J.length) { E.push(`shot ${i + 1} needs "stop": the number (1 to ${J.length}) of the journey stop it happens at, or 0 for the shots before the first stop, a chart after the last one and the answer`); return; }
    if (!k) { if (last && i < shots.length - 1 && !(s.chart && shots.slice(i + 1).every(q => !q?.stop))) E.push(`shot ${i + 1} has "stop": 0 in the middle of the journey: only the shots before the first stop, a chart after the last stop and the last shot stand outside it`); return; }
    if (k < last) E.push(`shot ${i + 1} has "stop": ${k} ("${J[k - 1]}") after a shot at stop ${last} ("${J[last - 1]}"): the journey only goes forward, so give it ${last}${last < J.length ? ` or ${last + 1}` : ''}`); if (k > last + 1) E.push(`shot ${i + 1} has "stop": ${k} ("${J[k - 1]}"), which jumps from stop ${last} to stop ${k}: visit every stop in order, so give it ${last + 1} ("${J[last]}")`);
    last = Math.max(last, k); (place[k] = place[k] || new Set()).add(s.background);
  });
  const on = (k, b) => shots.flatMap((s, i) => (s?.stop === k && s.background === b ? [i + 1] : [])).join(', ');
  if (shots.length > 2 && shots[0]?.background !== shots.at(-1)?.background) E.push(`shot ${shots.length} (the last shot) is on "${shots.at(-1)?.background}" and the first on "${shots[0]?.background}": answer the question in the place where it was asked, so its "background" is "${shots[0]?.background}"`);
  if (last < J.length) E.push(`no shot happens at the stop "${J[last]}": give it a shot or take it out of the journey`);
  for (let k = 2; k <= J.length; k++) for (const b of place[k] || []) if (place[k - 1]?.has(b)) E.push(`"${J[k - 2]}" and "${J[k - 1]}" are both on the background "${b}" (shots ${on(k - 1, b)} and shots ${on(k, b)}): the background is the place, so change "background" in shots ${on(k, b)} to one that shows "${J[k - 1]}", and add it to style.backgrounds if there is none`);
  return E;
}
// "close hero width" in a template's checks: each shot says how near we stand ("view"), so one size does not last the whole Reel. A hero
// carried over a cut keeps its size, so the two shots share a view
const VIEWS = ['wide', 'middle', 'close'];
export function viewErrors(p) {
  const E = [], shots = p?.shots || [], hero = p?.assets?.[0]?.id, has = s => !hero || !Array.isArray(s?.uses) || s.uses.includes(hero);
  shots.forEach((s, i) => {
    if (!VIEWS.includes(s?.view)) { E.push(`shot ${i + 1} needs "view": "wide" (the hero in its crowd), "middle" (the whole hero) or "close" (one part of it, larger than the frame)`); return; }
    if (i > 1 && [s, shots[i - 1], shots[i - 2]].every(has) && s.view === shots[i - 1]?.view && s.view === shots[i - 2]?.view) E.push(`shots ${i - 1} to ${i + 1} show the hero "${s.view}": go closer or wider in one of them`);
    const next = shots[i + 1]; if (next && s.carry?.length && next.view !== s.view) E.push(`shot ${i + 1} ("${s.view}") carries something into shot ${i + 2} ("${next.view}"), which shows it at another size: carry nothing over a change of view`);
    if (s.chart && s.view === 'close') E.push(`shot ${i + 1} has a chart, so its view is "wide" or "middle"`);
  });
  if (shots.length > 4 && !shots.some(s => s?.view === 'close')) E.push('no shot is "close": show the one moment everything hangs on from near by');
  return E;
}
// the palette's fixed jobs: the stage colours the strip, tags, boards and charts by these names, so a thing keeps one colour all Reel
const ROLES = ['ink', 'paper', 'hero', 'follow', 'other', 'strong'];
export function roleErrors(palette) {
  const bad = ROLES.filter(n => !/^#[0-9a-f]{6}$/i.test(String(palette?.[n] || '')));
  // text reads on its board (WCAG: 7 to 1 for the small words, 4.5 for the big stressed one) and no two jobs look alike
  const lum = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [lum(palette[a]), lum(palette[b])].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  if (!bad.length) return [['ink', 'paper', 7], ['strong', 'paper', 4.5], ['hero', 'paper', 3], ['hero', 'follow', 2.5]].filter(([a, b, min]) => ratio(a, b) < min)
    .map(([a, b, min]) => `style.palette: "${a}" (${palette[a]}) and "${b}" (${palette[b]}) are too alike (contrast ${ratio(a, b).toFixed(1)} to 1, at least ${min}): use the template's values or move them apart in lightness`);
  return bad.length ? [`style.palette needs the colour name${bad.length > 1 ? 's' : ''} ${bad.map(n => `"${n}"`).join(', ')} as #rrggbb: the strip, the tags, the boards and the chart are coloured by them`] : [];
}
// a hero carried over a cut at a size the template's "hero width" refuses: the shot step could then never pass both checks (a storyboard
// kept the hero small "for context" in run 20261213-160012). width: the range as shares of the 1080 px frame
export function carriedHeroErrors(p, width) {
  const hero = p?.assets?.[0]; if (!hero || !Array.isArray(width) || !(width[0] > 0)) return [];
  return (p.shots || []).flatMap((s, i) => (s?.chart || p.shots[i + 1]?.chart ? [] : (Array.isArray(s?.carry) ? s.carry : []).filter(c => c?.thing === hero.id && +c.scale > 0 && c.scale * hero.w < width[0] * 1080)
    .map(c => `shot ${i + 1} carries "${hero.id}" only ${Math.round(c.scale * hero.w)} px wide: the hero is never shown small for context; carry it at ${Math.round(width[0] * 1080)} px or more (scale ${(width[0] * 1080 / hero.w).toFixed(2)}), or carry nothing`)));
}

// ---------- the order a drawing's errors are fixed in (asset_reel make) ----------
// Runtime or syntax first (nothing else can be judged until the code runs), then layout (size, place, overlap of things, carried
// things, off-frame), then text (spill, overlap, not said, size), then timing and motion, then finish. An error no pattern knows
// goes after layout, before text, never last. Every error is kept; equal ranks keep the validator's order.
// A drawing that does not compile or run: nothing else can be judged, and it never ships when a drawing that runs exists. The messages
// of the stage (validateShot, validateAsset, validateKit: stage_asset.html), the 3D stages (buildAsset must return) and the engine's own.
const CANNOT_RUN = /SyntaxError|runtime error|crashed|not defined|is not a function|forbidden browser global|nearly blank|makeKit failed|makeKit must return|buildAsset must return/i;
// quoted text (a label, a word of the code) never decides: text "THE MARKET CRASHED" overlaps ... is not a crash
const unquoted = e => e.replace(/"[^"]*"/g, '""');
// a param the ready drawing does not have throws while a shot is checked, but the final render ignores it: it is a mistake to fix, not a drawing that cannot run (#183)
const UNKNOWN_PARAM = /^runtime error[^:]*: the ready drawing "[^"]*" has no param /;
export const cannotRun = errors => errors.some(e => !UNKNOWN_PARAM.test(e) && CANNOT_RUN.test(unquoted(e)));
// An asset that draws nothing in its first state: it runs, so it ships as a last resort when no other try runs (it still counts as failing)
export const drawsNothing = errors => errors.some(e => /draws nothing visible/.test(unquoted(e)));
const ERROR_RANKS = [
  [0, new RegExp(`${CANNOT_RUN.source}|draws nothing visible`, 'i')],
  // text first: these messages mention a carried-in thing (a stale label, a number carried in) and are not carry errors
  [3, /^the number "|overlaps (?:text|the label)/i],
  [1, /carried (?:across the cut|in from the shot before)|the hero "|fills only|the things in this shot are small|the reel opens on|never visible|never opens the subject|paints its whole|solid rectangle|drawn \d+ times in one frame|anchored at \d+ places|is not anchored while talking|speech bubbles|is under R 3|in state .* it draws from|the largest subject/i],
  [4, /after the voice starts saying|before the voice says|while its thing .* is not visible/i],
  [3, /^(?:text|the label|label) "|^"[^"]*" appears at|spills out|squeezed to|is only \d+ px; use at least|never says|sits on the photo|outside the picture band|under the narrator caption|not a number \(NaN\)|draws the text|the storyboard pins the real|\) is drawn after the text "/i],
  [4, /h\.cue\(|the change timed to|not animated|barely acts|acting beats|not deterministic|is still under way/i],
  [5, /too slow|header|slice/i],
];
const errorRank = e => (ERROR_RANKS.find(([r, re]) => re.test(r === 0 ? unquoted(e) : e)) || [2])[0];
export const orderErrors = errors => errors.map((e, i) => [e, i]).sort((a, b) => errorRank(a[0]) - errorRank(b[0]) || a[1] - b[1]).map(([e]) => e);

// ---------- the simpler-drawing request (asset_reel make, shots only) ----------
// template: engine/prompts/simpler.txt with {ERRORS} and {KEEP}; keep: one line for each thing the shot's own data says must stay
export const simplerRequest = (template, errors, keep) => template.replace('{ERRORS}', () => orderErrors(errors).map(e => `- ${e}`).join('\n')).replace('{KEEP}', () => keep.map(k => `- ${k}`).join('\n'));

// ---------- the hero carried out of a shot at a place outside its payoff band (#140) ----------
// The stage judges the hero's centre on the payoff frames (55%, 80% and the end of the shot) that come before it reaches the carried
// place, so the shot centres it first and moves it last. The latest arrival leaves the 0.8 s a cued change needs and the shot's hold.
// Returns { t55, arrive, text }: the sentence the shot writer gets. When the 55% frame falls after the latest arrival, the move is not timed to a cue (the 0.8 s and the hold are enforced only for cued changes), so a quick move right after the 55% frame still passes.
export function centreFirstNote(dur, hold = 0, band = null) {
  const t55 = 0.55 * dur, arrive = Math.floor((dur - Math.max(0.8, +hold || 0)) * 10) / 10, gap = arrive - t55, f = x => x.toFixed(1);
  const lead = `That place is outside the hero's payoff band${band ? ` (centre y ${band[0]} to ${band[1]})` : ''}, so draw the hero centred in the band first, still there at 55% of the shot (${f(t55)} s), and move it to the carried place last`;
  if (gap >= 0.5) return { t55, arrive, text: `${lead}, arriving by ${f(arrive)} s and staying there to the last frame` };
  if (gap > 0) return { t55, arrive, text: `${lead}; this shot is short, so make it a quick move (about ${f(gap)} s) starting right after ${f(t55)} s, arriving by ${f(arrive)} s and staying there to the last frame` };
  return { t55, arrive, text: `${lead}; keep it centred until just after ${f(t55)} s, then make a quick move of about 0.3 s, not timed to a cue, and hold it at the carried place to the last frame` };
}

// the entry of a shot's carry that puts the hero (thing) on screen largest: the carry check holds the hero to it
export function heroCarryOut(carry, id) {
  const hs = (Array.isArray(carry) ? carry : []).filter(c => c && c.label == null && c.thing === id && Number.isFinite(+c.x) && Number.isFinite(+c.y) && +c.scale > 0);
  return hs.length ? hs.reduce((m, c) => (+c.scale > +m.scale ? c : m)) : null;
}

// the template's checks as they hold for one shot: a chart shot gives its top half to the chart, a close view runs past the frame, and
// the puzzle shot fits its hero inside one half of the picture. validateShot and mustStay both read the hero's size and place from here
export const shotChecks = (ck = {}, s = {}) => ({ ...ck,
  ...(s.beat === 'puzzle' && ck['puzzle hero width'] ? { 'hero width': ck['puzzle hero width'] } : {}),
  ...(s.chart ? { 'hero width': ck['chart hero width'] || ck['hero width'], 'hero centre y': ck['chart hero centre y'] || ck['hero centre y'] } : {}),
  // #176: a simple chart's card is taller (748 px with a two-line sentence, 800 with three: it ends at y 950 to 1078), so the hero stands lower
  ...(s.chart?.simple && (ck['chart hero centre y'] || ck['hero centre y']) ? { 'hero centre y': '1200 - 1310' } : {}),
  ...(s.view === 'close' && ck['close hero width'] ? { 'hero width': ck['close hero width'], 'hero centre y': undefined } : {}) });
// a prompt without the bare line graph (h.graph), for a template whose charts are declared and drawn by h.chart
export const withoutGraph = text => text.replace(/A number that changes over time is a line graph drawn with h\.graph[^;\n]*; a journey/g, 'A journey').split('\n').filter(l => !/^- h\.graph\(/.test(l)).join('\n');

// what a shot must keep when it is drawn again simpler (asset_reel make, try 3), from the shot's own data; 3D and low-poly reels get a short
// list (the director's note, the cue word): their checks (a new host pose on every sentence, the slice, the closed subject) fight "fewer things".
// s: the plan's shot (cue, uses, carry, demo); prev: the shot before; hero: the hero asset id the stage judges (null when it does not);
// scenery: ids of scenery assets; ck: the template's checks; carryNote: the centre-first sentence when the hero is carried out outside its
// band; carried: the engine's text of a carry list; speakers: who speaks in each line; mine: the pinned [kind, id] pairs of a documentary reel.
export function mustStay({ s, i, prev, notes, hero, scenery = [], ck = {}, carryNote = '', carried, speakers = [], mine = [], d3 = false, strip = false }) {
  if (d3) { // 3D and low-poly: their own checks (a new host pose on every sentence, the slice, the closed subject) stay as they are; only what the director asked and the cue word must stay
    const list = [notes && "what the director's note in the first message asked for in this redraw, exactly as asked",
      s.cue?.word && `the change on the cue word "${s.cue.word}" (h.cue(${JSON.stringify(s.cue.word)}))${s.cue.show ? `: ${String(s.cue.show).replace(/[.\s]+$/, '')}` : ''}, settled at least 0.8 s before the shot ends`].filter(Boolean);
    return list.length ? list : null; // nothing to keep: the plain retry text
  }
  const boards = ck.journey === 'strip' || ck.charts === 'explained';
  const uses = s.uses || [], heroUsed = !!hero && uses.includes(hero), heroActs = heroUsed && !scenery.includes(hero);
  const ranges = [ck['hero width'] && `width ${ck['hero width']} of the frame`, ck['hero size'] && `larger side ${ck['hero size']} of the frame`, ck['hero centre y'] && `centre y ${ck['hero centre y']} px`].filter(Boolean).join(', ');
  const who = [...new Set(speakers.filter(w => w !== 'narrator'))];
  return [
    heroUsed && (ranges ? `the hero "${hero}" at its size and place at its payoff (${ranges})${carryNote ? ': centre it first, carry it last (see the last frame below)' : ''}` : `the hero "${hero}", large enough that the things on screen together span at least a quarter of the frame width`),
    i === 0 && hero && 'the subject on screen from the first words, together at least a quarter of the frame width',
    notes && "what the director's note in the first message asked for in this redraw, exactly as asked",
    s.cue?.word && `the change on the cue word "${s.cue.word}" (h.cue(${JSON.stringify(s.cue.word)}))${s.cue.show ? `: ${String(s.cue.show).replace(/[.\s]+$/, '')}` : ''}, settled at least 0.8 s before the shot ends`,
    prev?.carry?.length && `in the FIRST frame (lt = 0), in full, with no entrance, at exactly this place, scale and state: ${carried(prev.carry)}`,
    s.carry?.length && `in the LAST frame, in full, at exactly this place, scale and state: ${carried(s.carry)}${carryNote ? `; ${carryNote.replace(/^\.\s*/, '')}` : ''}`,
    s.demo && `the demonstration as the storyboard gives it: first frame ${s.demo.start}; last frame ${s.demo.end}${prev?.carry?.length ? ' (where the carried-in things and the first frame disagree, the carried places win)' : ''}`,
    uses.length && `every asset the storyboard shows here, visible (not under 30% opacity, scale above 0): ${uses.join(', ')}`,
    +ck['acting beat'] > 0 && heroActs && `the hero's acting: about one new expression, pose or move for every ${ck['acting beat']} s of the shot`,
    who.length && `each speaking character anchored while talking (who: '<id>' on h.asset, or h.anchor): ${who.join(', ')}`,
    ck.charts === 'explained' && s.chart?.simple && 'the simple chart, a still picture drawn whole by h.chart(60, 330, 960, 560, lt - 0.1) with no options (nothing on it moves, no dot); the hero below its card (read c.box.y1)',
    ck.charts === 'explained' && s.chart?.shift && !s.chart.simple && 'the declared chart, drawn whole by c = h.chart(60, 330, 960, 560, lt - 0.1) with no options, BEFORE the hero: the engine draws its line before and after the move, and moves the dot, on the voice; the hero below it changes from c.moved (0 to 1), the same way the dot goes; nothing drawn on the card',
    ck.charts === 'explained' && s.chart && !s.chart.simple && !s.chart.shift && 'the declared chart whole, drawn with h.chart (all its names, ends, places and its dot), built in order: one axis as the voice says it, the other axis, the curve, then the dot moves once; nothing drawn on the card',
    strip && 'nothing but the background above y 320: the engine draws the journey strip there',
    boards && s.beat === 'question' && 'the question on h.board, from the first frame',
    boards && s.beat === 'answer' && 'the answer on h.board, as the voice says it',
    mine.length && `the storyboard's pinned ${mine.map(([f, id]) => `${f} "${id}" drawn with h.${f}('${id}', ...)`).join(', ')}`,
  ].filter(Boolean);
}

// the engine's words for a carry list (a carried label or an asset placement), as the shot writer and the simpler request give them
export const carried = list => (list || []).map(c => `${c.label != null ? `the label "${c.label}" centred at x ${c.x}, y ${c.y}` : `h.asset('${c.thing}', ${c.x}, ${c.y}, ${c.scale}${c.look && Object.keys(c.look).length ? `, ${JSON.stringify(c.look)}` : ''})`}${c.alpha != null && c.alpha < 1 ? ` at opacity ${c.alpha}` : ''}`).join('; ');

// A picture that stands still (#180). A template whose "gate alive" is info asks about a shot over 5 s in which nothing but the background or
// the breathing glow changes for more than 3.5 s; the stage measures it (validateShot ck.still). STILL_SHARE is the share of the frame that counts
// as a change: it was set by replaying the recorded kurzgesagt, globe-zoom and breakdown-explainer shots (docs/design.md, #180).
export const STILL = [5, 3.5, 0.002];
export const stillRemark = (g, dur) => `Nothing but the background or the breathing glow changes from ${g.from} s to ${g.to} s of this ${dur.toFixed(1)} s shot, so the picture stands still for ${g.gap} s. Add one new thing in that stretch, on a word of the line (a thing arrives, a tag pops, a line draws itself, a value counts up) and keep the rest. This is a soft remark: if nothing fits the line, return the same code.`;
// the checked validate of a shot, with the soft remark: a code that passes but stands still comes back once as {ok: false, soft: true, errors:
// [the remark]}. make() (engine/make.mjs) keeps that code when the retry does not pass, and counts a soft result as passing when it re-checks
// a previous code. Asked once per wrapper, never twice.
export function askStillOnce(validate, dur, log = () => {}) {
  let asked = false;
  return { validate: async c => { const res = await validate(c); if (!res.ok || !res.still || asked) return res; asked = true; log(`stands still from ${res.still.from} s to ${res.still.to} s; asked once`); return { ...res, ok: false, soft: true, errors: [stillRemark(res.still, dur)] }; } };
}

// ---------- one background for too long (#182: shots 3 to 6 stood 25 s on the same "lungs" wall; the static_band gate, 14 s, blocked the Reel) ----------
// The gate cannot be eased, so the host varies the view of a place that is shown shot after shot: from the real shot lengths (the timeline),
// a run of shots on one background that lasts over BG_RUN_S gets a different crop of that same place in every other shot (a zoom of 1.2 about
// the frame's centre, moved sideways by at most what the zoom spares and up by 56.67 so that y 1300, where h.indoors and h.outdoors put the ground and the hero stands, stays where it is). The stage applies it around kit.bg only (stage_asset.html);
// things, texts and carries stay where the plan put them. [{ background, dur }] -> a crop {z, dx, dy} or null per shot
export const BG_RUN_S = 10;
const BG_CROPS = [null, { z: 1.2, dx: -80, dy: -56.67 }, { z: 1.2, dx: 80, dy: -56.67 }];
export function bgCrops(shots) {
  const out = shots.map(() => null);
  for (let a = 0; a < shots.length;) {
    let b = a; while (b < shots.length && shots[b].background === shots[a].background) b++;
    if (b - a > 1 && shots.slice(a, b).reduce((t, s) => t + (+s.dur || 0), 0) > BG_RUN_S) for (let k = a; k < b; k++) out[k] = BG_CROPS[(k - a) % BG_CROPS.length];
    a = b;
  }
  return out;
}
