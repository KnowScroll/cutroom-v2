// cutroom-v2 #201: the story of the colour of our own sky is told in the engine's own full-screen scenes (engine/sky.js), with no model call for a picture.
// Here: whether a plan tells that story, which scene each shot is and when its changes come, from what its lines say; never from the names a model gives.
import { library, saidIn } from './ready.mjs';
import { SIMPLE_IDEA } from './simple.mjs';

const J = v => JSON.stringify(v), tokens = t => String(t || '').split(/\s+/).filter(Boolean);
// the first shot asks for the colour of the sky itself (not of the sea under it, or of a bird in it), and the lines explain it by light thrown about in the air
const ASKS = /\b(?:sk(?:y|ies)|sunsets?)\b/i, COLOUR = /\b(?:blue|red|orange|colou?rs?)\b/i, OTHER = /\b(?:seas?|oceans?|lakes?|rivers?|water|ice|glaciers?|eyes?|iris|feathers?|birds?|butterfl(?:y|ies)|flowers?|planes?|paint\w*|photos?|cameras?|flags?|clouds?|rainbows?|violet|purple|indigo|green|yellow|pink|white|grey|gray|black|dark|flash\w*|halo|twilight|blue hour|(?:after|before|without) (?:the |a )?sun(?:set|rise|down)?|under (?:a|the|your|our))\b/i;
// the horizon only where the hook's own picture turns to the sunset there, which the scene shows; never a pale or bright horizon by day, which it does not (#207, run 20261218-144831:
// "Why does the sky turn red when you watch the sun set? Look at the color change near the horizon.")
const HORIZON = /\bhorizon\b/i, PALE = /\b(?:pale\w*|light(?:er|est)?|bright\w*|faint\w*|haz\w*|glow\w*|white\w*|wash\w*)\b/i;
// told by something no scene shows
const UNDRAWN = /\b(?:ozone|droplets?|volcan\w*|dust storms?)\b/i;
const THROWN = /\b(?:scatter\w*|bounc\w*|deflect\w*|(?:sen[dt]s?|thr(?:ow[ns]?|ew)|spreads?|knock(?:s|ed)?)\b[^.?!]*\b(?:away|aside|around|directions?|ways|everywhere)|in (?:all|every|many|different|new) (?:\w+ )?directions?)\b/i;
const NEEDS = [['sunlight', /\b(?:sun)?light\b/i], ['the air', /\b(?:air|atmosphere)\b/i], ['light thrown about (scatter, bounce, sent away)', THROWN]];
// null when the plan tells it, else why not
export function notSkyStory(plan) {
  const said = saidIn(plan), all = said.join(' '), first = said[0] || '', off = library().offSky(said);
  if (off) return off.word ? `it names "${off.word}"` : `the lines never say ${off.needs}`;
  if (!ASKS.test(first) || !COLOUR.test(first)) return 'the first shot does not ask for the colour of the sky';
  const other = first.match(OTHER); if (other) return `the first shot names "${other[0]}"`;
  if (HORIZON.test(first) && (PALE.test(first) || !(c => c.dusk || c.turn)(look(plan, 0)))) return 'the first shot names "horizon"'; // only when its picture shows the sunset
  const un = all.match(UNDRAWN); if (un) return `it names "${un[0]}", which no scene shows`;
  const miss = NEEDS.find(([, re]) => !re.test(all)); if (miss) return `the lines never say ${miss[0]}`;
  if ((plan.shots || []).some(s => s.chart)) return 'a shot has a chart';
  if ((plan.shots || []).some(s => (s.lines || []).some(l => l.who && l.who !== 'narrator'))) return 'someone speaks in it';
  for (let i = 1; i < (plan.shots || []).length - 1; i++) { const u = unclear(plan, i); if (u) return `shot ${i + 1} leaves open ${u}`; }
  const mid = (plan.shots || []).slice(1, -1), plain = mid.filter((_, i) => sceneOf(plan, i + 1).id === 'look').length;
  if (plain * 3 > mid.length) return `${plain} of its ${mid.length} middle shots say what no scene shows`;
  return null;
}

const RE = {
  red: /\b(?:reds?|oranges?)\b/i, blue: /\bblue\b/i, every: /\b(?:every|all (?:the |its )?|many|mix\w* of (?:\w+ )?|made of (?:\w+ )*)\s*colou?rs?\b|\brainbow\b|\bwhite light\b/i, than: /\b(?:more|most|less|least|better|best)\b|\bshort\w*\b[^.?!]*\blong\w*\b/i,
  eyes: /\b(?:eyes?|reach(?:es|ing)? you|see)\b/i, wide: /\b(?:fills?|across|whole|everywhere|every (?:part|side|direction)|all over|from all)\b/i, day: /\b(?:by day|daytime|noon|midday|overhead)\b|\bsun\b[^.?!]*\b(?:high(?:er)?|climbs?)\b|\bshort(?:er)? (?:path|way|route)\b|\b(?:path|way|route)\b[^.?!]*\bshort(?:er)?\b/i, away: /\b(?:away|aside|removes?|removed|lost|los(?:es|ing)|gone|less|leaves?|leaving|missing|(?:taken|stripped|filtered|scatter(?:s|ed)|spread) (?:out|away))\b/i, low: /\bevenings?\b|\b(?:sinks?|drops?|dips?|hangs?|sits?|slides?) (?:\w+ )?low(?:er)?\b|\b(?:to|towards?) the horizon\b/i,
  meets: /\b(?:hits?|meets?|strikes?|bumps?|enters?|crash\w*|collid\w*|runs? into)\b[^.?!]*\b(?:air|molecules?|atmosphere)\b/i, on: /\b(?:straight|past|through)\b/i,
  dusk: /\b(?:sunsets?|(?:turns?|goes?|looks?|glows?|to) (?:red|orange)|evenings?|dusk|sunrises?|leav(?:es|ing) (?:\w+ )?(?:red|orange))\b/i,
};
// where the words of a pattern begin: [line, word], or null
function where(shot, ...res) {
  for (const re of res) for (const [l, ln] of (shot.lines || []).entries()) { const m = ln.text.match(re); if (m) return [l, tokens(ln.text.slice(0, m.index)).length]; }
  return null;
}
const sentences = t => t.match(/[^.?!]+[.?!]*/g) || [];
// a sentence that says it is day, or plainly that the sky is blue; never one that says the blue is missing, however it says it
const NO = /\b(?:not|never|no|hardly|barely|stops?|before|until|without|fades?|by the time)\b|n[’']t\b/i, SKY_BLUE = /\bsk(?:y|ies)\b[^.?!]*\b(?:is|are|looks?|appears?|seems?|stays?)\b[^.?!]*\bblue\b|\bblue\b[^.?!]*\b(?:fills?|covers?|spreads?|wins)\b/i;
const isDay = q => RE.day.test(q) || (SKY_BLUE.test(q) && !NO.test(q) && !RE.away.test(q));
const lowSun = q => library().LOW_SUN.test(q) || RE.low.test(q);
// the story is at the low Sun in shot i. It gets there when a sentence speaks of the low Sun after light was thrown about once, or tells where the Sun stands or of its
// long way, or when the story is about the sunset alone; an earlier mention ("at sunset, the same sky turns red") is the hook's. It stays there until a sentence says it is day
const SUN_DOWN = /\bsun\b[^.?!]*\b(?:low(?:er)?|sinks?|drops?|dips?|sets?|horizon)\b|\blow sun\b/i;
function isLow(plan, i) {
  const said = saidIn(plan), { LONG_WAY } = library(), sunsetOnly = lowSun(said[0]) && !RE.blue.test(said[0]) && !RE.day.test(said[0]); let low = false, told = false, named = -9; // named: the last shot that spoke of the low Sun
  for (let j = 1; j <= i; j++) for (const q of sentences(said[j])) {
    const asks = /\?\s*$/.test(q); if (lowSun(q) && !asks) named = j;
    if ((lowSun(q) && (told || (!asks && (sunsetOnly || SUN_DOWN.test(q))))) || (LONG_WAY.test(q) && j - named < 2)) low = true; else if (isDay(q)) low = false;
    if (THROWN.test(q)) told = true;
  }
  return low;
}
// why shot i may be told by day or at sunset, for all its words say (the scene could contradict its line), or null. Such a story goes to the model as before
const PLACED = /\b(?:horizon|morning|dawn|nightfall|later|day (?:ends?|fades?)|(?:sun|it) (?:sinks?|falls?|rises?))\b/i, ARRIVES = /\b(?:reach(?:es)?|left|remains?|only|gets?|makes? it|comes?|arrives?|carr(?:y|ies) on|takes? over)\b/i;
function unclear(plan, i) {
  const t = saidIn(plan)[i], qs = sentences(t).filter(q => !/\?\s*$/.test(q)), low = isLow(plan, i), { LONG_WAY } = library(), has = f => qs.some(f), own = has(lowSun);
  if (has(q => PLACED.test(q) && !lowSun(q) && !RE.day.test(q))) return 'where the Sun stands';
  if (low) return has(q => RE.blue.test(q) && (RE.eyes.test(q) || RE.wide.test(q) || /\bsky\b/i.test(q)) && !NO.test(q) && !RE.away.test(q)) || (own && has(q => RE.day.test(q)) && sceneOf(plan, i).id !== 'way') ? 'whether it is day or sunset' : null;
  return has(q => LONG_WAY.test(q) || (!own && RE.red.test(q) && !RE.blue.test(q) && ARRIVES.test(q))) ? 'whether it is day or sunset' : null;
}
// a last line that opens with "So your sky is blue because ...": blue, until a later sentence names the low Sun; null when it is anything else (#203, run 20261217-185439: the reason, "because
// blue light turns aside most", counted as the blue being gone, so all of it was told under a red sky). Only this one form: four wider sets of word rules each broke other lines
const SUN_LOW = /\b(?:low sun|sun (?:sets|sinks|is setting|(?:is|gets) (?:very )?low))\b/i, BLUE_BECAUSE = /^\s*(?:so,? )?(?:your|our|the) sky (?:is|looks) blue because\b/i;
function blueBecause(plan, i) {
  const texts = (plan.shots[i].lines || []).map(l => l.text), all = texts.join(' '), first = sentences(all)[0] || '', rest = all.slice(first.length), { LOW_SUN, LONG_WAY } = library(), MAYBE = [RE.dusk, SUN_DOWN, RE.low, LOW_SUN, LONG_WAY];
  if (i !== plan.shots.length - 1 || !BLUE_BECAUSE.test(first) || RE.red.test(first) || MAYBE.some(re => re.test(first))) return null;
  const at = [RE.dusk, SUN_LOW].map(re => rest.search(re)).filter(k => k >= 0); if (!at.length) return RE.red.test(rest) || MAYBE.some(re => re.test(rest)) ? null : { id: 'look' }; // "from the top to the horizon" is no sunset
  let k = first.length + Math.min(...at); for (const [l, t] of texts.entries()) { if (k < t.length) return { id: 'look', turn: [l, tokens(t.slice(0, k)).length] }; k -= t.length + 1; }
  return null;
}
// the first and the last shot, and one that only asks: the sky as their words have it, turning when they go from one to the other
function look(plan, i) {
  const plain = blueBecause(plan, i); if (plain) return plain;
  const s = plan.shots[i], qs = (s.lines || []).flatMap((ln, l) => { let from = 0; return sentences(ln.text).map(q => { const at = from; from += q.length; return { q, l, at, text: ln.text }; }); });
  const find = (re, ok = () => true) => { for (const { q, l, at, text } of qs) { const m = ok(q) && q.match(re); if (m) return [l, tokens(text.slice(0, at + m.index)).length]; } return null; };
  const red = find(RE.dusk), blue = i === 0 ? find(/\b(?:blue|by day|daytime|noon|midday)\b/i) : find(/\b(?:blue|by day|daytime|noon|midday)\b/i, isDay), before = (a, b) => a[0] - b[0] || a[1] - b[1];
  if (red && blue) return before(blue, red) < 0 ? { id: 'look', turn: red } : { id: 'look', dusk: true, turn: blue };
  if (red) return i === 0 ? { id: 'look', turn: red } : { id: 'look', dusk: true };
  return !blue && ((find(RE.red) && !find(RE.blue)) || (i > 0 && isLow(plan, i))) ? { id: 'look', dusk: true } : { id: 'look' };
}
// the scene of shot i: {id, at: [[line, word], ...] (when its changes begin), and the scene's own options}. then: the scene from line `from` on
export function sceneOf(plan, i) {
  const s = plan.shots[i], t = saidIn(plan)[i], last = i === plan.shots.length - 1, start = [0, 0], { LONG_WAY } = library();
  if (i === 0 || last || sentences(t).every(q => /\?\s*$/.test(q))) return look(plan, i); // a question only asks: nothing is explained yet
  const long = t.split(/[.!?]+/).some(q => LONG_WAY.test(q));
  if (isLow(plan, i) && (lowSun(t) || long || RE.blue.test(t) || !RE.every.test(t))) {
    if (RE.blue.test(t) || THROWN.test(t)) return { id: 'away', at: [where(s, /\bblue\b/i, THROWN)] }; // at the low Sun blue never arrives
    if (long) return { id: 'way', at: [where(s, /\b(?:much )?(?:longer|long|more)\b/i) || start] };
    return RE.red.test(t) ? { id: 'red', at: [where(s, RE.red)] } : { id: 'look', dusk: true };
  }
  if (lowSun(t) && !RE.day.test(t)) return look(plan, i); // the hook's mention of the sunset
  const compares = x => RE.blue.test(x) ? (RE.red.test(x) || RE.than.test(x)) && (THROWN.test(x) || RE.than.test(x)) : RE.red.test(x) && RE.on.test(x);
  if (compares(t)) {
    const n = s.lines.findIndex(l => RE.blue.test(l.text)), two = { id: 'compare', at: [where(s, RE.red) || start, where(s, RE.blue) || start] };
    return n > 0 && RE.every.test(s.lines[0].text) ? { id: 'colours', at: [where(s, RE.every)], from: n, then: two } : two;
  }
  if (RE.blue.test(t) && (RE.eyes.test(t) || RE.wide.test(t) || /\bsky\b/i.test(t))) return { id: 'around', at: [where(s, RE.wide, RE.blue)] };
  if (RE.blue.test(t) && THROWN.test(t)) return { id: 'compare', at: [start, where(s, RE.blue)] };
  if (RE.every.test(t)) return { id: 'colours', at: [where(s, RE.every)] };
  if (RE.eyes.test(t)) return { id: 'around', blue: false, at: [where(s, RE.eyes)] };
  if (THROWN.test(t) || RE.meets.test(t)) return { id: 'bounce', at: [where(s, /\b(?:different|many|all|every|new) (?:directions?|ways)\b/i, THROWN, RE.meets)] };
  return { id: 'look' };
}
const SHOWS = {
  look: c => `one person on a hill looks up at the sky${c.dusk ? `, which is red at sunset${c.turn ? ' and turns back to the blue of day as the line says it' : ''}` : c.turn ? '; the same sky turns from day to a red sunset as the line says it' : ', blue by day'}`,
  colours: () => 'sunlight comes down from the Sun and opens into its colours; names: SUNLIGHT, ITS COLOURS',
  bounce: () => 'close to one molecule of air: sunlight meets it and goes on in many directions; names: SUNLIGHT, AIR',
  compare: () => 'above, red light goes straight past a molecule of air; below, blue light bounces off one in all directions; names: AIR, RED GOES STRAIGHT ON, BLUE BOUNCES EVERYWHERE',
  around: c => `${c.blue === false ? 'light' : 'blue light'} thrown about by the air all over the sky reaches the eyes of one person; names: AIR, ${c.blue === false ? 'SUNLIGHT' : 'BLUE LIGHT'}`,
  way: () => 'the Earth and its air from the side: at noon sunlight has a short way through the air to a person, at sunset a long one; names: NOON, SHORT WAY, SUNSET, LONG WAY THROUGH AIR',
  away: () => 'the Sun is low: on the long way blue light bounces off the air and is gone, red and orange reach the person; names: BLUE BOUNCES AWAY, RED REACHES YOU',
  red: () => 'close to the person: the Sun is low, only red and orange light reaches their face, and the sky turns red; name: RED REACHES YOU',
};
const WHY = "the story of the colour of the sky has the engine's own full-screen scenes", PLACE = 'open_sky';
// two outdoor scenes in a row share their foreground, which then stands still for both (#203, run 20261217-185439: 16 s of 14): every second shot is seen from lower down, whatever is beside it, so a shot made again alone still differs from the next
const OUTDOORS = new Set(['look', 'colours', 'around', 'away', 'red']);
// what shot i is now, from its lines as they are (a director note may have changed them)
export function setScene(plan, i) {
  const s = plan.shots[i], c = sceneOf(plan, i); if (i % 2 && OUTDOORS.has(c.id)) c.near = true; s.scene = c; s.simple = { why: WHY };
  s.idea = `${SIMPLE_IDEA}, READY-MADE, the whole frame is one picture: ${SHOWS[c.id](c)}${c.then ? `. Then: ${SHOWS[c.then.id](c.then)}` : ''}. The names are part of the picture. Nothing else is meant to be in it.`;
  return c;
}
// makes the plan of a sky story the engine's: every shot one of the scenes, no asset or place for a model to draw. Returns true when it did
export function arrangeSky(plan, log = () => {}) {
  const why = notSkyStory(plan); if (why) { if (ASKS.test(saidIn(plan)[0] || '')) log(`sky scenes: not used, ${why}`); return false; }
  plan.assets = [{ id: 'sky', kind: 'prop', description: 'The sky.', w: 820, h: 760, params: [], states: [{}] }]; // no shot shows it: a plan always has a subject, and this one costs no call
  plan.style = { ...plan.style, backgrounds: [{ name: PLACE, description: 'The open sky.' }] }; plan.journey = [];
  for (const [i, s] of plan.shots.entries()) {
    Object.assign(s, { planned_uses: s.uses || [], uses: [], background: PLACE }); if (s.cue) s.cue = { word: s.cue.word }; for (const k of ['see', 'demo', 'view', 'carry', 'stop', 'moved', 'place']) delete s[k];
    const c = setScene(plan, i); log(`shot ${i + 1}: the engine's sky scene "${c.id}"${c.then ? `, then "${c.then.id}"` : ''}, no model call`);
  }
  return true;
}
// the code of a shot that is a sky scene
export function skyCode(c) {
  const at = p => `said(${p[0]}, ${p[1]})`, call = o => { const { id, at: T, turn, then, from, ...own } = o; return `h.sky(${J(id)}, lt, { ...${J(own)}${T ? `, at: [${T.map(p => at(p || [0, 0])).join(', ')}]` : ''}${turn ? `, turn: ${at(turn)}` : ''} });`; };
  return `function draw(ctx, lt, sh, h, kit) {
  // a full-screen scene made by code (engine/sky.js); its changes begin on the words that say them
  const said = (l, k) => { const ln = sh.lines[l], w = ln.words && ln.words[k]; return Math.max(0.15, Math.min((w ? w.start : ln.start + (ln.end - ln.start) * k / Math.max(1, ln.text.split(/\\s+/).length)) - 0.2, sh.dur - 2)); };
  ${c.then ? `if (lt < said(${c.from}, 0) - 0.15) ${call(c)}\n  else ${call(c.then)}` : call(c)}
}`;
}
