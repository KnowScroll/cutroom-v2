// cutroom-v2 #183: ready-made drawings of common things and places. Run 20261215 showed what a small model draws for them: haemoglobin pockets
// that look like eyes, balloon lungs, a brick wall for "lungs". The engine draws them instead, and the model only places and animates them.
// Each THING has an id, the names it answers to, its box, its params (fixed meanings) and a draw; each PLACE has an id, its names and a draw
// that fills the whole frame and moves by itself on lt. Colours come from the kit's palette by name (hero, hero2, follow, other, strong, ink,
// paper), with a fallback for a palette that has no such name; p.line is the outline width (7 by default, 0 for none: the parts are then
// told apart by a darker edge of their own colour), so a template that does not draw in ink can use them too.
// A classic script after stage_asset.html's own (it uses ctx, pal, cache, rng, mix, rgba, clamp, lerp, W, H, HK), and after ink.js. At load it
// only defines things: engine/ready.mjs reads the names and params from here in Node (no canvas call runs at load), and nothing is drawn or
// replaced until window.useReady(spec) is called (asset_reel.mjs does so for a template whose checks say "ready drawings: on").
'use strict';
(() => {
const T2 = Math.PI * 2, mod = (a, n) => ((a % n) + n) % n;
const num = (v, d) => (v == null || !Number.isFinite(+v) ? d : +v), fit = (v, d, lo, hi) => Math.max(lo, Math.min(hi, num(v, d)));
// a value that goes round: past either end it comes back in at the other (a longitude, a phase)
const wrapTo = (v, d, lo, hi) => lo + mod(num(v, d) - lo, hi - lo);

// ---------- matching a name: in code, never by asking the model ----------
// An asset id or a background name is split into words. A few filler words may stand around the name ("the", "human", "molecule"); anything
// else means it is another thing ("heart_shaped_box", "lung_cancer_chart", "muscle_car"). In doubt: no match, and the model draws as before.
const words = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
const FILLER = new Set(['the', 'a', 'an', 'my', 'your', 'human', 'single', 'one', 'whole', 'main', 'hero']);
const PLACE_FILLER = new Set([...FILLER, 'inside', 'in', 'interior', 'of', 'view', 'place', 'scene', 'background', 'bg', 'cutaway', 'wall', 'walls']);
const named = (w, names, filler) => { const rest = w.filter(x => !filler.has(x)).join(' '); return names.some(n => n === rest); };
// What a thing cannot show: if the plan's own id, description, params or states name one of these, the model draws it as before.
// A word ending in * is a stem (squeez* hits squeezes and squeezing); a longer entry is a phrase; any other word must match whole.
const cannotShow = (a, list, except) => {
  let text = ' ' + words(JSON.stringify({ id: a.id, description: a.description, params: a.params, states: a.states })).join(' ') + ' ';
  for (const e of except || []) text = text.split(' ' + e + ' ').join(' '); // a phrase that holds a word but means nothing the drawing lacks ("above the diaphragm")
  return (list || []).find(e => text.includes(' ' + e.replace(/\*$/, '') + (e.endsWith('*') ? '' : ' '))) || null;
};

// why a thing that belongs to one story only may not be used in this plan: {needs} (the lines never say it) or {word} (the lines or the asset say it), or null
const offStory = (st, a, shots) => {
  const text = words(shots.join(' ')).join(' '), own = words(JSON.stringify({ id: a.id, description: a.description, params: a.params, states: a.states })).join(' ');
  const miss = st.needs.find(([, re]) => !re.test(text)) || (st.first[1].test(words(shots[0]).join(' ')) ? null : st.first); if (miss) return { needs: miss[0] };
  const bad = `${text} | ${own}`.replace(st.spare, ' ').match(st.not) || own.match(st.own); return bad ? { word: bad[0] } : null;
};

const THINGS = {}, PLACES = {};
const thing = (id, o) => (THINGS[id] = { id, ...o });
const place = (id, o) => (PLACES[id] = { id, ...o });

// ---------- drawing helpers ----------
let LW = 7;
// the look: 'ink' (an outline of LW px around every part, the default) or 'soft' (flat vector art with no outline, lit from the right, a soft
// halo: the kurzgesagt look; its colours come from the kit's palette: tag_<the plan's asset id or the library id> for a thing's own colour)
let LOOK = 'ink', ASSET = null;
const soft = () => LOOK === 'soft';
const tagc = (id, d) => pal('tag_' + (ASSET || id), pal('tag_' + id, d));
const INK = '#1d1a4a', PAPER = '#fffaf0';
const ink = () => pal('ink', INK), paper = () => pal('paper', PAPER), C = (n, d) => pal(n, d);
const hue = (name, tint, t) => mix(C(name, tint), t < 0 ? ink() : paper(), Math.abs(t));
const oval = (x, y, rx, ry = rx, a = 0) => { const p = new Path2D(); p.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), a, 0, T2); return p; };
const box = (x, y, w, h, r) => { const p = new Path2D(); p.roundRect(x, y, Math.max(0.01, w), Math.max(0.01, h), Math.max(0, Math.min(r, w / 2, h / 2))); return p; };
// a closed smooth path through the points
function smooth(pts) {
  const p = new Path2D(), n = pts.length, P = i => pts[mod(i, n)];
  p.moveTo(...P(0));
  for (let i = 0; i < n; i++) { const a = P(i - 1), b = P(i), c = P(i + 1), d = P(i + 2); p.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]); }
  p.closePath(); return p;
}
const stroke = (path, w, c) => { if (w <= 0) return; ctx.lineWidth = w; ctx.strokeStyle = c; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(path); };
// a flat fill with the ink outline; with no outline the part keeps a darker edge of its own colour so neighbours stay apart
const solid = (path, fill, w = LW) => { ctx.fillStyle = fill; ctx.fill(path); if (w > 0) stroke(path, w, ink()); else { ctx.save(); ctx.clip(path); stroke(path, 10, mix(fill, ink(), 0.3)); ctx.restore(); } };
const shine = (x, y, rx, ry, a = -0.5, k = 0.5) => { ctx.fillStyle = `rgba(255,255,255,${k})`; ctx.fill(oval(x, y, rx, ry, a)); };
const ball = (x, y, r, fill, o = {}) => { solid(oval(x, y, r), fill, o.w ?? LW); soft() ? shine(x + r * 0.34, y - r * 0.42, r * 0.26, r * 0.15, 0.6, 0.55) : shine(x - r * 0.34, y - r * 0.42, r * 0.26, r * 0.15, -0.6, 0.8); };
const oxygen = (x, y, s = 1, a = 0) => { ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s); const c = C('follow', '#ffc61a'); ball(25, 0, 34, c); ball(-25, 0, 34, c); ctx.restore(); };
const co2 = (x, y, s = 1, a = 0) => { ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s); const c = C('other', '#158a78'); ball(-42, 0, 25, c); ball(42, 0, 25, c); ball(0, 0, 32, mix(c, ink(), 0.3)); ctx.restore(); };
const clip2 = (path, f) => { ctx.save(); ctx.clip(path); f(); ctx.restore(); };
const withLine = p => { LW = p && p.line != null ? fit(p.line, soft() ? 0 : 7, 0, 30) : soft() ? 0 : 7; };
// idle motion comes from the clock (p.t); the stage holds it at 0 (window.READY_HOLD) while the still-picture check draws
const motion = p => (window.READY_HOLD ? 0 : num(p && p.t, 0));

// ---------- a body cell that takes the oxygen ----------
// #193: run 20261215-184642 was refused four times because the oxygen of a simple scene only drifted off and faded. into = {x, y, r, k, had}, from a
// simple scene (engine/simple.mjs) and never from the model: a cell of half width r at x, y of the drawing, k (0 to 1) of it there, and how many oxygens
// the thing held when it began to let go. Each one that leaves travels from its seat into the cell and stays there
const SPOTS = [[-0.46, -0.3], [0.04, -0.56], [0.5, -0.24], [-0.5, 0.26]];
const bodyCell = o => {
  const k = fit(o.k, 1, 0, 1), r = num(o.r, 200); if (!(k > 0)) return;
  ctx.save(); ctx.translate(num(o.x, 0), num(o.y, 0)); ctx.globalAlpha *= clamp(k * 2); ctx.scale(0.8 + 0.2 * k, 0.8 + 0.2 * k);
  const wall = mix(C('strong', '#c8321f'), '#ffb07a', 0.6), q = smooth([[-1, -0.1], [-0.78, -0.86], [0, -1.02], [0.8, -0.84], [1, 0.06], [0.8, 0.86], [0, 1], [-0.82, 0.84]].map(([x, y]) => [x * r, y * r]));
  solid(q, mix(wall, paper(), 0.62), LW ? LW + 4 : 0); clip2(q, () => stroke(q, r * 0.16, mix(wall, paper(), 0.25))); stroke(q, LW ? LW + 4 : 0, ink());
  solid(oval(r * 0.2, r * 0.42, r * 0.32, r * 0.27), mix(C('hero', '#3f46c8'), '#c070c0', 0.6), LW); ctx.restore();
};
const leaving = (o, level, size, seat, end = size, place = 0) => { // place: which of several things beside each other lets it go, each with its own spot in the cell
  for (let n = num(o.had, 0) - 1; n >= 0; n--) { const q = easeInOut(1 - clamp(level - n)); if (!(q > 0)) continue;
    const [x0, y0] = seat(n), [sx, sy] = SPOTS[(num(o.had, 0) - 1 - n) % 4], [px, py] = [[0, 0], [0.17, 0.14], [-0.12, 0.17]][place], x1 = num(o.x, 0) + (sx + px) * num(o.r, 200), y1 = num(o.y, 0) + (sy + py) * num(o.r, 200);
    oxygen(lerp(x0, x1, q), lerp(y0, y1, q) - 90 * Math.sin(Math.PI * q), lerp(size, end, q), lerp(Math.PI / 4, 0.3 * (n - 1), q)); }
};

// ---------- haemoglobin: four lobes, each with a bite cut out of its outer edge where oxygen sits ----------
// seats 0 to 4 (a fraction: the next oxygen is on its way in or out). Its shape follows the seats and nothing else (#191): run 20261215-155748 was
// told its shape apart from its oxygen and drew it opening while the oxygen left, the opposite of what happens. 0 tight and compact, 1 open; the big
// steps are the first oxygen in and the first one out, so one oxygen is enough to see the change
const OPEN = [0, 0.45, 0.5, 0.55, 1], openOf = n => { const i = Math.min(3, Math.floor(n)); return lerp(OPEN[i], OPEN[i + 1], n - i); };
// level: the param a simple scene made by code moves (engine/simple.mjs), from lo to hi, and the words of a line that send it up or down, unless
// another thing (other) is what binds or leaves there. none, full, bare, in that order: the words that say how it stands when the line changes nothing
// gives: what leaves goes into a body cell (into, above), unless the line names another taker (not) or, from there on, another end for it (elsewhere)
const OXYGEN = { lo: 0, hi: 4, gives: { not: /\bmonoxide\b/i, elsewhere: /\bplasma\b|\b(?:into|in|to|enters?|joins?) (?:the |your |its )?(?:blood\w*|fluids?|air|water)\b/i }, other: /\b(dioxide|co2|acid|protons?|monoxide)\b/i,
  up: /\b(?:bind(?:s|ing)?|bound|fill\w*|grab\w*|catch\w*|caught|pick\w* up|attach(?:es|ing)?|collect\w*|joins?|joining|lands? on|load(?:s|ing)|snaps? it full|tak(?:es?|ing) (?:on|in|up)|takes? (?:the |its |your )?oxygen|easier to hold)\b/gi,
  down: /\b(?:releas\w*|unload\w*|(?<!(?:pressure|tension|level|small) )drop\w*|los(?:e|es|ing|t)|empt(?:ies|ied|ying)|(?:must|to) empty|deliver\w*|giv\w* (?:\w+ ){0,2}(?:up|away)|gives? it|let\w* (?:[\w’']+ ){0,4}(?:go|get away|enter|leave|out|off)|oxygen (?:molecules? )?(?:leav\w*|slips?|escapes?|moves? into|enters? (?:your |the )?(?:muscles?|cells?|tissues?|blood))|slip\w* (?:out|off|away)|com(?:es?|ing) (?:\w+ )?(?:away|off)|weak(?:en\w*|er)|loos(?:en\w*|er)|less (?:tight\w*|firm\w*|oxygen)|harder to hold|hand\w* (?:\w+ ){0,2}(?:over|off)|(?:muscles?|tissues?|(?<!blood )cells?) (?:then |now )?(?:takes?|grabs?|pulls?|uses?|collects?|catch(?:es)?|picks?))\b/gi,
  full: /\b(?:full|loaded|load|carr(?:y|ies|ying)|holds?|holding|held|attached)\b/i, none: /\b(?:empty|no (?:more )?oxygen|without (?:any )?oxygen|no longer (?:\w+ )?(?:holds?|carr\w*|full|loaded|attached)|(?:not|never|nothing) (?:\w+ )?(?:hold|carry|full|loaded|attached)\w*|(?:holds?|holding|carr\w+) (?:nothing|none))\b/i, bare: /\b(?:slots?|seats?|places?)\b/i };
thing('haemoglobin', {
  cannot: ['carbon monoxide'], names: ['haemoglobin', 'hemoglobin', 'hb', 'haemoglobin molecule', 'hemoglobin molecule', 'haemoglobin carrier', 'hemoglobin carrier'], filler: ['molecule', 'protein'], w: 720, h: 700, animated: true,
  description: 'Haemoglobin, drawn by the engine: four blue lobes in two colours, each with a round bite cut out of its outer edge (a seat) where one oxygen pair sits. Param: seats. Its shape follows the seats by itself: tight and narrow when empty, it opens wide as oxygen binds and tightens again as oxygen leaves, so to show its shape change move seats. h.asset returns seat1, seat2, seat3, seat4 as [x, y] (the seats fill in that order: top right, bottom left, top left, bottom right), where an oxygen arrives. It draws the oxygen in its seats itself, and its way in and out: never draw a ball, a ring or a mark on a seat. To load it move seats from 0 to 4; to release one move seats from 4 to 3 over a second and the oxygen flies off by itself. To send it to a place instead, set seats to 3 at once and move two small balls from that seat to the place.',
  params: [
    { name: 'seats', type: 'number', description: 'how many of its four seats hold oxygen, 0 to 4 (a fraction: the next one is on its way in or out, drawn outside its seat). More oxygen opens its shape, less tightens it' },
  ],
  engine: ['into'],
  old: ['loose'], // shots drawn before #191 pass it; it changes nothing
  level: { param: 'seats', ...OXYGEN },
  states: [{ seats: 0 }, { seats: 1 }, { seats: 4 }],
  draw(p) {
    const held = window.READY_HELD ? window.READY_HELD() : null; // #188: beside a chart of the oxygen held, the seats are what the chart's dot reads
    const seats = held == null ? fit(p.seats, 0, 0, 4) : Math.floor(held * 4) + clamp(((held * 4) % 1 - 0.4) / 0.3), g = held == null && p.seats == null ? 1 : openOf(seats), t = motion(p); // no seats given (the stage measuring the drawing for its overlap checks): its full size
    // #188: the two shapes differ enough to be seen at any size (a quarter narrower, seats half closed and turned), or the story's "changes shape" shows nothing
    const d = lerp(104, 156, g), R = lerp(152, 170, g), cup = lerp(46, 72, g), tilt = lerp(-0.5, 0.07, g), br = 1 + 0.01 * Math.sin(t * 2.2) * (0.5 + g);
    const into = p.into || null; if (into) bodyCell(into);
    ctx.save(); ctx.scale(br, br);
    const L = [[1, -1, 0], [-1, 1, 1], [-1, -1, 2], [1, 1, 3]], lw = Math.max(LW, 0) ? LW + 3 : 0;
    const lobes = L.map(([sx, sy, k]) => {
      const a = Math.atan2(sy, sx) + tilt, cx = sx * d, cy = sy * d * 0.94, D = R * 0.8, mx = cx + Math.cos(a) * D, my = cy + Math.sin(a) * D;
      const b = Math.acos((R * R + D * D - cup * cup) / (2 * R * D)), q = Math.acos((cup * cup + D * D - R * R) / (2 * cup * D));
      const path = new Path2D(); path.arc(cx, cy, R, a + b, a - b + T2); path.arc(mx, my, cup, a + Math.PI + q, a + Math.PI - q, true); path.closePath();
      return { a, cx, cy, mx, my, path, k, col: sx * sy < 0 ? C('hero2', '#5b7cf0') : C('hero', '#3f46c8') };
    });
    for (const q of lobes) {
      solid(q.path, q.col, lw);
      clip2(q.path, () => {
        for (const [r0, w] of [[112, 9], [70, 9]]) { const gr = new Path2D(); gr.arc(q.cx - Math.cos(q.a) * 40, q.cy - Math.sin(q.a) * 40, r0, q.a + 1.0, q.a + 2.5); stroke(gr, w, rgba(ink(), 0.4)); }
        shine(q.cx - 64, q.cy - 96, 52, 20, -0.5, 0.5);
        const lip = oval(q.mx, q.my, cup + 7); stroke(lip, 16, lw ? ink() : mix(q.col, ink(), 0.55));
      });
    }
    // #188: a part-filled seat shows its oxygen on the way, between open space and the seat, so `seats` going 4 to 3 is an oxygen leaving
    for (const q of lobes) { const f = clamp(seats - q.k); if (!(f > 0) || (f < 1 && into && q.k < into.had)) continue; const away = (1 - f) * (1 - f) * 300; ctx.save(); ctx.globalAlpha *= clamp(f / 0.2); oxygen(q.mx + Math.cos(q.a) * away, q.my + Math.sin(q.a) * away, 0.94 * lerp(0.82, 1, g), q.a + Math.PI / 2); ctx.restore(); }
    ctx.restore();
    if (into && !into.hide) leaving(into, seats, 0.94 * lerp(0.82, 1, g), n => [lobes[n].mx * br, lobes[n].my * br]);
    return { filled: seats, ...Object.fromEntries(lobes.map((q, i) => [`seat${i + 1}`, [q.mx * br, q.my * br]])) };
  },
});

// ---------- small molecules ----------
thing('oxygen', { cannot: ['tank*','mask*','cylinder*','bottle*'], names: ['oxygen', 'oxygen molecule', 'o2'], filler: ['molecule', 'gas'], w: 240, h: 240, animated: false,
  description: 'An oxygen molecule, drawn by the engine: two touching yellow balls.', params: [{ name: 'angle', type: 'number', description: 'how far it is turned, in radians (3.14 is half a turn), 0 to 6.28' }], states: [{ angle: 0 }],
  draw(p) { oxygen(0, 0, 1.45, num(p.angle, 0)); return {}; } });
thing('carbon_dioxide', { cannot: ['tank*','mask*','cylinder*','bottle*'], names: ['carbon dioxide', 'co2'], filler: ['molecule', 'gas'], w: 300, h: 240, animated: false,
  description: 'A carbon dioxide molecule, drawn by the engine: three balls in a row, teal, the middle one darker.', params: [{ name: 'angle', type: 'number', description: 'how far it is turned, in radians (3.14 is half a turn), 0 to 6.28' }], states: [{ angle: 0 }],
  draw(p) { co2(0, 0, 1.55, num(p.angle, 0)); return {}; } });
thing('water', { names: ['water molecule', 'h2o'], filler: [], w: 260, h: 240, animated: false,
  description: 'A water molecule, drawn by the engine: one big blue ball and two small pale ones.', params: [{ name: 'angle', type: 'number', description: 'how far it is turned, in radians (3.14 is half a turn), 0 to 6.28' }], states: [{ angle: 0 }],
  draw(p) {
    ctx.save(); ctx.rotate(num(p.angle, 0)); ctx.scale(1.2, 1.2);
    const o = C('water', '#35b6e8'); ball(-62, 44, 34, paper()); ball(62, 44, 34, paper()); ball(0, -12, 62, o); ctx.restore(); return {};
  } });

// ---------- red blood cell: a red disc with its dimple; cut open, the dimple widens into a pale inside with haemoglobin in it ----------
thing('red_blood_cell', {
  cannot: ['sickle*','crescent*','squeez*','fold*','burst*'], names: ['red blood cell', 'red cell', 'erythrocyte', 'rbc', 'red blood corpuscle'], filler: [], w: 760, h: 560, animated: true,
  description: 'A red blood cell, drawn by the engine: a red disc with a dimple. Cut open, it shows its pale inside with three haemoglobin molecules in it. Params: cut, load.',
  params: [
    { name: 'cut', type: 'number', description: '0 closed, 1 cut open so its inside shows (0.5: half way)' },
    { name: 'load', type: 'number', description: 'how many oxygens each haemoglobin inside holds, 0 to 4 (shows only once it is cut open)' },
  ],
  engine: ['into'],
  level: { param: 'load', with: { cut: 1 }, ...OXYGEN },
  states: [{ cut: 0, load: 0 }, { cut: 1, load: 0 }, { cut: 1, load: 4 }],
  draw(p) {
    const cut = fit(p.cut, 0, 0, 1), load = fit(p.load, 0, 0, 4), t = motion(p), red = C('blood', mix(C('strong', '#c8321f'), paper(), 0.42)), pale = mix(red, paper(), 0.7);
    const wob = a => 1 + 0.012 * Math.sin(a * 3 + t * 1.4) + 0.008 * Math.sin(a * 5 - t), ring = (rx, ry, cx = 0, cy = 0) => { const q = new Path2D(); for (let k = 0; k < 72; k++) { const a = k / 72 * T2, m = wob(a); q.lineTo(cx + Math.cos(a) * rx * m, cy + Math.sin(a) * ry * m); } q.closePath(); return q; };
    const inside = [], body = ring(350, 235, 0, 0), e = easeInOut(cut), into = p.into || null; if (into) bodyCell(into);
    solid(body, red, LW + 2);
    clip2(body, () => { stroke(ring(350, 235, 0, 40), 24, mix(red, paper(), 0.35)); });
    const ix = lerp(190, 282, e), iy = lerp(104, 178, e), cy = lerp(34, 14, e), inner = ring(ix, iy, 0, cy);
    solid(inner, mix(mix(red, ink(), 0.07), pale, e), LW);
    clip2(inner, () => {
      // the far wall of the inside, a little darker along the top
      ctx.fillStyle = rgba(ink(), 0.08 * e); ctx.fillRect(-400, cy - iy - 4, 800, iy * 0.55);
      if (e > 0.02) { const s = e * (0.62 + 0.0), items = [[-160, cy - 30, 0.42, 0.3], [165, cy - 36, 0.42, 0.6], [0, cy + 50, 0.42, 0.9]]; for (const [x, y, k, ph] of items) { ctx.save(); ctx.translate(x, y + 5 * Math.sin(t * 1.3 + ph * 6)); ctx.scale(k * s, k * s); const got = THINGS.haemoglobin.draw({ seats: load, t: t + ph, line: LW ? LW * 1.4 : 0, ...(into ? { into: { k: 0, had: into.had, hide: true } } : {}) }); ctx.restore(); inside.push(n => [x + k * s * got[`seat${n + 1}`][0], y + 5 * Math.sin(t * 1.3 + ph * 6) + k * s * got[`seat${n + 1}`][1]]); } }
    });
    if (!LW) stroke(inner, 5, mix(red, ink(), 0.3));
    shine(-215, -150, 92, 26, -0.55, 0.5);
    if (into) inside.forEach((seat, j) => leaving(into, load, 0.24, seat, 0.42, j));
    return {};
  },
});

// ---------- lungs: a real pair with the windpipe and the branches inside, filling with breath ----------
thing('lungs', {
  cannot: ['one lung', 'single lung', 'left lung', 'right lung', 'diaphragm*'], except: ['above the diaphragm', 'below the diaphragm', 'under the diaphragm'] , names: ['lungs', 'lung', 'lung tissue', 'pair of lungs', 'both lungs', 'lungs tissue', 'human lungs'], filler: [], w: 820, h: 900, animated: true,
  description: 'A pair of lungs, drawn by the engine: the windpipe, two branches and the tree of airways inside two pink lobes. Param: breath.',
  params: [{ name: 'breath', type: 'number', description: 'how full of air the lungs are, 0 empty and small to 1 full and wide' }],
  level: { param: 'breath', lo: 0, hi: 1, up: /\b(breath\w* in|inhal|fill|expand)\w*/gi, down: /\b(breath\w* out|exhal|empt|deflat)\w*/gi },
  states: [{ breath: 0 }, { breath: 1 }],
  draw(p) {
    const b = fit(p.breath, 0.5, 0, 1), t = motion(p), s = 1 + 0.035 * Math.sin(t * 1.6) * 0.5, k = 0.9 + 0.1 * b, flesh = C('lung', mix(C('strong', '#c8321f'), paper(), lerp(0.42, 0.6, b))), air = mix(paper(), flesh, 0.18);
    ctx.save(); ctx.scale(s, s);
    // lobes as outlines around the middle; the left of the picture is the bigger one with three lobes, the right one has the notch for the heart
    const side = dir => {
      const w = lerp(0.9, 1.06, b), pts = [[40, -250], [170, -230], [290, -110], [360, 70], [340, 260], [250, 380], [110, 410], [30, 330], [60, 190], [20, 60]];
      return pts.map(([x, y]) => [dir * x * w * (dir > 0 ? 0.92 : 1), y * k + 20]);
    };
    for (const dir of [-1, 1]) {
      const lob = smooth(side(dir)); solid(lob, flesh);
      clip2(lob, () => {
        ctx.fillStyle = rgba(paper(), 0.34); ctx.fill(oval(dir * 190, -110, 90, 38, dir * -0.7));
        const fis = new Path2D(); fis.moveTo(dir * 120, -150); fis.quadraticCurveTo(dir * 260, -40, dir * 330, 10); stroke(fis, 6, rgba(ink(), 0.45));
        if (dir < 0) { const f2 = new Path2D(); f2.moveTo(dir * 70, 120); f2.quadraticCurveTo(dir * 200, 150, dir * 330, 190); stroke(f2, 6, rgba(ink(), 0.45)); }
      });
    }
    // the airways: the windpipe with its rings, two bronchi, and branches that end in small air sacs, all inside the lobes
    const tube = (pts, w) => { const q = new Path2D(); pts.forEach(([x, y], i) => (i ? q.lineTo(x, y) : q.moveTo(x, y))); stroke(q, w + (LW ? LW * 2 : 0), LW ? ink() : mix(air, ink(), 0.4)); stroke(q, w, air); };
    const branch = (x, y, a, len, w, depth) => {
      const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len; tube([[x, y], [x2, y2]], w);
      if (depth <= 0) { solid(oval(x2, y2, 20 * (0.8 + 0.5 * b), 18 * (0.8 + 0.5 * b)), mix(flesh, paper(), 0.55), Math.max(0, LW - 2)); return; }
      branch(x2, y2, a - 0.55, len * 0.72, w * 0.7, depth - 1); branch(x2, y2, a + 0.5, len * 0.72, w * 0.7, depth - 1);
    };
    for (const dir of [-1, 1]) {
      clip2(smooth(side(dir)), () => {
        tube([[0, -120], [dir * 50, -60], [dir * 100, -10]], 30);
        branch(dir * 100, -10, dir < 0 ? Math.PI * 0.66 : Math.PI * 0.34, 105, 22, 3); branch(dir * 100, -10, dir < 0 ? Math.PI * 1.04 : -Math.PI * 0.04, 120, 22, 2);
      });
    }
    tube([[0, -420], [0, -110]], 44);
    for (let i = 0; i < 6; i++) { const y = -395 + i * 46, r = new Path2D(); r.moveTo(-26, y); r.lineTo(26, y); stroke(r, 7, rgba(ink(), 0.5)); }
    ctx.restore();
    return {};
  },
});

// ---------- heart ----------
thing('heart', {
  cannot: ['valve*','chamber*','cut','cuts','cutting','cutaway*','cross section*','atri*','ventricle*'], names: ['heart', 'human heart', 'heart muscle'], filler: [], w: 700, h: 780, animated: true,
  description: 'A heart, drawn by the engine: the real shape with its big vessels on top (red to the body, blue from it). Param: squeeze.',
  params: [{ name: 'squeeze', type: 'number', description: 'how squeezed it is, 0 relaxed and wide to 1 squeezed and small' }], states: [{ squeeze: 0 }, { squeeze: 1 }],
  level: { param: 'squeeze', lo: 0, hi: 1, up: /\b(squeez|contract|pump|beat|push)\w*/gi, down: /\b(relax|refill)\w*/gi },
  draw(p) {
    const b = fit(p.squeeze, 0, 0, 1), t = motion(p), sq = 1 - 0.07 * b, red = C('strong', '#c8321f'), flesh = mix(red, paper(), 0.16), blue = C('hero2', '#5b7cf0'), art = mix(red, paper(), 0.05);
    ctx.save(); const pu = 1 + 0.012 * Math.sin(t * 2.4); ctx.scale(sq * pu, (1 - 0.1 * b) * pu);
    const vessel = (d, w, c) => { const q = new Path2D(d); stroke(q, w + (LW ? LW * 2 : 0), LW ? ink() : mix(c, ink(), 0.4)); stroke(q, w, c); };
    vessel('M-150 -150 C-170 -250 -170 -300 -160 -345', 64, blue);
    vessel('M-30 -190 C-20 -300 -70 -330 -190 -300', 54, blue);
    vessel('M60 -170 C40 -330 130 -380 215 -310 C250 -270 245 -210 240 -150', 74, art);
    const atrium = (x, y, rx, ry, a) => { const q = oval(x, y, rx, ry, a); solid(q, mix(flesh, paper(), 0.08)); };
    atrium(-215, -150, 105, 90, -0.4); atrium(200, -120, 90, 80, 0.5);
    const body = smooth([[-300, -90], [-230, -200], [-90, -230], [60, -235], [220, -190], [300, -60], [250, 130], [120, 300], [10, 385], [-100, 300], [-230, 140], [-310, 0]]);
    solid(body, flesh);
    clip2(body, () => {
      const g = new Path2D(); g.moveTo(-40, -220); g.bezierCurveTo(-30, -40, 0, 140, 10, 380); stroke(g, 9, rgba(ink(), 0.5));
      const c1 = new Path2D(); c1.moveTo(-170, -200); c1.bezierCurveTo(-250, -60, -210, 90, -120, 220); stroke(c1, 10, mix(red, ink(), 0.25));
      const c2 = new Path2D(); c2.moveTo(150, -210); c2.bezierCurveTo(240, -90, 200, 60, 110, 200); stroke(c2, 10, mix(red, ink(), 0.25));
      shine(-150, -120, 70, 26, -0.7, 0.5);
    });
    ctx.restore();
    return {};
  },
});

// ---------- muscle cell: a long striped cell with its nuclei along the edge; contracted it is shorter and fatter ----------
thing('muscle_cell', {
  cannot: ['smooth*', 'cardiac', 'heart'], names: ['muscle cell', 'muscle fibre', 'muscle fiber', 'muscle cells', 'myocyte'], filler: [], w: 900, h: 420, animated: true,
  description: 'A muscle cell, drawn by the engine: one long orange cell with dark cross stripes and purple nuclei along its edge. Param: contract.',
  params: [{ name: 'contract', type: 'number', description: 'how contracted it is, 0 relaxed and long to 1 contracted, shorter and fatter, its stripes closer' }], states: [{ contract: 0 }, { contract: 1 }],
  level: { param: 'contract', lo: 0, hi: 1, up: /\b(contract|shorten|pull)\w*/gi, down: /\b(relax|lengthen)\w*/gi },
  draw(p) {
    const c = fit(p.contract, 0, 0, 1), t = motion(p), orange = C('muscle', mix(C('strong', '#c8321f'), '#ffb07a', 0.5)), dark = mix(orange, ink(), 0.38), nuc = C('nucleus', mix(C('hero', '#3f46c8'), '#c070c0', 0.5));
    const L = lerp(430, 340, c), Hh = lerp(120, 170, c), q = smooth([[-L, 0], [-L * 0.8, -Hh * 0.6], [-L * 0.4, -Hh * 0.95], [0, -Hh], [L * 0.4, -Hh * 0.95], [L * 0.8, -Hh * 0.6], [L, 0], [L * 0.8, Hh * 0.6], [L * 0.4, Hh * 0.95], [0, Hh], [-L * 0.4, Hh * 0.95], [-L * 0.8, Hh * 0.6]]);
    solid(q, orange, LW + 2);
    clip2(q, () => {
      const n = 9, gap = (2 * L) / n;
      for (let i = 0; i <= n; i++) { const x = -L + i * gap + gap * 0.5; ctx.fillStyle = dark; ctx.fillRect(x - 12, -Hh - 4, 24, 2 * Hh + 8); ctx.fillStyle = mix(orange, paper(), 0.35); ctx.fillRect(x + gap * 0.28, -Hh - 4, gap * 0.14, 2 * Hh + 8); }
      for (let i = 0; i < 3; i++) { const y = -Hh * 0.45 + i * Hh * 0.45, l = new Path2D(); l.moveTo(-L, y); l.lineTo(L, y); stroke(l, 4, rgba(ink(), 0.22)); }
      for (const [x, y] of [[-L * 0.5, Hh * 0.62], [L * 0.05, -Hh * 0.7], [L * 0.55, Hh * 0.6]]) solid(oval(x, y + 3 * Math.sin(t + x), 52, 26), nuc, Math.max(0, LW - 2));
      shine(-L * 0.45, -Hh * 0.62, 90, 14, -0.05, 0.4);
    });
    return {};
  },
});

// ---------- space things: Earth, Moon, Sun, a star, a black hole ----------
// Earth and Moon are lit spheres drawn with the stage's own h.planet (the real Natural Earth land, night shading); the Sun, a star and a
// black hole are glowing discs. The things in space have no outline in the soft look and a thin one in the ink look.
const D2R = Math.PI / 180;
// the Earth's light is a direction on the frame: 0 from the right, 90 from above, 180 from the left; the globe's tilt turns the globe, not the light
const lightAt = (deg, tilt, z) => { const a = deg * D2R, s = [Math.cos(a), -Math.sin(a)], q = tilt * D2R; return [s[0] * Math.cos(q) + s[1] * Math.sin(q), -s[0] * Math.sin(q) + s[1] * Math.cos(q), z]; };
const discPath = r => { const q = new Path2D(); q.arc(0, 0, r, 0, T2); return q; };
// a star's colour by its temperature: 0 cool and red, 0.5 yellow, 0.7 white, 1 hot and blue
const starColour = t => {
  const S = [[0, '#ff4b2e'], [0.25, '#ff9a3c'], [0.5, '#ffd95e'], [0.7, '#fff4dc'], [1, '#86b0ff']];
  for (let i = 1; i < S.length; i++) if (t <= S[i][0]) return mix(S[i - 1][1], S[i][1], (t - S[i - 1][0]) / (S[i][0] - S[i - 1][0]));
  return S[S.length - 1][1];
};
// the heat a star's id gives it when no temp is passed: red giants red, white dwarfs white, blue stars blue
const starTemp = id => { const w = words(id); return w.includes('blue') ? 1 : w.includes('white') ? 0.72 : w.includes('red') ? 0.1 : 0.5; };
const glowingBall = (r, col, t, corona, warm) => {
  // lit all over, its own light: a near-white core going to its colour at the rim, a clear glow, no highlight
  const core = mix(col, '#fffdf0', 0.92), mid = mix(col, warm || '#ffffff', warm ? 0.8 : 0.5), br = 1 + 0.08 * Math.sin(t * 2.1);
  // the glow starts at the disc's edge under 50% opaque, so the stage's box measure (pixels over 60% opaque) is the disc and R 250 is a disc of 250
  const gc = mix(col, warm || '#ffffff', 0.3), gr = r * (1.35 + 0.5 * corona), ga = Math.min(0.48, 0.3 * br * (1 + 0.5 * corona)), gg = ctx.createRadialGradient(0, 0, r * 0.95, 0, 0, gr);
  gg.addColorStop(0, rgba(gc, ga)); gg.addColorStop(0.3, rgba(gc, ga * 0.45)); gg.addColorStop(1, rgba(gc, 0)); ctx.fillStyle = gg; ctx.fill(discPath(gr));
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, core); g.addColorStop(0.7, mid); g.addColorStop(1, mix(mid, col, 0.4)); // the rim is hardly darker than the middle: no outline look
  const d = discPath(r); ctx.fillStyle = g; ctx.fill(d); if (LW > 0) stroke(d, LW, ink());
};

thing('earth', {
  cannot: ['hurricane*', 'volcano*', 'core', 'crust', 'layers', 'cutaway', 'cross section', 'cities', 'map', 'bulg*', 'molten', 'frozen', 'mantle'], names: ['earth', 'planet earth', 'earth globe', 'the earth', 'earth planet'], filler: ['planet'], w: 800, h: 800, radius: 272, animated: true,
  description: 'The Earth, drawn by the engine from the real map: blue oceans, green and tan land, white polar caps and a few clouds, a thin blue air layer, a dark night side. Params: light, night, tilt, lon, axis, air.',
  params: [
    { name: 'light', type: 'number', description: 'where the sunlight comes from, in degrees on the frame: 0 from the right (default), 90 from above, 180 from the left, -90 from below. With tilt 23.4: light 0 is a summer solstice in the north (the north pole leans toward the Sun), 180 a winter solstice, and -23.4 an equinox (the day and night line runs through both poles)' },
    { name: 'night', type: 'number', description: 'how dark the side away from the Sun is, 0 none to 1 black (default 0.7)' },
    { name: 'tilt', type: 'number', description: "how far the Earth's axis leans to the right, in degrees (default 0: upright; 23.4 is the real lean). The light does not turn with it" },
    { name: 'lon', type: 'number', description: 'the longitude facing you, -180 to 180, going round past its ends (default 20: Africa and Europe; -75 the Americas, 105 Asia and Australia)' },
    { name: 'axis', type: 'number', description: '1 draws the spin axis as a line through the poles, 0 does not (default 0)' },
    { name: 'air', type: 'number', description: 'how thick the glowing air layer is, 0 none to 1 thick (default 0.4; more for a greenhouse story)' },
  ],
  states: [{ light: 0, night: 0.7, tilt: 0, lon: 20, axis: 0, air: 0.4 }, { light: 180, night: 0.7, tilt: 23.4, lon: -75, axis: 1, air: 0.4 }, { light: 90, night: 0.5, tilt: 0, lon: 105, axis: 0, air: 1 }],
  draw(p) {
    const light = fit(p.light, 0, -360, 360), night = fit(p.night, 0.7, 0, 1), tilt = fit(p.tilt, 0, -90, 90), lon = wrapTo(p.lon, 20, -180, 180), axis = fit(p.axis, 0, 0, 1), air = fit(p.air, 0.4, 0, 1), t = motion(p), R = 272;
    const sea = soft() ? '#3a86e0' : C('water', mix('#2f7fe8', paper(), 0.1)), land = soft() ? '#5ccf7a' : C('land', '#58b368'); // the Earth's own colours, whatever tag colour the plan gave it
    ctx.save(); ctx.rotate(tilt * D2R);
    const gl = ctx.createRadialGradient(0, 0, R * 0.96, 0, 0, R * 1.3); const ac = mix(sea, '#aee4ff', 0.5); gl.addColorStop(0, rgba(ac, 0.5 * air)); gl.addColorStop(1, rgba(ac, 0));
    if (air > 0.01) { ctx.fillStyle = gl; ctx.fill(discPath(R * 1.3)); }
    const L = lightAt(light, tilt, 0.35), cl = [[lon - 30, 38, 24, '#ffffff', 0.55], [lon + 28, -6, 20, '#ffffff', 0.5], [lon - 8, -32, 18, '#ffffff', 0.5], [lon + 60, 44, 16, '#ffffff', 0.45]];
    planet({ x: 0, y: 0, r: R, lon0: lon + 3 * Math.sin(t * 0.3), lat0: 12 }, { base: sea, land, bands: [[76, 90, '#f4f8ff', 0.95], [-90, -72, '#f4f8ff', 0.95]], spots: cl, soft: 4, atmo: air > 0.01 ? ac : null, halo: 0.04 + 0.04 * air, light: L, night });
    if (LW > 0) stroke(discPath(R), LW, ink());
    const up = [0, -1], out = {};
    if (axis > 0.5) { const l = new Path2D(); l.moveTo(0, -R * 1.28); l.lineTo(0, R * 1.28); ctx.save(); ctx.setLineDash([20, 16]); stroke(l, Math.max(LW, 6), mix(paper(), soft() ? '#c8b8ff' : ink(), 0.15)); ctx.restore(); }
    ctx.restore();
    const q = tilt * D2R; out.north = [R * Math.sin(q) * 1.28, -R * Math.cos(q) * 1.28]; out.south = [-R * Math.sin(q) * 1.28, R * Math.cos(q) * 1.28]; void up;
    return out;
  },
});

thing('moon', {
  cannot: ['eclipse*', 'crater close*', 'astronaut*', 'landing', 'flag', 'rover'], names: ['moon', 'the moon', 'lunar', 'luna', 'earths moon', 'earth moon'], filler: ['full', 'lunar'], w: 800, h: 800, radius: 272, animated: true,
  description: 'The Moon, drawn by the engine: a grey ball with dark maria and craters and a night side. Param: phase.',
  params: [{ name: 'phase', type: 'number', description: 'how lit it is as seen from the Earth: 0 new (dark), 0.25 first quarter (right half lit), 0.5 full, 0.75 last quarter (left half lit), 1 new again (default 0.25; 1 is new again, and a value past 1 goes round again)' }],
  states: [{ phase: 0.1 }, { phase: 0.25 }, { phase: 0.5 }, { phase: 0.75 }],
  draw(p) {
    const ph = wrapTo(p.phase, 0.25, 0, 1) * T2, R = 272, base = soft() ? mix(tagc('moon', '#c9c4d6'), '#ffffff', 0.2) : C('moon', '#cfcac2'), dark = mix(base, soft() ? '#2a2060' : ink(), 0.3);
    ctx.save();
    const mares = [[-30, 24, 24, dark, 0.8], [8, 28, 18, dark, 0.8], [-8, -2, 16, dark, 0.7], [24, 4, 14, dark, 0.7], [-52, -14, 20, dark, 0.7], [18, -34, 12, dark, 0.6], [-22, -38, 9, dark, 0.55], [46, 34, 9, dark, 0.5], [-4, 48, 10, dark, 0.5]];
    planet({ x: 0, y: 0, r: R, lon0: 0, lat0: 0 }, { base, spots: mares, soft: 3, light: [Math.sin(ph), 0, -Math.cos(ph)], night: soft() ? 0.78 : 0.7, atmo: null });
    if (LW > 0) stroke(discPath(R), LW, ink());
    ctx.restore(); return {};
  },
});

thing('sun', {
  cannot: ['eclipse*', 'sunrise*', 'sunset*', 'sunspot*', 'flare*', 'prominence*', 'layers', 'giant', 'dwarf', 'swell*', 'swollen', 'collaps*', 'dying', 'cut open'], names: ['sun', 'the sun', 'our sun'], filler: [], w: 800, h: 800, radius: 272, animated: true,
  description: 'The Sun, drawn by the engine: a bright yellow-white disc lit all over, with a hot core and a wide glow. Param: corona.',
  params: [{ name: 'corona', type: 'number', description: 'how far its glow reaches, 0 close to 1 wide (default 0.5)' }], states: [{ corona: 0 }, { corona: 0.5 }, { corona: 1 }],
  draw(p) { glowingBall(272, mix(soft() ? tagc('sun', '#ffcf40') : C('follow', '#ffcf40'), '#ffc83a', 0.6), motion(p), fit(p.corona, 0.5, 0, 1), '#fff2a8'); return {}; },
});

thing('star', {
  cannot: ['supernova*', 'nebula*', 'explod*', 'binary', 'cluster*', 'constellation*', 'galaxy', 'galaxies', 'orbiting', 'neutron', 'pulsar*', 'cloud*', 'collaps*', 'black hole', 'pointed'], names: ['star', 'a star', 'the star', 'distant star', 'red giant', 'white dwarf', 'blue star', 'red dwarf', 'blue giant', 'red supergiant'], filler: ['distant', 'bright'], w: 800, h: 800, radius: 272, animated: true,
  description: 'A star, drawn by the engine: a glowing disc lit all over with a hotter core, always the same size (the shot makes it big or small with its scale). Its colour follows its heat, from cool red through yellow and white to hot blue. Param: temp.',
  params: [{ name: 'temp', type: 'number', description: "how hot, 0 cool and red, 0.25 orange, 0.5 yellow (the Sun), 0.7 white, 1 hot and blue; left out, its id decides: red (red_giant, red_dwarf) 0.1, white (white_dwarf) 0.72, blue (blue_star) 1, else 0.5" }],
  states: [{ temp: 0.1 }, { temp: 0.5 }, { temp: 0.72 }, { temp: 1 }],
  draw(p) { glowingBall(272, starColour(fit(p.temp, starTemp(ASSET), 0, 1)), motion(p), 0.4); return {}; },
});

thing('black_hole', {
  cannot: ['jet*', 'wormhole*', 'merg*', 'collid*', 'galaxy', 'two black holes'], names: ['black hole', 'the black hole', 'blackhole', 'black hole disc'], filler: ['supermassive', 'stellar'], w: 1000, h: 1000, animated: true,
  description: 'A black hole, drawn by the engine: a black disc (radius @R at scale 1), a thin bright ring around it and a wide disc of glowing gas that reaches @G from the centre. Params: tilt, gas.',
  sizeNote: 'The returned box is the gas that glows, not the black disc: for a black disc of radius R use scale R / @R, and the gas then reaches 3.2 times R.',
  params: [
    { name: 'tilt', type: 'number', description: 'how edge-on the gas disc is seen, 0 face-on (a ring) to 85 nearly edge-on (default 70)' },
    { name: 'gas', type: 'number', description: 'how much gas glows, 0 almost none to 1 a bright disc (default 1)' },
  ],
  states: [{ tilt: 70, gas: 1 }, { tilt: 15, gas: 1 }, { tilt: 0, gas: 1 }, { tilt: 70, gas: 0.2 }],
  draw(p) {
    const tilt = fit(p.tilt, 70, 0, 85), t = motion(p), gas = fit(p.gas, 1, 0, 1) * (1 + 0.04 * Math.sin(t * 1.7)), R = 150, s = Math.max(0.12, Math.cos(tilt * D2R)), hot = mix(soft() ? tagc('black_hole', '#ff9a3c') : C('follow', '#ff9a3c'), '#ffffff', 0.35), warm = mix(hot, '#ff4b2e', 0.55);
    const band = (a, b, e = s) => { const q = new Path2D(); q.ellipse(0, 0, b, b * e, 0, 0, T2); q.moveTo(a, 0); q.ellipse(0, 0, a, a * e, 0, 0, T2, true); return q; };
    const fillBand = (half, a, b, e, k) => {
      ctx.save(); ctx.beginPath(); ctx.rect(-600, half < 0 ? -500 : 0, 1200, 500); ctx.clip();
      const g = ctx.createRadialGradient(0, 0, a, 0, 0, b); g.addColorStop(0, rgba(mix(hot, '#ffffff', 0.6), k)); g.addColorStop(0.2, rgba(hot, k)); g.addColorStop(0.55, rgba(warm, 0.55 * k)); g.addColorStop(1, rgba(warm, 0));
      ctx.fillStyle = g; ctx.save(); ctx.scale(1, e); ctx.fill(band(a, b, 1)); ctx.restore(); ctx.restore();
    };
    ctx.save();
    const halo = ctx.createRadialGradient(0, 0, R, 0, 0, R * 2.7); halo.addColorStop(0, rgba(warm, 0.28 * gas)); halo.addColorStop(1, rgba(warm, 0)); ctx.fillStyle = halo; ctx.fill(discPath(R * 2.7));
    fillBand(-1, R * 1.12, R * 3.2, s, gas);
    // the far side of the disc, bent over the top and under the bottom of the hole: a thin ring of its light
    const arch = Math.max(0.25, 1 - s * 0.6);
    solid(discPath(R), '#050309', LW > 0 ? LW : 0);
    for (const [r, w, k] of [[R * 1.06, R * 0.16, 0.22], [R * 1.05, R * 0.075, 1]]) { const ring = new Path2D(); ring.arc(0, 0, r, 0, T2); stroke(ring, w, rgba(mix(hot, '#ffffff', 0.7), k * (0.45 + 0.55 * arch) * (0.4 + 0.6 * gas))); }
    fillBand(1, R * 1.12, R * 3.2, s, gas);
    ctx.restore(); return {};
  },
});

// ---------- light: a sunbeam, light scattered by the air, the sky from day to sunset ----------
// #199: run 20261216-111150 drew the sky as a blue helmet that never turned red, and the scattering of light as a ball with its name on it. The
// colours of light are the same in every palette (blue light is blue). Air throws each colour aside in proportion to 1 / wavelength^4: against red,
// about 2 times as much green and 4.4 times as much blue. So a short way through the air costs a little blue, a long one all the blue and most of the green
const SPECTRUM = ['#ea2b2b', '#ff8c1f', '#ffdc2e', '#3cc65a', '#2f7dff', '#8e45f2'], SUNLIGHT = '#fff3c2', BLUE = '#2f7dff';
// when they may be used: only in the story of the colour of our own sky. The spoken lines say all of needs, and the first shot says first; neither they nor the asset's own text name
// another world or a sky the drawings cannot show (not; spare: phrases that hold such a word and mean the colours of light). Outside it the model draws
const SKY_STORY = { first: ['sky or sunset in the first shot', /\b(?:sk(?:y|ies)|sunsets?)\b/], needs: [['sky', /\bsk(?:y|ies)\b/], ['blue', /\bblue\b/], ['scatter, bounce, sunset or red', /\b(?:scatter\w*|bounc\w*|sunsets?|red)\b/]], spare: /\b(?:colou?rs? of (?:the|a) rainbow|rainbow (?:of )?colou?rs)\b/g,
  not: /\b(?:(?<!\bour (?:own |home )?)planets?|exoplanets?|mercury|venus|mars|martian|jupiter|saturn|uranus|neptune|titan|moons?|aliens?|nights?|midnight|stars?|starry|galax(?:y|ies)|constellations?|\w*storms?|stormy|tornado(?:es)?|hurricanes?|rain\w*|overcast|auroras?|eclipses?|from (?:outer )?space|from orbit|shell|globe|smok(?:e|es|y|ing)|smog|haz(?:e|y)|methane|wildfires?|(?:atmosphere|air) (?:a)?round (?:the |our )?earth)\b/,
  own: /\b(?:iris|feathers?|glaciers?|ice|sea|oceans?|water\w*)\b/ }; // own: in the asset's own text only (blue eyes, feathers, ice and the sea are other stories)
// the words of a low Sun, and of a long way in a sentence that speaks of the air, never of space
const LOW_SUN = /\b(?:sunsets?|sunrises?|setting sun|low sun|sun (?:sets|is setting|(?:gets|is) (?:very )?low)|near the horizon)\b/i;
const LONG_WAY = /^(?!.*\bspace\b)(?=.*\b(?:air|atmosphere)\b).*\b(?:long(?:er)? (?:\w+ ){0,2}(?:path|way|stretch|journey|distance|trip|route)|(?:cross\w*|through|travels?) (?:\w+ ){0,4}more (?:of the )?(?:air|atmosphere))\b/i;
const ramp = (S, q) => { for (let i = 1; i < S.length; i++) if (q <= S[i][0]) return mix(S[i - 1][1], S[i][1], (q - S[i - 1][0]) / (S[i][0] - S[i - 1][0])); return S[S.length - 1][1]; };

// where a beam of sunlight comes from: a bright glow (never a Sun: a shot may have one), and light that runs along it
const glare = (x, y, r) => { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.35, rgba('#ffe27a', 0.75)); g.addColorStop(1, rgba('#ffd24a', 0)); ctx.fillStyle = g; ctx.fill(oval(x, y, r)); };
// a colour that comes in and goes out along a beam from x0 to x1: both its ends are open
const along = (x0, x1, c, a = 0.1, b = 0.86) => { const g = ctx.createLinearGradient(x0, 0, x1, 0); g.addColorStop(0, rgba(c, 0)); g.addColorStop(a, c); g.addColorStop(b, c); g.addColorStop(1, rgba(c, 0)); return g; };

thing('sunbeam', {
  story: SKY_STORY, cannot: ['prism*', 'laser*', 'torch*', 'flashlight*', 'lamp*', 'bulb*', 'window*', 'leaf', 'leaves', 'plant*', 'solar panel*', 'mirror*', 'reflect*', 'refract*', 'lens*', 'bend*', 'bounc*', 'scatter*', 'cloud*', 'forest*', 'trees', 'dust*'],
  names: ['sunbeam', 'sun beam', 'sunlight', 'sunlight beam', 'beam of sunlight', 'sunray', 'sun ray', 'sunlight ray', 'ray of sunlight', 'direct sunlight', 'incoming sunlight'], filler: [], w: 900, h: 640, animated: true,
  description: 'A beam of sunlight, drawn by the engine: it comes from a bright glow at the upper left and goes down to the lower right, where it fades out. Param: colours, which opens the one white-yellow beam into the colours it is made of, side by side from red (on top) to violet, still one beam going the same way. It has no Sun of its own. h.asset returns start and end as [x, y], the two ends of the beam.',
  params: [{ name: 'colours', type: 'number', description: 'how much of the beam shows the colours it is made of, 0 none (one white-yellow beam) to 1 almost all of it (red, orange, yellow, green, blue, violet side by side)' }], states: [{ colours: 0 }, { colours: 0.5 }, { colours: 1 }],
  level: { param: 'colours', lo: 0, hi: 1, rest: 0, up: /\b(?:all (?:of )?(?:the |its )?colou?rs|every colou?r|made (?:up )?of (?:\w+ ){0,2}colou?rs|mix(?:ture)? of (?:\w+ ){0,3}colou?rs?|(?:split|separat)\w* (?:up )?into (?:\w+ ){0,2}colou?rs|rainbow)\b/gi, down: /\b(?:looks?|gets?|makes?|gives?|into|back to) white\b/gi },
  draw(p) {
    const c = fit(p.colours, 0, 0, 1), t = motion(p), n = SPECTRUM.length, X0 = -430, X1 = 440, half = u => lerp(34, lerp(80, 132, c), u);
    const side = v => { const l = new Path2D(); l.moveTo(X0, half(0) * v); l.lineTo(X1, half(1) * v); return l; }, strip = (v0, v1) => { const q = side(v0); q.lineTo(X1, half(1) * v1); q.lineTo(X0, half(0) * v1); q.closePath(); return q; };
    ctx.save(); ctx.rotate(0.5);
    const whole = strip(-1, 1); ctx.fillStyle = along(X0, X1, mix(SUNLIGHT, '#ffd95e', 0.45), 0.06, 0.84); ctx.fill(whole);
    clip2(whole, () => {
      const from = lerp(0.9, 0.2, c), x = u => lerp(X0, X1, u);
      if (c > 0) SPECTRUM.forEach((col, i) => { const f = ctx.createLinearGradient(X0, 0, X1, 0), k = clamp(c * 2); f.addColorStop(from, rgba(col, 0)); f.addColorStop(Math.min(0.92, from + 0.16), rgba(col, k)); f.addColorStop(0.93, rgba(col, k)); f.addColorStop(1, rgba(col, 0)); ctx.fillStyle = f; ctx.fill(strip(-1 + 2 * i / n, -1 + 2 * (i + 1) / n + 0.01)); });
      for (let i = 0; i < 6; i++) { const u = mod(i * 0.37 + t * 0.35, 1), v = [-0.5, 0.5, -0.17, 0.84, -0.84, 0.17][i], l = new Path2D(); l.moveTo(x(u * 0.8), half(u * 0.8) * v); l.lineTo(x(u * 0.8 + 0.1), half(u * 0.8 + 0.1) * v); stroke(l, 9, `rgba(255,255,255,${0.8 * Math.sin(Math.PI * u)})`); }
    });
    if (LW > 0) for (const v of [-1, 1]) stroke(side(v), LW, along(X0, X1, ink(), 0.1, 0.84));
    glare(X0 + 40, 0, 95); ctx.restore(); return { start: [X0 * Math.cos(0.5), X0 * Math.sin(0.5)], end: [X1 * Math.cos(0.5), X1 * Math.sin(0.5)] };
  },
});

// the small person of these scenes, standing at x -107 with the feet at y 178: how dark (0 to 1) the evening makes them
const person = (dusk, s) => {
  const who = mix(C('strong', '#c8321f'), dusk, 0.4 * s), legs = new Path2D(); legs.moveTo(-118, 135); legs.lineTo(-118, 175); legs.moveTo(-96, 135); legs.lineTo(-96, 178); stroke(legs, 14 + LW, ink()); solid(box(-130, 78, 46, 72, 22), who, Math.max(0, LW - 1)); solid(oval(-105, 56, 22), mix('#f2b48a', dusk, 0.3 * s), Math.max(0, LW - 1));
};

// a scene in the sky's own frame: the Sun in space at the left, the air, and a person on the ground at the right who sees what arrives. The beam shows the
// four colours the viewer follows: red on top goes straight through, blue (the lowest) is thrown aside at each molecule. The two numbers of a stripe: how
// much of it passes one molecule, on a short and on a long way
const STRIPES = [[SPECTRUM[0], 1, 1], ['#ffb427', 1, 0.94], [SPECTRUM[3], 0.96, 0.5], [SPECTRUM[4], 0.6, 0.4]], IN_BEAM = [-158, -48, 62, 172];
thing('light_scattering', {
  story: SKY_STORY, cannot: ['prism*', 'mie', 'raman', 'compton', 'cloud*', 'droplet*', 'milk*', 'dust*', 'fog*', 'mist*', 'snow*', 'crystal*', 'glass*', 'laser*', 'refract*', 'lens*', 'x ray*', 'xray*', 'electron*', 'neutron*', 'sound*', 'two beams'],
  names: ['sunlight scattering', 'light scattering', 'rayleigh scattering', 'scattering of light', 'scattering of sunlight', 'scattered sunlight', 'blue light scattering'], filler: [], w: 820, h: 760, animated: true,
  description: 'Sunlight crossing the air to your eyes, drawn by the engine as a picture with round corners: dark space with the Sun at the left, the light blue air, and at the right green ground with one small person. The beam from the Sun is four stripes (red on top, yellow, green, blue) and goes straight to the person. At each grey molecule of the air blue leaves in short pulses in all directions and the blue stripe gets thinner; red goes straight through. Params: scatter, path. It has its own Sun, air, molecules, beam, ground and person: never draw another of these on it. For a high Sun use path 0 (a thin layer of air: nearly white light arrives), for a low Sun path 1 (much more air: only red and orange arrive). h.asset returns beam_in and beam_out, the two ends of the beam, and sun and viewer, all as [x, y].',
  params: [
    { name: 'scatter', type: 'number', description: 'how much light the air throws aside, 0 none (the whole beam arrives) to 1 all it can (blue in all directions; the default)' },
    { name: 'path', type: 'number', description: 'how long the way through the air is, 0 short (Sun high) to 1 long (Sun low). With scatter 1 nearly white light arrives at 0, red and orange at 1' },
  ],
  // when: the way through the air is long for the whole shot when one sentence says so (says), and in every later shot of it until a line is about the day (until)
  level: { param: 'scatter', with: { path: 0 }, when: { says: [LOW_SUN, LONG_WAY], until: /\b(?:day|daytime|noon|midday|high sun|sun (?:\w+ ){0,2}high|overhead)\b/i, look: { path: 1 } }, lo: 0, hi: 1, rest: 0,
    up: /\b(?:(?<!\b(?:hardly|barely) )scatter\w*|bounc\w*|deflect\w*|thr(?:ows?|own|ew) (?:[\w’']+ ){0,3}(?:aside|away|around)|(?:in|into) (?:all|every|different|many) directions?|blue light spreads)\b/gi,
    down: /\b(?:without (?:any |the )?(?:air|atmosphere)|no (?:air|atmosphere)|stops? (?:scattering|bouncing))\b/gi, full: /\b(?:from every(?:where| side| direction)|whole (?:\w+ )?sky)\b/i },
  states: [{ scatter: 0, path: 0 }, { scatter: 1, path: 0 }, { scatter: 1, path: 1 }],
  draw(p) {
    const s = fit(p.scatter, 1, 0, 1), path = fit(p.path, 0, 0, 1), t = motion(p), frame = box(-390, -360, 780, 720, 150), D = 27, TOP = -2 * D - 4, MY = TOP + 3 * D, SX = -296, END = 294, edge = lerp(2, -222, path);
    const here = IN_BEAM.map(x => easeInOut(clamp((x - edge - 8) / 50))), glow = ramp([[0, '#fff0b0'], [0.5, '#ffb040'], [1, '#ff6a2a']], s * path);
    const passes = (k, x) => IN_BEAM.reduce((q, mx, i) => q * (1 - (1 - lerp(STRIPES[k][1], STRIPES[k][2], path)) * s * here[i] * easeInOut(clamp((x - mx + 20) / 40))), 1), kept = IN_BEAM.map((x, i) => here[i] * s * passes(3, x - 21)); // kept: how much blue each molecule still meets, and throws aside
    const grass = C('land', mix(C('other', '#158a78'), '#8fd04a', 0.5)), dusk = mix('#3a1d4a', ink(), 0.3), late = s * path;
    clip2(frame, () => {
      const all = () => ctx.fillRect(-400, -370, 800, 740); ctx.fillStyle = soft() ? '#17134a' : mix(ink(), '#000000', 0.12); all();
      ctx.fillStyle = 'rgba(255,255,255,0.7)'; for (const [x, y, r] of [[-330, -250, 4], [-215, -300, 5], [-120, -215, 4], [-345, 190, 5], [-250, 285, 4], [-20, -320, 4]]) ctx.fill(oval(x, y, r));
      // the air: light blue with a soft edge to space, bluer where blue is thrown about; at the end of a long way it takes the colour of what is left
      const cx = 1100, cy = 420, R = Math.hypot(cx - edge, cy), a = ctx.createRadialGradient(cx, cy, R - 520, cx, cy, R + 50), sky = '#b4ddf8', deep = mix(sky, '#5fa8f2', 0.5 * s);
      a.addColorStop(0, mix(mix(sky, deep, 0.5), '#ffc08a', 0.9 * late)); a.addColorStop(0.35, mix(deep, '#f7ecd2', 0.85 * late)); a.addColorStop(0.72, deep); a.addColorStop(0.86, deep); a.addColorStop(0.93, rgba(deep, 0.6)); a.addColorStop(1, rgba(deep, 0)); ctx.fillStyle = a; all();
      // blue leaves each molecule in short soft pulses, ring after ring, in all directions; they fade before they meet the next molecule's
      IN_BEAM.forEach((x, i) => {
        const z = clamp((kept[i] - 0.05) / 0.4); if (!(z > 0)) return;
        for (const up of [-1, 1]) for (const b of [0, 0.45, -0.45, 1, -1]) { const n = Math.sin(b), c = up * Math.cos(b), far = Math.min(176, 55 / Math.max(0.01, Math.abs(n))); for (let d = 24 + mod(t * 36 + i * 22, 52); d < far; d += 52) { const v = clamp((d - 24) / 16) * clamp((far - d) / 26) * clamp(z * 2.5), L = lerp(6, 11, z); if (!(v > 0)) continue; const q = new Path2D(); q.moveTo(x + n * (d - L), MY + c * (d - L)); q.lineTo(x + n * (d + L), MY + c * (d + L)); stroke(q, lerp(0.6, 1, z) * (20 + 0.04 * d), rgba(BLUE, v)); } }
      });
      const hill = new Path2D(); hill.moveTo(-40, 420); hill.bezierCurveTo(60, 250, 190, 150, 420, 128); hill.lineTo(420, 420); hill.closePath(); solid(hill, mix(grass, dusk, 0.4 * late), LW);
      // the beam, soft and see-through, and the colour that arrives on the person and the ground
      const xs = [SX]; for (const x of IN_BEAM) for (let q = -20; q <= 20; q += 8) xs.push(x + q); xs.push(END);
      ctx.save(); ctx.globalAlpha *= 0.36; ctx.fillStyle = along(SX, END, '#fffcf0', 0.1, 0.9); ctx.fillRect(SX, TOP - 5, END - SX, 4 * D + 10); ctx.restore(); // a pale band as wide as the whole beam: what is missing shows as a gap
      const low = xs.map(() => TOP); STRIPES.forEach(([c], k) => { const q = new Path2D(), top = [...low]; xs.forEach((x, i) => { low[i] += D * passes(k, x); q.lineTo(x, top[i]); }); for (let i = xs.length - 1; i >= 0; i--) q.lineTo(xs[i], low[i]); q.closePath(); const col = mix(c, '#fff6d8', k < 3 ? 0.26 : 0.08), g = ctx.createLinearGradient(SX, 0, END, 0); g.addColorStop(0, rgba(col, 0.96)); g.addColorStop(0.9, rgba(col, 0.92)); g.addColorStop(1, rgba(col, 0.5)); ctx.fillStyle = g; ctx.fill(q); });
      const lit = ctx.createRadialGradient(END + 28, 14, 8, END + 28, 14, 92); lit.addColorStop(0, rgba(glow, 0.85)); lit.addColorStop(1, rgba(glow, 0)); ctx.fillStyle = lit; ctx.fill(oval(END + 28, 14, 92));
      for (let i = 0; i < 3; i++) { const f = mod(i * 0.35 + t * 0.3, 1), x = lerp(-220, END - 70, f), y = TOP + D * (i % 2 ? 0.5 : 1.5), l = new Path2D(); l.moveTo(x, y); l.lineTo(x + 46, y); stroke(l, 6, `rgba(255,255,255,${0.7 * Math.sin(Math.PI * f)})`); }
      IN_BEAM.forEach((x, i) => { if (!(here[i] > 0)) return; ctx.save(); ctx.translate(x, MY); ctx.rotate(0.5 + i * 0.9 + 0.12 * Math.sin(t + i)); ctx.scale(here[i], here[i]); const mol = soft() ? '#e4e8fa' : mix(ink(), paper(), 0.78), o = { w: Math.max(0, LW - 2) }; ball(15, 0, 22, mol, o); ball(-15, 0, 22, mol, o); ctx.restore(); });
      const sg = ctx.createRadialGradient(SX, 0, 50, SX, 0, 130); sg.addColorStop(0, 'rgba(255,226,120,0.6)'); sg.addColorStop(1, 'rgba(255,226,120,0)'); ctx.fillStyle = sg; ctx.fill(oval(SX, 0, 130)); const disc = oval(SX, 0, 66); ctx.fillStyle = '#ffe070'; ctx.fill(disc); stroke(disc, LW, ink());
      ctx.save(); ctx.translate(END + 135, -36); person(dusk, 0.5 * late); ctx.restore();
    });
    if (LW > 0) stroke(frame, LW + 2, ink());
    return { beam_in: [SX + 66, 0], beam_out: [END, TOP + D / 2 * STRIPES.reduce((q, _, k) => q + passes(k, END), 0)], sun: [SX, 0], viewer: [END + 30, 24] };
  },
});

// the sky's colours from the top to the horizon: day, afternoon, late, sunset; at(...) is the colour between them now
const SKY = [['#2b82e6', '#4b9ff0', '#86c4f7', '#d3edfb'], ['#3582e0', '#63a8ec', '#b4d6f0', '#fff0c8'], ['#3d74cc', '#86a6dc', '#ffcf94', '#ffb45c'], ['#2c3f8c', '#94498a', '#ea4632', '#ff9a35']];
thing('sky', {
  story: SKY_STORY, cannot: ['prism*', 'snow*', 'fog*', 'dust*', 'volcan*', 'comet*', 'meteor*', 'rocket*', 'balloon*', 'ozone', 'city', 'cities', 'skyscraper*', 'split*', 'cutaway*', 'slice*', 'cross section*'],
  names: ['sky', 'sky colour', 'sky color', 'sky colours', 'sky colors', 'blue sky', 'day sky', 'daytime sky', 'changing sky', 'sky dome'], filler: [], w: 820, h: 760, animated: true, // a sky named after its sunset goes to the model: this one is blue until a line turns it
  description: 'The sky, drawn by the engine as a picture with round corners: the sky over green hills with a tree and one small person, two clouds, and the Sun in it. Param: sunset, which lowers the Sun and turns the blue sky red and orange. It has its own Sun, clouds and ground: never draw another Sun, dome or horizon on it. h.asset returns sun and viewer as [x, y], the middle of its Sun and the head of the person.',
  params: [{ name: 'sunset', type: 'number', description: '0 day (the Sun high, the sky blue and paler at the horizon) to 1 sunset (the Sun low and orange-red, the sky red and orange round it and at the horizon, dark blue higher up); 0.5 is late afternoon' }], states: [{ sunset: 0 }, { sunset: 0.5 }, { sunset: 1 }],
  level: { param: 'sunset', lo: 0, hi: 1, rest: 0,
    up: new RegExp(`${LOW_SUN.source}|\\b(?:(?<!violet )to red|(?:turn|go|glow|look)(?:s|es|ing|ed)? (?:red|orange)|mostly red(?: and orange)?|red sky)\\b(?! (?:light|waves?|wavelengths?)\\b)`, 'gi'),
    down: /\b(?:by day|daytime|noon|(?:looks?|turns?) blue)\b/gi },
  draw(p) {
    const s = fit(p.sunset, 0, 0, 1), t = motion(p), at = (...c) => ramp(c.length > 3 ? [[0, c[0]], [0.3, c[1]], [0.62, c[2]], [1, c[3]]] : [[0, c[0]], [0.5, c[1]], [1, c[2]]], s), frame = box(-390, -360, 780, 720, 150);
    const grass = C('land', mix(C('other', '#158a78'), '#8fd04a', 0.5)), dusk = mix('#3a1d4a', ink(), 0.3), far = mix(mix(grass, at(...SKY.map(k => k[3])), 0.35), dusk, 0.4 * s), near = mix(grass, dusk, 0.5 * s);
    const sx = lerp(70, 205, s), sy = lerp(-225, 128, s), sun = at('#fff0a0', '#ffd04a', '#ff5a24');
    clip2(frame, () => {
      const g = ctx.createLinearGradient(0, -360, 0, 190); [0, 0.36, 0.66, 1].forEach((q, i) => g.addColorStop(q, at(...SKY.map(k => k[i])))); ctx.fillStyle = g; ctx.fillRect(-400, -370, 800, 740);
      const R = lerp(170, 360, s), gl = ctx.createRadialGradient(sx, sy, 40, sx, sy, R), gc = at('#ffffff', '#ffe9a8', '#ffb040'); gl.addColorStop(0, rgba(gc, 0.75)); gl.addColorStop(1, rgba(gc, 0)); ctx.fillStyle = gl; ctx.fillRect(-400, -370, 800, 740);
      const disc = oval(sx, sy, 62); ctx.fillStyle = sun; ctx.fill(disc); stroke(disc, LW, ink());
      const cl = at('#ffffff', '#fff0d2', '#ff9a7a'), cloud = (x, y, k) => { ctx.save(); ctx.translate(x, y); ctx.scale(k, k); const q = new Path2D(); q.moveTo(-95, 30); q.bezierCurveTo(-140, 28, -135, -25, -85, -22); q.bezierCurveTo(-70, -75, 15, -80, 30, -32); q.bezierCurveTo(85, -50, 130, 20, 80, 30); q.closePath(); solid(q, cl, Math.max(0, LW - 1)); ctx.restore(); };
      cloud(-215 + 12 * Math.sin(t * 0.35), -205, 1); cloud(280 + 10 * Math.sin(t * 0.3 + 2), -165, 0.78);
      const hill = (y, pts, c) => { const q = new Path2D(); q.moveTo(-420, 420); q.lineTo(-420, y); q.bezierCurveTo(...pts); q.lineTo(420, 420); q.closePath(); solid(q, c, LW); };
      hill(190, [-250, 120, 60, 210, 420, 165], far); hill(130, [-200, 70, 40, 250, 420, 280], near);
      const trunk = box(-283, 10, 30, 110, 8); solid(trunk, mix('#8a5a3a', dusk, 0.5 * s)); const leaf = mix(mix(grass, ink(), 0.25), dusk, 0.5 * s); solid(smooth([[-268, -120], [-205, -95], [-185, -30], [-215, 25], [-268, 35], [-322, 25], [-350, -30], [-330, -95]]), leaf);
      person(dusk, s);
    });
    if (LW > 0) stroke(frame, LW + 2, ink());
    return { sun: [sx, sy], viewer: [-105, 60] };
  },
});

// ---------- places: each fills the whole frame and moves by itself on lt ----------
const strip = (im, w, off, y) => { for (let x = -mod(off, w); x < W; x += w) ctx.drawImage(im, x, y); };
const key = (...a) => 'ready:' + a.join('|');
// round air sacs, breathing
place('lungs', {
  names: ['lungs', 'lung', 'lung tissue', 'lungs tissue', 'air sacs', 'air sac', 'alveoli', 'lung alveoli', 'lung airway', 'lung airways', 'lung interior'], filler: [],
  draw(lt) {
    const wall = mix(C('strong', '#c8321f'), paper(), 0.6), cap = mix(C('strong', '#c8321f'), paper(), 0.4), size = 250, sx = size * 1.5, sy = size * 1.2;
    ctx.fillStyle = mix(wall, paper(), 0.3); ctx.fillRect(0, 0, W, H);
    const r = rng(5), off = Math.sin(lt * 0.5) * 50, oy = Math.sin(lt * 1.1) * 24;
    for (let j = -1; j * sy < H + size; j++) for (let i = -1; i * sx < W + size; i++) {
      const x = (i + (j & 1 ? 0.5 : 0) + 0.2 * (r() - 0.5)) * sx + off, y = j * sy + oy + sy * 0.2 * (r() - 0.5), R = size * (0.9 + 0.22 * r()) * (1 + 0.025 * Math.sin(lt * 0.9 + i * 1.7 + j * 2.3)), a = r() * 6;
      const q = new Path2D(); for (let k = 0; k < 40; k++) { const u = k / 40 * T2, m = R * (1 + 0.05 * Math.sin(u * 5 + a)); q.lineTo(x + Math.cos(u) * m, y + Math.sin(u) * m * 0.92); } q.closePath();
      ctx.fillStyle = paper(); ctx.fill(q); stroke(q, 26, wall);
      ctx.save(); ctx.clip(q); const rim = new Path2D(); rim.ellipse(x, y, R * 0.9, R * 0.83, 0, a, a + 2.2); stroke(rim, 9, cap); ctx.restore();
      stroke(q, 5, ink());
    }
  },
});
// a blood vessel: its wall of flat cells above and below, blood with red cells going by, tissue beyond
place('vessel', {
  names: ['blood vessel', 'vessel', 'capillary', 'bloodstream', 'blood stream', 'artery', 'vein', 'blood', 'blood cell', 'blood cells', 'tissue capillary', 'capillary tissue', 'capillary bed'], filler: [],
  draw(lt) {
    const blood = mix(C('strong', '#c8321f'), paper(), 0.78), wallA = mix(C('strong', '#c8321f'), paper(), 0.66), wallB = mix(C('strong', '#c8321f'), paper(), 0.5), tis = mix(C('strong', '#c8321f'), paper(), 0.55);
    ctx.fillStyle = blood; ctx.fillRect(0, 0, W, H);
    const cellImg = cache(key('rbc', blood), 340, 240, g => { const m = ctx; ctx = g; ctx.save(); ctx.translate(170, 120); const red = mix(C('strong', '#c8321f'), paper(), 0.4); solid(oval(0, 0, 150, 84), red, 6); ctx.fillStyle = mix(red, ink(), 0.16); ctx.fill(oval(0, 4, 80, 38)); ctx.restore(); ctx = m; });
    const r = rng(21); ctx.save();
    for (let i = 0; i < 12; i++) { const s = (i < 7 ? 0.5 : 0.95) * (0.7 + 0.6 * r()), sp = i < 7 ? 210 : 420, x = mod(r() * 1700 + lt * sp * (0.8 + 0.4 * r()), 1700) - 310, y = lerp(400, 1440, r()) + Math.sin(lt * 0.8 + i) * 12, a = r() * 1.2 - 0.6 + lt * 0.12; ctx.save(); ctx.globalAlpha *= i < 7 ? 0.5 : 0.7; ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s); ctx.drawImage(cellImg, -170, -120); ctx.restore(); }
    ctx.restore();
    const tissue = cache(key('tissue', tis), 1200, 340, g => { const m = ctx; ctx = g; ctx.fillStyle = tis; ctx.fillRect(0, 0, 1200, 340); for (let j = 0; j < 3; j++) for (let i = -1; i < 7; i++) { const x = i * 200 + (j & 1 ? 100 : 0) + 100, y = 70 + j * 120, q = box(x - 94, y - 56, 188, 112, 50); ctx.fillStyle = (i + j) & 1 ? mix(tis, paper(), 0.55) : mix(tis, paper(), 0.4); ctx.fill(q); stroke(q, 6, ink()); ctx.fillStyle = mix(tis, ink(), 0.12); ctx.fill(oval(x + 10, y + 4, 30, 22)); } ctx = m; });
    const wallImg = up => cache(key('wall', wallA, wallB, up), 1400, 120, g => { const m = ctx; ctx = g; ctx.translate(0, up ? 0 : 120); ctx.scale(1, up ? 1 : -1); for (let i = -1; i < 8; i++) { const x = i * 200 + 100, q = new Path2D(); q.moveTo(x - 104, 34); q.bezierCurveTo(x - 70, 4, x + 70, 4, x + 104, 34); q.lineTo(x + 104, 84); q.bezierCurveTo(x + 60, 100, x - 60, 100, x - 104, 84); q.closePath(); ctx.fillStyle = i & 1 ? wallA : wallB; ctx.fill(q); stroke(q, 6, ink()); ctx.fillStyle = mix(wallB, ink(), 0.15); ctx.fill(oval(x, 52, 34, 14)); } ctx = m; });
    const x0 = -mod(lt * 190, 400), top = wallImg(false), bot = wallImg(true);
    ctx.fillStyle = tis; ctx.fillRect(0, 0, W, 330); ctx.fillRect(0, 1530, W, H - 1530); ctx.drawImage(tissue, x0, -10); ctx.drawImage(tissue, x0 + 1200, -10); ctx.drawImage(tissue, x0, 1580); ctx.drawImage(tissue, x0 + 1200, 1580);
    const wx = -mod(lt * 320, 200) - 100;
    ctx.drawImage(top, wx, 244); ctx.drawImage(bot, wx, 1476);
  },
});
// muscle: long striped fibres lying across the frame that pull past each other
place('muscle', {
  names: ['muscle', 'muscles', 'muscle tissue', 'active muscle', 'working muscle', 'muscle fibres', 'muscle fibers', 'leg muscle', 'leg muscles'], filler: [],
  draw(lt) {
    const o = C('muscle', mix(C('strong', '#c8321f'), '#ffb07a', 0.5)), l = mix(o, ink(), 0.28), core = C('nucleus', mix(C('hero', '#3f46c8'), '#c070c0', 0.5)), rows = 11, hh = H / rows;
    const im = cache(key('fibre', o, l, Math.round(hh)), 1480, Math.ceil(hh) + 8, g => {
      const m = ctx; ctx = g; const q = box(0, 4, 1480, hh - 2, 60); ctx.fillStyle = o; ctx.fill(q); ctx.save(); ctx.clip(q);
      for (let i = 0; i < 32; i++) { const s = new Path2D(); s.moveTo(i * 48, 0); s.quadraticCurveTo(i * 48 + 18, hh / 2, i * 48, hh); stroke(s, i & 1 ? 7 : 15, rgba(l, 0.75)); }
      ctx.fillStyle = 'rgba(255,250,240,0.4)'; ctx.fillRect(0, 22, 1480, 14); for (let i = 0; i < 6; i++) { const n = oval(150 + i * 250, hh * 0.76, 44, 15); ctx.fillStyle = core; ctx.fill(n); stroke(n, 5, ink()); }
      ctx.restore(); stroke(q, 7, ink()); ctx = m;
    });
    ctx.fillStyle = l; ctx.fillRect(0, 0, W, H); const q = 60 * Math.sin(lt * 2.4);
    for (let i = 0; i < rows; i++) { const y = i * hh, w = mod(lt * 620 + i * 560, 1800) - 360, g = ctx.createLinearGradient(w - 260, 0, w + 260, 0); ctx.drawImage(im, -200 + q * (i & 1 ? -1 : 1), y); g.addColorStop(0, 'rgba(255,240,225,0)'); g.addColorStop(0.5, 'rgba(255,240,225,0.4)'); g.addColorStop(1, 'rgba(255,240,225,0)'); ctx.fillStyle = g; ctx.fillRect(w - 260, y + 8, 520, hh - 12); }
    // the stage is calmer than the places above and below it: a pale veil over the middle band, soft at its edges
    const v = ctx.createLinearGradient(0, 500, 0, 1560); v.addColorStop(0, rgba(paper(), 0)); v.addColorStop(0.2, rgba(paper(), 0.34)); v.addColorStop(0.8, rgba(paper(), 0.34)); v.addColorStop(1, rgba(paper(), 0)); ctx.fillStyle = v; ctx.fillRect(0, 500, W, 1060);
  },
});

// general body tissue: rounded body cells in pale lilac, each with its nucleus, drifting slowly; calm in the middle for a hero to read
place('tissue', {
  names: ['tissue', 'tissues', 'body tissue', 'active tissue', 'body cells', 'body cell'], filler: [],
  draw(lt) {
    const base = mix(C('hero2', '#5b7cf0'), C('strong', '#c8321f'), 0.5), a = mix(base, paper(), 0.72), b = mix(base, paper(), 0.58), gap = mix(base, paper(), 0.4), core = mix(base, ink(), 0.2), w = 220, hh = 170, rows = Math.ceil(H / hh) + 1;
    ctx.fillStyle = gap; ctx.fillRect(0, 0, W, H);
    for (let j = -1; j < rows; j++) {
      const dir = j & 1 ? -1 : 1, off = mod(lt * 34 * dir, w), bob = 5 * Math.sin(lt * 0.7 + j * 1.3);
      for (let i = -2; i * w < W + w; i++) {
        const x = i * w + (j & 1 ? w / 2 : 0) + off, y = j * hh + bob, q = box(x + 7, y + 7, w - 14, hh - 14, 60);
        ctx.fillStyle = (i + j) & 1 ? a : b; ctx.fill(q); stroke(q, 5, ink());
        const n = oval(x + w / 2 + 12 * Math.sin(i * 2.1 + j), y + hh / 2 + 4, 36, 30); ctx.fillStyle = core; ctx.fill(n); stroke(n, 4, rgba(ink(), 0.7)); shine(x + w * 0.3, y + hh * 0.28, 22, 8, -0.4, 0.35);
      }
    }
    const v = ctx.createLinearGradient(0, 500, 0, 1560); v.addColorStop(0, rgba(paper(), 0)); v.addColorStop(0.2, rgba(paper(), 0.4)); v.addColorStop(0.8, rgba(paper(), 0.4)); v.addColorStop(1, rgba(paper(), 0)); ctx.fillStyle = v; ctx.fillRect(0, 500, W, 1060);
  },
});

// ---------- space and sea ----------
// calm deep space: a dark gradient, a faint haze behind the middle and small stars that twinkle; no planet, no moon, nothing big
place('space', {
  cannot: ['room', 'rooms', 'station', 'ship', 'spaceship', 'shuttle', 'cockpit', 'office', 'lab', 'laboratory', 'bedroom', 'classroom', 'window', 'interior', 'inside', 'indoor*', 'house', 'telescope'],
  skip: ['soft'], // the kurzgesagt template defines its own space backgrounds, which the model already draws well: not replaced there
  names: ['space', 'outer space', 'star field', 'starfield', 'deep space', 'night sky', 'space close', 'cosmos'], filler: [],
  draw(lt) {
    const top = pal('bgtop', mix(pal('bg', '#0b072e'), '#ffffff', 0.04)), mid = pal('bg', '#0b072e'), bot = pal('bgbot', mix(mid, '#6a2a7a', 0.25)), haze = pal('haze', mix(mid, '#5a49d0', 0.55)), dots = pal('accent', '#8d7eff');
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, top); g.addColorStop(0.55, mid); g.addColorStop(1, bot); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.translate(540, 1056); ctx.scale(1, 1.77); const h = ctx.createRadialGradient(0, 0, 0, 0, 0, 650); h.addColorStop(0, rgba(haze, 0.5 * (1 + 0.1 * Math.sin(lt * 0.9)))); h.addColorStop(1, rgba(haze, 0)); ctx.fillStyle = h; ctx.beginPath(); ctx.arc(0, 0, 650, 0, T2); ctx.fill(); ctx.restore();
    const r = rng(11); ctx.save();
    for (let i = 0; i < 110; i++) {
      const x = r() * W, y = r() * H, s = 1.2 + 2.2 * r() * r(), ph = r() * T2, a = 0.35 + 0.5 * r(), k = a * (0.7 + 0.3 * Math.sin(lt * (0.6 + r()) + ph));
      ctx.fillStyle = rgba(i % 5 ? mix(dots, '#ffffff', 0.7) : mix(dots, '#ffffff', 0.35), k); ctx.beginPath(); ctx.arc(x, y, s, 0, T2); ctx.fill();
    }
    for (let i = 0; i < 9; i++) {
      const x = r() * W, y = r() * H, s = 9 + 7 * r(), k = 0.5 + 0.4 * Math.sin(lt * 0.8 + i * 1.7); ctx.fillStyle = rgba('#ffffff', 0.55 * clamp(k));
      ctx.beginPath(); ctx.moveTo(x, y - s); ctx.quadraticCurveTo(x, y, x + s, y); ctx.quadraticCurveTo(x, y, x, y + s); ctx.quadraticCurveTo(x, y, x - s, y); ctx.quadraticCurveTo(x, y, x, y - s); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  },
});
// a sea seen across to the horizon, with a beach in front: the sea's level is the place's own, a shot that needs a level draws h.water
place('sea', {
  cannot: ['underwater', 'under water', 'beneath', 'seabed', 'sea floor', 'seafloor', 'sea wall', 'seawall', 'deep sea', 'submarine', 'aquarium', 'pool', 'harbour wall', 'cliff*', 'lighthouse', 'ship', 'boat'],
  names: ['sea', 'ocean', 'shore', 'seashore', 'sea shore', 'coast', 'coastline', 'beach', 'seaside', 'sea and shore'], filler: [],
  draw(lt) {
    const d = soft(), water = d ? mix(pal('tag_sea', '#2f7fe8'), pal('bg', '#0b072e'), 0.25) : C('water', '#35b6e8'), sky0 = d ? mix(pal('bg', '#0b072e'), '#ffffff', 0.05) : mix(water, paper(), 0.78), sky1 = d ? mix(pal('bg', '#0b072e'), '#6a2a7a', 0.35) : mix(water, paper(), 0.92);
    const sand = d ? mix('#e8b66a', pal('bg', '#0b072e'), 0.3) : mix(C('follow', '#ffc61a'), paper(), 0.62), foam = mix(water, '#ffffff', 0.8), hor = 720;
    const g = ctx.createLinearGradient(0, 0, 0, hor); g.addColorStop(0, sky0); g.addColorStop(1, sky1); ctx.fillStyle = g; ctx.fillRect(0, 0, W, hor);
    ctx.fillStyle = rgba(mix(sky1, '#ffffff', 0.5), d ? 0.12 : 0.55);
    for (let i = 0; i < 4; i++) { const x = mod(i * 330 + lt * (8 + 3 * i), W + 500) - 250, y = 150 + i * 130; ctx.beginPath(); ctx.ellipse(x, y, 180, 38, 0, 0, T2); ctx.ellipse(x + 90, y - 22, 110, 34, 0, 0, T2); ctx.fill(); }
    const sg = ctx.createLinearGradient(0, hor, 0, 1500); sg.addColorStop(0, mix(water, d ? '#000000' : paper(), d ? 0.15 : 0.25)); sg.addColorStop(1, water); ctx.fillStyle = sg; ctx.fillRect(0, hor, W, H - hor);
    ctx.lineCap = 'round';
    for (let j = 0; j < 9; j++) { const y = hor + 40 + j * j * 7 + j * 20, amp = 5 + j * 1.5, w = 120 + j * 40; ctx.strokeStyle = rgba(foam, 0.12 + 0.03 * j); ctx.lineWidth = 3 + j * 0.4; ctx.beginPath(); for (let x = -40; x <= W + 40; x += 20) { const yy = y + amp * Math.sin(x / w * 3 + lt * (0.5 + 0.05 * j) + j); x === -40 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy); } ctx.stroke(); }
    const edge = x => 1440 + 60 * Math.sin(x / 190 + 0.8) + 24 * Math.sin(x / 70) + 26 * Math.sin(lt * 0.6 + x / 300);
    const wet = new Path2D(); wet.moveTo(0, H); for (let x = 0; x <= W; x += 20) wet.lineTo(x, edge(x)); wet.lineTo(W, H); wet.closePath();
    ctx.fillStyle = mix(sand, water, 0.3); ctx.fill(wet);
    const dry = new Path2D(); dry.moveTo(0, H); for (let x = 0; x <= W; x += 20) dry.lineTo(x, edge(x) + 90 + 30 * Math.sin(x / 150 + 2)); dry.lineTo(W, H); dry.closePath(); ctx.fillStyle = sand; ctx.fill(dry);
    ctx.strokeStyle = rgba(foam, 0.85); ctx.lineWidth = 9; ctx.beginPath(); for (let x = 0; x <= W; x += 20) x ? ctx.lineTo(x, edge(x)) : ctx.moveTo(x, edge(x)); ctx.stroke();
    ctx.strokeStyle = rgba(foam, 0.35); ctx.lineWidth = 5; ctx.beginPath(); for (let x = 0; x <= W; x += 20) x ? ctx.lineTo(x, edge(x) - 40 + 12 * Math.sin(x / 80 - lt)) : ctx.moveTo(x, edge(x) - 40); ctx.stroke();
    const v = ctx.createLinearGradient(0, 560, 0, 1400); v.addColorStop(0, rgba(sky1, 0)); v.addColorStop(0.2, rgba(sky1, d ? 0.25 : 0.35)); v.addColorStop(0.8, rgba(sky1, d ? 0.25 : 0.35)); v.addColorStop(1, rgba(sky1, 0)); ctx.fillStyle = v; ctx.fillRect(0, 560, W, 840);
  },
});

// the soft look draws each thing at this scale (and its box too), so that half the longest side of what the stage measures of it is 272 px at
// scale 1 (the kurzgesagt rule: a shot draws a thing of radius R at scale R / 272). The stage's own box measure gave these numbers (a test checks them)
const FIT = { haemoglobin: 0.834, oxygen: 3.17, carbon_dioxide: 2.628, water: 2.364, red_blood_cell: 0.774, lungs: 0.63, heart: 0.704, muscle_cell: 0.633, black_hole: 0.806, sunbeam: 0.742, light_scattering: 0.698, sky: 0.698 };
for (const id in FIT) THINGS[id].fit = FIT[id];

// ---------- the library's own API for the engine and the stage ----------
const API = {
  THINGS, PLACES, LOW_SUN, LONG_WAY,
  // null when the spoken lines (a text for each shot) tell the story of the colour of our own sky, else why not: {word} or {needs} (engine/sky.mjs)
  offSky: said => offStory(SKY_STORY, {}, said),
  // the thing or place an asset or background name belongs to, or null; a is {id, kind, description} (a place: {name}). said: the plan's spoken lines, a text for each shot,
  // for the things that belong to one story only: why.story is then {thing, word} (a word that may not be there) or {thing, needs} (one that is missing)
  matchThing(a, why, said = '') {
    if (!a || a.kind === 'character' || a.kind === 'vehicle') return null;
    const w = words(a.id);
    for (const t of Object.values(THINGS)) if (named(w, t.names, new Set([...FILLER, ...t.filler]))) {
      const word = cannotShow(a, t.cannot, t.except); if (word) { if (why) why.blocked = { thing: t.id, word }; return null; }
      const off = t.story && offStory(t.story, a, [].concat(said)); if (off) { if (why) why.story = { thing: t.id, ...off }; return null; }
      return t.id;
    }
    return null;
  },
  // the place a background belongs to, by its name; its description may still send it back to the model (an underwater ocean, a sea wall,
  // a room called space): why.blocked is then {place, word}
  matchPlace(b, look, why) {
    if (!b || b.plain) return null;
    const w = words(b.name);
    for (const t of Object.values(PLACES)) if (!(t.skip || []).includes(look) && named(w, t.names, PLACE_FILLER)) {
      const word = cannotShow({ id: b.name, description: b.description }, t.cannot); if (word) { if (why) why.blocked = { place: t.id, word }; return null; }
      return t.id;
    }
    return null;
  },
};
window.READY = API;

// the asset's own code: one call into the library
API.assetCode = (id, asset) => `function drawAsset(ctx, p, h, kit) {\n  return h.ready(${JSON.stringify(id)}, p${asset ? ', ' + JSON.stringify(asset) : ''});\n}`;

const STAGE_PARAMS = ['t', 'dt', 'line', 'who', 'mouth', 'flip', 'front', 'pose', 'glow']; // glow: the kurzgesagt template passes it to every thing; a ready thing has its own halo
window.useReady = spec => {
  window.READY_SPEC = spec || window.READY_SPEC || {}; LOOK = window.READY_SPEC.look === 'soft' ? 'soft' : 'ink';
  HK.ready = (id, p, asset) => {
    const t = THINGS[id]; if (!t) throw new Error(`no ready drawing "${id}"; the library has ${Object.keys(THINGS).join(', ')}`);
    p = p && typeof p === 'object' ? p : {};
    // while a shot is being checked, a param the drawing does not have is an error that names the real ones (it would silently draw the
    // default); in the final render it is ignored. t, dt, line, who, mouth, flip, front, pose and glow belong to the stage or the template, not to the drawing
    if (typeof STRICT !== 'undefined' && STRICT && typeof IN_SHOT !== 'undefined' && IN_SHOT) {
      const own = t.params.map(q => q.name), bad = Object.keys(p).filter(k => !own.includes(k) && !(t.old || []).includes(k) && !(t.engine || []).includes(k) && !STAGE_PARAMS.includes(k));
      if (bad.length) throw new Error(`the ready drawing "${id}" has no param ${bad.map(k => `"${k}"`).join(', ')}; its params are: ${own.join(', ')}`);
    }
    // in the soft look every thing is drawn so that half the longest side of what is drawn is 272 px at scale 1 (the template's R / 272 rule)
    const k = soft() && t.fit ? t.fit : 1; if (k !== 1 && p.into) p = { ...p, into: { ...p.into, x: p.into.x / k, y: p.into.y / k, r: p.into.r / k } };
    withLine(p); ASSET = asset || null; ctx.save(); try { if (k !== 1) ctx.scale(k, k); const got = t.draw(p) || {}; return k === 1 ? got : Object.fromEntries(Object.entries(got).map(([n, v]) => [n, Array.isArray(v) && v.length === 2 ? [v[0] * k, v[1] * k] : v])); } finally { ctx.restore(); ASSET = null; }
  };
  // a matched place replaces that place of the kit's background and nothing else the kit draws
  window.readyKit = kit => {
    const map = (window.READY_SPEC && window.READY_SPEC.places) || {};
    if (!kit || typeof kit.bg !== 'function' || !Object.keys(map).length) return kit;
    const bg0 = kit.bg; kit.bg = function (c, lt, name, ...r) { const id = map[name]; if (!id || !PLACES[id]) return bg0.call(this, c, lt, name, ...r); LW = soft() ? 0 : 7; PLACES[id].draw(window.READY_HOLD ? 0 : num(lt, 0)); };
    return kit;
  };
};
})();
