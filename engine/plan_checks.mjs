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
const unsaidWords = (label, said) => labelWords(label).filter(w => w.length > 2 && !LABEL_OK.test(w) && !said.some(n => labelNear(w, n)));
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

// ---------- the order a drawing's errors are fixed in (asset_reel make) ----------
// Runtime or syntax first (nothing else can be judged until the code runs), then layout (size, place, overlap of things, carried
// things, off-frame), then text (spill, overlap, not said, size), then timing and motion, then finish. An error no pattern knows
// goes after layout, before text, never last. Every error is kept; equal ranks keep the validator's order.
// A drawing that does not compile or run: nothing else can be judged, and it never ships when a drawing that runs exists. The messages
// of the stage (validateShot, validateAsset, validateKit: stage_asset.html), the 3D stages (buildAsset must return) and the engine's own.
const CANNOT_RUN = /SyntaxError|runtime error|crashed|not defined|is not a function|forbidden browser global|nearly blank|makeKit failed|makeKit must return|buildAsset must return/i;
// quoted text (a label, a word of the code) never decides: text "THE MARKET CRASHED" overlaps ... is not a crash
const unquoted = e => e.replace(/"[^"]*"/g, '""');
export const cannotRun = errors => errors.some(e => CANNOT_RUN.test(unquoted(e)));
// An asset that draws nothing in its first state: it runs, so it ships as a last resort when no other try runs (it still counts as failing)
export const drawsNothing = errors => errors.some(e => /draws nothing visible/.test(unquoted(e)));
const ERROR_RANKS = [
  [0, new RegExp(`${CANNOT_RUN.source}|draws nothing visible`, 'i')],
  // text first: these messages mention a carried-in thing (a stale label, a number carried in) and are not carry errors
  [3, /^the number "|overlaps (?:text|the label)/i],
  [1, /carried (?:across the cut|in from the shot before)|the hero "|fills only|the things in this shot are small|the reel opens on|never visible|never opens the subject|paints its whole|solid rectangle|drawn \d+ times in one frame|anchored at \d+ places|is not anchored while talking|speech bubbles|is under R 3|in state .* it draws from|the largest subject/i],
  [4, /after the voice starts saying|before the voice says|while its thing .* is not visible/i],
  [3, /^(?:text|the label|label) "|^"[^"]*" appears at|spills out|squeezed to|is only \d+ px; use at least|never says|sits on the photo|outside the picture band|under the narrator caption|not a number \(NaN\)|draws the text|the storyboard pins the real/i],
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

// what a shot must keep when it is drawn again simpler (asset_reel make, try 3), from the shot's own data; null for 3D and low-poly reels,
// whose checks (a new host pose on every sentence, the slice, the closed subject) fight "fewer things": they keep the plain retry text.
// s: the plan's shot (cue, uses, carry, demo); prev: the shot before; hero: the hero asset id the stage judges (null when it does not);
// scenery: ids of scenery assets; ck: the template's checks; carryNote: the centre-first sentence when the hero is carried out outside its
// band; carried: the engine's text of a carry list; speakers: who speaks in each line; mine: the pinned [kind, id] pairs of a documentary reel.
export function mustStay({ s, i, prev, notes, hero, scenery = [], ck = {}, carryNote = '', carried, speakers = [], mine = [], d3 = false }) {
  if (d3) return null;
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
    mine.length && `the storyboard's pinned ${mine.map(([f, id]) => `${f} "${id}" drawn with h.${f}('${id}', ...)`).join(', ')}`,
  ].filter(Boolean);
}

// the engine's words for a carry list (a carried label or an asset placement), as the shot writer and the simpler request give them
export const carried = list => (list || []).map(c => `${c.label != null ? `the label "${c.label}" centred at x ${c.x}, y ${c.y}` : `h.asset('${c.thing}', ${c.x}, ${c.y}, ${c.scale}${c.look && Object.keys(c.look).length ? `, ${JSON.stringify(c.look)}` : ''})`}${c.alpha != null && c.alpha < 1 ? ` at opacity ${c.alpha}` : ''}`).join('; ');
