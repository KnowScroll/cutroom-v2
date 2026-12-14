// cutroom-v2 #155: a declared chart says things about the world ("LUNGS has less OXYGEN PRESSURE than LEGS"), and a model that puts the
// places at the wrong end of the axis says them backwards. Runs 20261214-054551 (DeepSeek) and -060500 (MiniMax): five of eight charts
// were drawn with the places the wrong way round and every review passed them. Here a chart becomes plain sentences, one small model
// call judges them against the script's lines and the facts (the judge must QUOTE what it relies on, and the quote is looked for in
// the lines and facts: a verdict "false" with no real quote is no verdict), and code settles what is left: swap two places, or drop
// the chart. A chart never ends a run. The same sentences go to the reviewer (src/review.ts) beside the frames.

const text = v => (typeof v === 'string' ? v.trim() : '');
const num = v => (Number.isFinite(+v) && v !== null && v !== '' ? +v : null);
const obj = v => v && typeof v === 'object' && !Array.isArray(v);
const norm = s => String(s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}'\s]/gu, ' ').replace(/\s+/g, ' ').trim();

// the way a line climbs: 'up', 'down', 'hump' or null (unclear)
export function directionOf(line) {
  const pts = Array.isArray(line?.points) ? line.points.filter(q => Array.isArray(q) && q.length === 2 && num(q[0]) != null && num(q[1]) != null).sort((a, b) => a[0] - b[0]) : [];
  if (pts.length > 1) { const d = pts.at(-1)[1] - pts[0][1], top = Math.max(...pts.map(q => q[1])); return d > 0.1 ? 'up' : d < -0.1 ? 'down' : top - Math.max(pts[0][1], pts.at(-1)[1]) > 0.1 ? 'hump' : null; }
  const s = line?.shape; return ['rise', 's-curve', 'levels-off', 'speeds-up'].includes(s) ? 'up' : ['fall', 'dies-away'].includes(s) ? 'down' : s === 'hump' ? 'hump' : null;
}

// what a declared chart claims, one claim per sentence: {kind: 'x' | 'y' | 'curve', text}. x: a place has less of the bottom axis than
// the next; y: it shows less of the upright axis (only for one rising or falling line); curve: which way the line goes
export function chartClaims(chart) {
  const c = obj(chart) ? chart : {}, X = text(c.x?.name), Y = text(c.y?.name), out = [];
  if (!X || !Y) return out;
  const lo = text(c.x?.low) || 'LOW', hi = text(c.x?.high) || 'HIGH', lines = Array.isArray(c.lines) ? c.lines : [];
  const places = (Array.isArray(c.x?.places) ? c.x.places : []).filter(q => text(q?.name) && num(q?.at) != null).sort((a, b) => a.at - b.at);
  const one = lines.length === 1 ? directionOf(lines[0]) : null;
  for (let i = 1; i < places.length; i++) {
    const a = text(places[i - 1].name), b = text(places[i].name);
    out.push({ kind: 'x', text: `On the chart, ${a} has less ${X} than ${b} (the bottom axis runs from ${lo} at the left to ${hi} at the right, and ${a} is nearer ${lo}).` });
    if (one === 'up' || one === 'down') out.push({ kind: 'y', text: `On the chart, ${a} shows ${one === 'up' ? 'less' : 'more'} ${Y} than ${b}.` });
  }
  lines.forEach(l => {
    const d = directionOf(l), who = text(l?.name) ? ` (the line ${text(l.name)})` : '';
    if (d === 'up') out.push({ kind: 'curve', text: `On the chart, more ${X} goes with more ${Y}${who}.` });
    else if (d === 'down') out.push({ kind: 'curve', text: `On the chart, more ${X} goes with less ${Y}${who}.` });
    else if (d === 'hump') out.push({ kind: 'curve', text: `On the chart, ${Y} first rises and then falls as ${X} grows${who}.` });
  });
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
    const r = list.find(x => +x?.n === i + 1) || {}, v = String(r.verdict || '').toLowerCase(), quote = text(r.quote), found = norm(quote).length >= 12 && source.includes(norm(quote));
    const verdict = (v === 'true' || v === 'false') && found ? v : 'unknown';
    return { n: i + 1, kind: q.kind, sentence: q.text, verdict, quote: found ? quote : '', say: text(r.say), ...(verdict !== r.verdict && v ? { was: v } : {}) };
  });
}

// what to do with a chart whose sentences were judged. two places whose order is wrong (the bottom-axis sentence false, nothing else but
// the places' own upright-axis sentence false) are swapped; any other contradiction takes the chart out
export function settleChart(chart, checks) {
  const wrong = checks.filter(q => q.verdict === 'false');
  if (!wrong.length) return { action: 'keep', chart };
  const swapped = swappedPlaces(chart);
  if (swapped && wrong.some(q => q.kind === 'x') && wrong.every(q => q.kind !== 'curve') && !checks.some(q => q.kind === 'y' && q.verdict === 'true')) return { action: 'swap', chart: swapped, wrong };
  return { action: 'drop', chart: null, wrong };
}

// the message that sends a contradicted chart back once, with the right order when there are two places
export function contradiction(shot, chart, checks) {
  const wrong = checks.filter(q => q.verdict === 'false'), s = settleChart(chart, checks);
  const way = s.action === 'swap' ? ` The places are the wrong way round: ${s.chart.x.places.map(q => `"${q.name}" at ${q.at}`).join(' and ')} is the right order ("at" is how much of the bottom axis is in that place, the more the further right).` : ' Change the places, the names or the line so every sentence is true, or take the chart out.';
  return `shot ${shot}'s chart says what the script and the facts contradict: ${wrong.map(q => `${q.sentence} is false${q.say ? `: ${q.say}` : ''} (${q.quote ? `"${q.quote}"` : 'see the facts'})`).join(' ')}${way}`;
}

// the shots' own words and the facts, for the judge
export function judgeInput(chart, { lines = [], facts = [] } = {}) {
  const claims = chartClaims(chart);
  return { claims, user: `SCRIPT LINES (every line the reel says)\n${lines.map(l => `- ${l}`).join('\n')}\n\nFACTS\n${facts.map(f => `- ${f}`).join('\n')}\n\nSENTENCES ABOUT THE CHART\n${claims.map((q, i) => `${i + 1}. ${q.text}`).join('\n')}\n\nReturn only the JSON object.` };
}

// the chart a notes round or a template round keeps: {shot, key, chart} saved when it was judged right; it is kept only while the
// shot's own lines and the facts are the ones it was judged against
export const chartKey = (shotLines, facts) => { let h = 5381; for (const ch of norm([...shotLines, '|', ...facts].join(' '))) h = ((h << 5) + h + ch.charCodeAt(0)) | 0; return String(h >>> 0); };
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
  if (Array.isArray(note.lines) && note.lines.length) c.lines = note.lines.filter(obj);
  if (text(note.dot)) c.dot = text(note.dot);
  return c;
}
