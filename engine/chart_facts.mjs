// cutroom-v2 #155: a declared chart says things about the world ("LUNGS has less OXYGEN PRESSURE than LEGS"), and a model that puts the
// places at the wrong end of the axis says them backwards. Runs 20261214-054551 (DeepSeek) and -060500 (MiniMax): five of eight charts
// were drawn with the places the wrong way round and every review passed them. Here a chart becomes plain sentences, one small model
// call judges them against the script's lines and the facts (the judge must QUOTE what it relies on, and the quote is looked for in
// the lines and facts: a verdict "false" with no real quote is no verdict), and code settles what is left: swap two places, or drop
// the chart. A chart never ends a run. The same sentences go to the reviewer (src/review.ts) beside the frames.

import { CHART_SHAPES } from './plan_checks.mjs';
const text = v => (typeof v === 'string' ? v.trim() : '');
const num = v => (Number.isFinite(+v) && v !== null && v !== '' ? +v : null);
const obj = v => v && typeof v === 'object' && !Array.isArray(v);
const norm = s => String(s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}'\s]/gu, ' ').replace(/\s+/g, ' ').trim();

// a line given as points: sorted [x, y] pairs, or [] (named shapes have none)
const pointsOf = line => (Array.isArray(line?.points) ? line.points.filter(q => Array.isArray(q) && q.length === 2 && num(q[0]) != null && num(q[1]) != null).map(q => [+q[0], +q[1]]).sort((a, b) => a[0] - b[0]) : []);
// the way a line climbs: 'up', 'down', 'hump' or null (unclear: it turns more than once, or hardly moves)
export function directionOf(line) {
  const pts = pointsOf(line);
  if (pts.length > 1) {
    const d = pts.at(-1)[1] - pts[0][1], top = Math.max(...pts.map(q => q[1])), steady = sign => pts.every((q, i) => i === 0 || sign * (q[1] - pts[i - 1][1]) >= -0.03);
    return d > 0.1 && steady(1) ? 'up' : d < -0.1 && steady(-1) ? 'down' : top - Math.max(pts[0][1], pts.at(-1)[1]) > 0.1 ? 'hump' : null;
  }
  const s = line?.shape; return ['rise', 's-curve', 'levels-off', 'speeds-up'].includes(s) ? 'up' : ['fall', 'dies-away'].includes(s) ? 'down' : s === 'hump' ? 'hump' : null;
}
// the height of a points line at u (0 to 1 along the bottom): null when it has no points there
function heightAt(line, u) {
  const pts = pointsOf(line); if (pts.length < 2 || u < pts[0][0] || u > pts.at(-1)[0]) return null;
  const j = Math.max(1, pts.findIndex(q => q[0] >= u)), [x0, y0] = pts[j - 1], [x1, y1] = pts[j]; return x1 === x0 ? y1 : y0 + (y1 - y0) * (u - x0) / (x1 - x0);
}
// what a points line does between two places: 'up', 'down' or null (flat, or it turns)
function stretch(line, u0, u1) {
  const ys = [u0, ...pointsOf(line).filter(q => q[0] > u0 && q[0] < u1).map(q => q[0]), u1].map(u => heightAt(line, u)); if (ys.some(y => y == null)) return null;
  const d = ys.at(-1) - ys[0]; return d > 0.05 && ys.every((y, i) => i === 0 || y >= ys[i - 1] - 0.02) ? 'up' : d < -0.05 && ys.every((y, i) => i === 0 || y <= ys[i - 1] + 0.02) ? 'down' : null;
}

// how high a line stands at u (0 to 1 along the bottom), as the stage draws it (stage_asset.html curveOf): a points line, or a named shape
const SHAPES = { rise: u => u, fall: u => 1 - u, 'levels-off': u => (1 - Math.exp(-4 * u)) / (1 - Math.exp(-4)), 'speeds-up': u => (Math.exp(3 * u) - 1) / (Math.exp(3) - 1), 'dies-away': u => (Math.exp(-4 * u) - Math.exp(-4)) / (1 - Math.exp(-4)), hump: u => Math.exp(-(((u - 0.5) / 0.2) ** 2) / 2) };
function levelAt(line, u) {
  const pts = pointsOf(line);
  if (pts.length > 1) return u <= pts[0][0] ? pts[0][1] : u >= pts.at(-1)[0] ? pts.at(-1)[1] : heightAt(line, u);
  if (line?.shape === 's-curve') { const m = Math.min(0.9, Math.max(0.1, +line.mid || 0.4)), g = v => v ** 2.7 / (v ** 2.7 + m ** 2.7); return g(u) / g(1); }
  return SHAPES[line?.shape]?.(u) ?? null;
}
// #193: the shape of the one line a chart draws, measured on the curve itself, in words for the reviewer; null unless it is a rising S (a chart with
// another number of lines, a line that moves or falls, any other curve). S: both ends almost flat beside its steepest part, which is in the middle
export function drawnShape(chart) {
  const l = obj(chart) && !chart.shift && Array.isArray(chart.lines) && chart.lines.length === 1 ? chart.lines[0] : null; if (!l) return null;
  const h = Array.from({ length: 21 }, (_, i) => levelAt(l, i / 20)); if (h.some(v => v == null)) return null;
  const steps = h.slice(1).map((v, i) => v - h[i]), top = Math.max(...steps), at = steps.indexOf(top), flat = (a, b) => (a + b) / 2 < 0.4 * top;
  if (h[20] - h[0] < 0.5 || steps.some(s => s < -0.005) || !flat(steps[0], steps[1]) || !flat(steps[18], steps[19]) || at < 4 || at > 15) return null;
  return { shape: 's-curve', text: 'The line is S-shaped (sigmoidal): it starts almost flat, is steepest in the middle and levels off toward its top end.' };
}
// a fact error that says only "the curve is not S-shaped", read as whole sentences: one shot and its time; maybe what the chart declares; the curve
// lacks the S; true: the curve is an S (and maybe that another condition has a shifted curve, which is no fault of this one). Anything else in it,
// or any other wording, is no match: a word list let through a missing curve, a wrong axis and a second fault
const S_WORD = "(?:s-?shaped?|s-curve|s|sigmoid(?:al)?)", PART = "(?:(?:a|an|the|its) )?(?:(?:flat|slow) (?:start|beginning)|steep(?:er|est)? (?:middle|centre|center)(?: (?:section|part|portion|region))?|(?:(?:flat|flattening|upper|top) ){0,2}plateau)";
const PARTS = `(?: with ${PART}(?:(?: and|,|, and) ${PART})*)?`, CURVE = "(?:the |a )?(?:(?:drawn|plotted|shown) )?(?:curve|line)(?: (?:drawn|plotted|shown))?";
const CLIMB = "(?:(?:just |simply |only )?rises(?: (?:smoothly|steadily|evenly))?(?: from the origin)?(?:,? and|,? but|,) )?";
const LACKS = `(?:(?:lacks|has no|does not have|doesn't have|does not show|doesn't show|never shows|shows no|is missing) (?:(?:the|a|an|any) )?(?:(?:reference's|expected|required|real) )?${S_WORD}(?: (?:shape|form))?|(?:is not|isn't|does not look|doesn't look) (?:an? )?${S_WORD})`;
const SHOT_AT = /^\s*shot\s+\d+\s*(?:,\s*(?:\d+(?:\.\d+)?\s*(?:-|–|to)\s*)?(?:\d+(?:\.\d+)?\s*s(?:ec(?:ond)?s?)?|\d+\.\d+)\s*)?:\s*/i;
export function falseShapeError(error, chart) {
  const e = String(error || ''), head = SHOT_AT.exec(e), [claim, truth, more] = e.slice(head?.[0].length).split(/;\s*true\s*:\s*/i); if (!drawnShape(chart) || !head || !truth || more !== undefined) return false;
  const tidy = t => t.toLowerCase().replace(/[’‘]/g, "'").replace(/["“”]/g, '').replace(/\s+/g, ' ').trim().replace(/\.$/, ''), esc = t => tidy(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const { x, y } = chart, says = `(?:the chart (?:declares|says) (?:that )?the (?:line|curve) (?:runs|goes|rises) from ${esc(text(y?.low) || 'LOW')} (?:to|toward) ${esc(text(y?.high) || 'HIGH')} as ${esc(text(x?.name))} (?:rises|goes|runs|increases) from ${esc(text(x?.low) || 'LOW')} (?:to|toward) ${esc(text(x?.high) || 'HIGH')},? (?:but|yet|while) )?`;
  return new RegExp(`^${says}${CURVE} ${CLIMB}${LACKS}${PARTS}$`).test(tidy(claim))
    && new RegExp(`^(?:the |a )?(?:(?:(?:oxygen|oxy)?[-–]?ha?emoglobin|oxygen|dissociation|saturation|binding|drawn|plotted|real|correct) ){0,3}curve (?:is|must be|should be) (?:an? )?${S_WORD}${PARTS}(?:,? and the [a-z-]+(?: [a-z]+)? is represented by a right-shifted curve(?: with reduced affinity)?)?$`).test(tidy(truth));
}
// true when a correction of the chart's lines asks for the shape the line already has (and so changes nothing)
export const sameShape = (lines, chart) => { const d = drawnShape(chart); return !!d && Array.isArray(lines) && lines.length > 0 && lines.every(l => obj(l) && Object.keys(l).every(k => k === 'shape') && (l.shape == null || l.shape === d.shape)); };

// the dot's one move in words, worked out here from the places, the line's shape and the axis ends (the stage moves the dot from the first
// place to the last along the line): where it starts, where it ends and what the upright axis reads at each. null when there is no such move
export function dotMove(chart) {
  const c = obj(chart) ? chart : {}, dot = text(c.dot), lines = Array.isArray(c.lines) ? c.lines : [], Y = text(c.y?.name);
  const places = (Array.isArray(c.x?.places) ? c.x.places : []).filter(q => text(q?.name) && num(q?.at) != null);
  if (chart?.shift) return null; // the dot stays at its place and the line moves (shiftMove)
  if (!dot || !Y || lines.length !== 1 || places.length < 2) return null;
  const ylo = text(c.y?.low) || 'LOW', yhi = text(c.y?.high) || 'HIGH', word = v => (v == null ? null : v < 0.3 ? ylo : v > 0.7 ? yhi : `half way between ${ylo} and ${yhi}`);
  const a = places[0], b = places.at(-1), la = word(levelAt(lines[0], +a.at)), lb = word(levelAt(lines[0], +b.at));
  return la && lb && la !== lb ? { dot, Y, from: text(a.name), to: text(b.name), start: la, end: lb } : null;
}

// what a declared chart claims, one claim per sentence: {kind: 'x' | 'y' | 'curve', text}. Every sentence is about the axis ends AS WRITTEN
// (the left end is x.low, the right end x.high), so an axis drawn the other way round never contradicts itself. x: a place is nearer the
// right end than the next; y: where a single line stands at the two places; curve: which way the line goes (whole, and between places
// when it is given as points), and nothing for a line that turns more than once
export function chartClaims(chart) {
  const c = obj(chart) ? chart : {}, X = text(c.x?.name), Y = text(c.y?.name), out = [];
  if (!X || !Y) return out;
  const lo = text(c.x?.low) || 'LOW', hi = text(c.x?.high) || 'HIGH', ylo = text(c.y?.low) || 'LOW', yhi = text(c.y?.high) || 'HIGH', lines = Array.isArray(c.lines) ? c.lines : [];
  const places = (Array.isArray(c.x?.places) ? c.x.places : []).filter(q => text(q?.name) && num(q?.at) != null).sort((a, b) => a.at - b.at);
  const one = lines.length === 1 ? lines[0] : null, said = (l, t) => (text(l?.name) && lines.length > 1 ? `${t} (the line ${text(l.name)})` : t);
  for (let i = 1; i < places.length; i++) {
    const a = places[i - 1], b = places[i], an = text(a.name), bn = text(b.name);
    out.push({ kind: 'x', text: `On the chart, ${bn} is nearer ${hi} than ${an} is (the bottom axis, ${X}, runs from ${lo} at its left end to ${hi} at its right end).` });
    if (one) {
      const ya = heightAt(one, a.at), yb = heightAt(one, b.at), d = ya != null && yb != null ? yb - ya : { up: 1, down: -1 }[directionOf(one)] || 0;
      if (Math.abs(d) > 0.05) out.push({ kind: 'y', text: `On the chart, the line stands nearer ${d > 0 ? ylo : yhi} at ${an} than at ${bn} (the upright axis, ${Y}, runs from ${ylo} at the bottom to ${yhi} at the top).` });
      const st = stretch(one, a.at, b.at); if (st) out.push({ kind: 'curve', text: `On the chart, between ${an} and ${bn} the line goes ${st === 'up' ? `up toward ${yhi}` : `down toward ${ylo}`}.` });
    }
  }
  lines.forEach(l => {
    const d = directionOf(l);
    if (d === 'up') out.push({ kind: 'curve', text: said(l, `On the chart, the line goes from ${ylo} toward ${yhi} as it goes from ${lo} toward ${hi} (${Y} against ${X})`) + '.' });
    else if (d === 'down') out.push({ kind: 'curve', text: said(l, `On the chart, the line goes from ${yhi} toward ${ylo} as it goes from ${lo} toward ${hi} (${Y} against ${X})`) + '.' });
    else if (d === 'hump') out.push({ kind: 'curve', text: said(l, `On the chart, the line first goes up toward ${yhi} and then comes down again as it goes from ${lo} toward ${hi} (${Y} against ${X})`) + '.' });
  });
  const mv = dotMove(c), cand = obj(c.simple) && obj(c.simple.candidate) ? c.simple.candidate : null, d0 = directionOf(lines[0]);
  if (cand && (d0 === 'up' || d0 === 'down')) {
    out.push({ kind: 'means', text: `On the chart, the line goes ${d0 === 'up' ? `up toward ${yhi}` : `down toward ${ylo}`} as ${X} goes from ${lo} toward ${hi}. The sentence "${cand.means}" says the same about the line as that does.` });
    [[cand.marks[0], 'low', lo, 0.05], [cand.marks[1], 'high', hi, 0.95]].forEach(([m, end, xw, u]) => out.push({ kind: 'mark', text: `On the chart, the label "${m}" is put at the ${end} end of ${X} (the end called ${xw}), where the line reads ${heightWord(lines[0], u, ylo, yhi)} on ${Y}. The label says what is the case at that end, so it fits that end.` }));
  }
  const up = directionOf(lines[0]); if (c.shift && places[0] && (up === 'up' || up === 'down')) out.push({ kind: 'dot', text: `On the chart, the line moves to the ${c.shift.way}, so at ${text(places[0].name)} ${Y} goes ${(up === 'up') === (c.shift.way === 'right') ? `down, toward ${ylo}` : `up, toward ${yhi}`}.` });
  if (mv) out.push({ kind: 'dot', text: `On the chart, the dot (${mv.dot}) starts at ${mv.from}, where ${mv.Y} is ${mv.start}, and ends at ${mv.to}, where ${mv.Y} is ${mv.end}. What the shot shows last is the dot at ${mv.to}, with ${mv.Y} ${mv.end}.` });
  return out;
}
export const chartSentences = chart => chartClaims(chart).map(q => q.text);

// the two places swapped along the axis (their names stay in order): the right order when exactly two are declared
export function swappedPlaces(chart) {
  const pl = chart?.x?.places; if (!Array.isArray(pl) || pl.length !== 2 || pl.some(q => num(q?.at) == null)) return null;
  const c = structuredClone(chart); [c.x.places[0].at, c.x.places[1].at] = [pl[1].at, pl[0].at]; return c;
}

// the judge's answer as checks: [{n, kind, sentence, verdict: 'true' | 'false' | 'unknown', quote, say}]. A "false" or "true" needs a
// quote that is really in the lines or the facts; without one it is "unknown" and never moves the chart
export function readVerdicts(raw, claims, { lines = [], facts = [] } = {}) {
  const source = norm([...lines, ...facts].join(' ')), list = Array.isArray(raw?.checks) ? raw.checks : [];
  return claims.map((q, i) => {
    // a verdict may be written true / "True " / " false"; a quote may come with its line number ("Line 1: ...", "(line 1)")
    const r = list.find(x => +x?.n === i + 1) || {}, v = String(r.verdict ?? '').trim().toLowerCase(), quote = text(r.quote).replace(/\(\s*lines?\s*\d+\s*\)|\blines?\s*\d+\s*[:.)-]/gi, ' ').replace(/\s+/g, ' ').trim(), found = norm(quote).length >= 12 && source.includes(norm(quote));
    const verdict = (v === 'true' || v === 'false') && found ? v : 'unknown';
    return { n: i + 1, kind: q.kind, sentence: q.text, verdict, quote: found ? quote : '', say: text(r.say), ...(verdict !== r.verdict && v ? { was: v } : {}) };
  });
}

// the chart is right only when the judge said true about exactly it (a real quote), about the order of every pair of places too, and false
// about nothing: the curve's sentence stays true when the places are swapped, so it alone proves nothing
export const judgedRight = checks => checks.some(q => q.verdict === 'true') && checks.every(q => q.verdict !== 'false' && (q.kind !== 'x' || q.verdict === 'true'));

// what to do with a chart whose sentences were judged: keep it (nothing false), swap its two places when the bottom-axis sentence is false
// and the swapped order was not called false before (tried: the declarations called false; the caller judges the swap), else drop it
export function settleChart(chart, checks, tried = new Set()) {
  if (checks.unreadable) return { action: 'drop', chart: null, wrong: [{ sentence: 'the judge answered twice in a form that could not be read, so nothing about the chart was checked', quote: '', say: '' }] };
  const wrong = checks.filter(q => q.verdict === 'false');
  if (!wrong.length) return { action: 'keep', chart };
  const swapped = swappedPlaces(chart);
  if (swapped && wrong.some(q => q.kind === 'x') && !tried.has(JSON.stringify(swapped))) return { action: 'swap', chart: swapped, wrong };
  return { action: 'drop', chart: null, wrong };
}

// the message that sends a contradicted chart back once, with the right order when there are two places
export function contradiction(shot, chart, checks) {
  if (checks.unreadable) return `shot ${shot}'s chart could not be checked against the script and the facts (the check answered twice in a form nobody could read): make every sentence about it plainly true to the script and the facts, or take the chart out.`;
  const wrong = checks.filter(q => q.verdict === 'false'), s = settleChart(chart, checks);
  const way = s.action === 'swap' ? ` The places are the wrong way round: ${s.chart.x.places.map(q => `"${q.name}" at ${q.at}`).join(' and ')} is the right order ("at" is how much of the bottom axis is in that place, the more the further right).` : ' Change the places, the names or the line so every sentence is true, or take the chart out.';
  return `shot ${shot}'s chart says what the script and the facts contradict: ${wrong.map(q => `${q.sentence.replace(/\.$/, '')} is false${q.say ? `: ${q.say}` : ''} (${q.quote ? `"${q.quote}"` : 'see the facts'})`).join(' ')}${way}`;
}

// the shots' own words and the facts, for the judge
export function judgeInput(chart, { lines = [], facts = [], shot = [] } = {}) {
  const claims = chartClaims(chart), own = claims.some(q => q.kind === 'dot') && shot.length ? `THIS SHOT'S OWN LINES (in the order they are said; the sentence about where the dot ends is judged against what these say happens last)\n${shot.map(l => `- ${l}`).join('\n')}\n\n` : '';
  return { claims, user: `SCRIPT LINES (every line the reel says)\n${lines.map(l => `- ${l}`).join('\n')}\n\n${own}FACTS\n${facts.map(f => `- ${f}`).join('\n')}\n\nSENTENCES ABOUT THE CHART\n${claims.map((q, i) => `${i + 1}. ${q.text}`).join('\n')}\n\nReturn only the JSON object.` };
}

// the chart a notes round or a template round keeps: {shot, key, chart} saved when it was judged right; it is kept only while the
// shot's own lines and the facts are the ones it was judged against
export const chartKey = (shotLines, facts) => { let h = 5381; for (const ch of norm(['chart-v2', ...shotLines, '|', ...facts].join(' '))) h = ((h << 5) + h + ch.charCodeAt(0)) | 0; return String(h >>> 0); };
export function keptChart(saved, shots, facts) {
  if (!obj(saved) || !obj(saved.chart) || !Number.isInteger(saved.shot)) return null;
  const s = shots[saved.shot]; if (!s) return null;
  return saved.key === chartKey((s.lines || []).map(l => l.text), facts) ? saved : null;
}

// a director's correction of a chart (review notes: {"x": {"places": [...]}, "dot": "..."}): its fields replace the declared ones
export function applyChartNote(chart, note) {
  if (!obj(note) || !obj(chart)) return null;
  const c = structuredClone(chart);
  for (const k of ['x', 'y']) if (obj(note[k])) {
    c[k] = { ...(c[k] || {}) };
    for (const f of ['name', 'low', 'high']) if (text(note[k][f])) c[k][f] = text(note[k][f]);
    if (k === 'x' && note.x.places !== undefined) {
      // a place that is no {name, at} makes the whole note unusable, never a chart with fewer places
      if (!Array.isArray(note.x.places) || !note.x.places.every(q => text(q?.name) && num(q?.at) != null)) return null;
      c.x.places = note.x.places.map(q => ({ name: text(q.name), at: +q.at }));
    }
  }
  // a line's shape (the named shapes only) is corrected by its place in the list; the points of a line given a shape are dropped
  if (Array.isArray(note.lines)) note.lines.forEach((l, i) => { if (obj(l) && CHART_SHAPES.includes(l.shape) && obj(c.lines?.[i])) { c.lines = c.lines.map(x => ({ ...x })); c.lines[i].shape = l.shape; delete c.lines[i].points; } });
  if (text(note.dot)) c.dot = text(note.dot);
  if (obj(c.simple)) return simpleChart(c, false); // a corrected line leaves no old marks or sentence behind
  return c;
}

// #176: the simple form of a chart. When the judge refuses an animated chart (its places, dot or movement false, or no readable answer twice) the
// engine does not trust the model's words any more: code draws the same axes and line as a still picture. Two fixed marks near the two ends of
// the line, each with the word the upright axis reads there, and one sentence made from the axis names, their end words and which way the line goes,
// so none of it can contradict the line. null when the line has no one clear way (a hump, a turn, two lines): then there is no simple chart.
// The model's own words for it, when the plan gave them: "means" (one everyday sentence, at most 12 words) and "marks" (two labels, at most 5 words: the brief said 4 but its own example has 5)
export function simpleTexts(chart) {
  const m = text(chart?.means), k = Array.isArray(chart?.marks) ? chart.marks.map(text) : [], n = t => t.split(/\s+/).filter(Boolean).length;
  return m && n(m) <= 12 && k.length === 2 && k.every(t => t && n(t) <= 5) ? { means: m.replace(/^./, c => c.toUpperCase()), marks: k } : null;
}
// The code form needs no judge but the line: marks "LITTLE <X>" with the low word under it and "LOTS OF <X>" with the high word, and no sentence. With
// the model's words as a candidate the judge is asked about them too (the text claims); only the ones judged true are used (useTexts)
// what the upright axis reads where the line stands at u, in the axis's own words (low under 0.3, high over 0.7, else IN BETWEEN)
const heightWord = (line, u, ylo, yhi) => { const v = levelAt(line, u); return v == null ? '' : v < 0.3 ? ylo : v > 0.7 ? yhi : 'IN BETWEEN'; };
// one end of the bottom axis and what the line reads there: "START: HOT"; the word once where both are the same ("FULL")
const endLabel = (end, h) => (!h || h.toUpperCase() === end.toUpperCase() ? end : `${end}: ${h}`).toUpperCase();
export function simpleChart(chart, withTexts = true) {
  const c = obj(chart) ? chart : {}, X = text(c.x?.name), Y = text(c.y?.name), lines = Array.isArray(c.lines) ? c.lines : [];
  if (!X || !Y || lines.length !== 1) return null;
  const d = directionOf(lines[0]); if (d !== 'up' && d !== 'down') return null;
  const lo = text(c.x?.low) || 'LOW', hi = text(c.x?.high) || 'HIGH', ylo = text(c.y?.low) || 'LOW', yhi = text(c.y?.high) || 'HIGH';
  const l = pointsOf(lines[0]).length > 1 ? { points: pointsOf(lines[0]) } : { shape: lines[0].shape, ...(num(lines[0].mid) != null ? { mid: +lines[0].mid } : {}) }, cand = withTexts ? simpleTexts(c) : null;
  return { x: { name: X, low: lo, high: hi }, y: { name: Y, low: ylo, high: yhi }, lines: [l],
    simple: { marks: [{ at: 0.05, label: endLabel(lo, heightWord(l, 0.05, ylo, yhi)) }, { at: 0.95, label: endLabel(hi, heightWord(l, 0.95, ylo, yhi)) }], says: '', ...(cand ? { candidate: cand } : {}) } };
}
// the simple chart with the words the judge called true put in (the sentence; the two marks only together) and the candidate taken off
export function useTexts(simple, checks) {
  const cand = simple?.simple?.candidate, ok = k => checks.filter(q => q.kind === k);
  const c = structuredClone(simple); delete c.simple.candidate; if (!cand) return { chart: c, means: false, marks: false };
  const means = ok('means').some(q => q.verdict === 'true') && !ok('means').some(q => q.verdict === 'false'), marks = ok('mark').length === 2 && ok('mark').every(q => q.verdict === 'true');
  if (means) c.simple.says = cand.means;
  if (marks) c.simple.plainMarks = structuredClone(c.simple.marks); // the code-made ones, for when the model's labels find no free place
  if (marks) c.simple.marks = c.simple.marks.map((m, n) => ({ ...m, label: cand.marks[n].toUpperCase() }));
  return { chart: c, means, marks };
}
const FLIPPED = { rise: 'fall', 'levels-off': 'dies-away', 's-curve': 'fall', 'speeds-up': 'fall', fall: 'rise', 'dies-away': 'levels-off' };
// the same simple chart with its line going the other way (the facts say the line goes the other way), or null
export function flippedSimple(chart) {
  const l = chart?.lines?.[0], pts = pointsOf(l); if (!l) return null;
  const line = pts.length > 1 ? { points: pts.map(([a, b]) => [a, 1 - b]) } : FLIPPED[l.shape] ? { shape: FLIPPED[l.shape] } : null;
  return line ? simpleChart({ ...chart, lines: [line] }, false) : null;
}
