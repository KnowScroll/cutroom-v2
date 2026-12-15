// cutroom-v2 #141: ready-made drawing for a template with "drawing: ink" in its checks (breakdown-explainer). Run 20261213-183155 showed
// that a small model copies and calls better than it invents: its own "wall of cells" and "tube" drew nothing at all (h.rr was given ctx
// first, h.rng(8) was used as a number, beginPath() came again before fill()), so the places were a pale field with dots in it. These
// helpers draw the things any topic in this look needs: solid bodies with seats, a traveller, a person, and places that move.
// A classic script after stage_asset.html's own: it uses that script's ctx, rr, cache, rng, pal ... and adds nothing until
// window.useInk() is called (asset_reel.mjs and setupCode do so for such a template), so no other template sees any of it.
'use strict';
(() => {
const T2 = Math.PI * 2, LINE = 7, INK = '#1d1a4a', PAPER = '#fffaf0';
const ink = () => pal('ink', INK), paper = () => pal('paper', PAPER), col = (c, d) => pal(c, /^(#|rgb)/i.test(String(d)) ? d : pal(d, '#b9c7c6'));
const num = (v, d) => (v == null || !Number.isFinite(+v) ? d : +v), within = (v, d, lo, hi) => clamp(num(v, d), lo, hi), opt = o => (o && typeof o === 'object' ? o : {}), mod = (a, n) => ((a % n) + n) % n;
// sizes and counts come from a model: a band that ends above its start, a width of -40 or a million teeth must draw something plain and end
const band = (y0, y1) => { const a = within(y0, 0, -H, 2 * H); return [a, Math.max(a + 1, within(y1, a + 1, -H, 2 * H))]; }, hues = (v, d) => (Array.isArray(v) && v.length ? v.slice(0, 12).map(c => col(c, d[0])) : d);
const line = (path, w = LINE, c = ink()) => { ctx.lineWidth = w; ctx.strokeStyle = c; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(path); };
const oval = (x, y, rx, ry = rx, a = 0) => { const p = new Path2D(); p.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), a, 0, T2); return p; };
const box = (x, y, w, hh, r) => { const p = new Path2D(); p.roundRect(x, y, Math.max(0.01, w), Math.max(0.01, hh), Math.max(0, Math.min(r, w / 2, hh / 2))); return p; };
// a thick round-ended limb, wider at one end
const limb = (x1, y1, r1, x2, y2, r2) => { const a = Math.atan2(y2 - y1, x2 - x1), p = new Path2D(); p.arc(x1, y1, r1, a + Math.PI / 2, a - Math.PI / 2); p.arc(x2, y2, r2, a - Math.PI / 2, a + Math.PI / 2); p.closePath(); return p; };
// a closed path through the points: smooth, or with corners rounded by a few px (sharp)
function outline(pts, sharp) {
  const p = new Path2D(), n = pts.length, P = i => pts[mod(i, n)];
  if (sharp) {
    const m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; p.moveTo(...m(P(-1), P(0)));
    for (let i = 0; i < n; i++) { const a = P(i - 1), b = P(i), c = P(i + 1), r = Math.min(sharp === true ? 14 : within(sharp, 14, 0, 400), Math.hypot(b[0] - a[0], b[1] - a[1]) / 3, Math.hypot(c[0] - b[0], c[1] - b[1]) / 3); p.arcTo(b[0], b[1], c[0], c[1], r); p.lineTo(...m(b, c)); }
  } else {
    p.moveTo(...P(0));
    for (let i = 0; i < n; i++) { const a = P(i - 1), b = P(i), c = P(i + 1), d = P(i + 2); p.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]); }
  }
  p.closePath(); return p;
}
// paint a solid: flat fill, ink outline, seams and one pale highlight at the top left, and "seats": round places cut out of its edge, each
// with a dark lip, where another thing sits exactly. Returns {x, y, x0, y0, x1, y1, seats: [[x, y], ...]}
function solid(path, b, fill, o) {
  const c = col(fill, 'hero'), w = b.x1 - b.x0, hh = b.y1 - b.y0, lw = num(o.line, LINE);
  const seats = (Array.isArray(o.seats) ? o.seats : []).filter(s => Array.isArray(s) && s.length > 1 && s.every(v => Number.isFinite(+v))).map(s => [+s[0], +s[1], num(s[2], 48)]);
  ctx.save();
  if (seats.length) { for (const [x, y, r] of seats) { const hole = new Path2D(); hole.rect(b.x0 - 4000, b.y0 - 4000, w + 8000, hh + 8000); hole.addPath(oval(x, y, r)); ctx.clip(hole, 'evenodd'); } }
  ctx.fillStyle = c; ctx.fill(path); ctx.save(); ctx.clip(path);
  for (let i = 0, n = within(o.seams, 0, 0, 12); i < n; i++) {
    const q = new Path2D();
    if (o.sharp) { const x = b.x0 + w * (i + 1) / (n + 1); q.moveTo(x, b.y0 + hh * 0.12); q.lineTo(x, b.y1 - hh * 0.12); } else q.ellipse(b.x0 + w * 0.46, b.y0 + hh * 0.46, w * (0.2 + 0.13 * i), hh * (0.2 + 0.13 * i), 0, 0.5, 1.9);
    line(q, 8, rgba(ink(), 0.4));
  }
  if (o.shine !== false) { ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fill(o.sharp ? box(b.x0 + w * 0.08, b.y0 + hh * 0.1, w * 0.5, Math.min(18, hh * 0.12), 9) : oval(b.x0 + w * 0.3, b.y0 + hh * 0.22, w * 0.15, hh * 0.06, -0.5)); }
  for (const [x, y, r] of seats) line(oval(x, y, r), lw * 4.4);
  ctx.restore(); line(path, lw); ctx.restore();
  return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, ...b, seats: seats.map(s => [s[0], s[1]]) };
}
function body(pts, fill, o) {
  if (!Array.isArray(pts) || pts.length < 3 || !pts.every(p => Array.isArray(p) && Number.isFinite(+p[0]) && Number.isFinite(+p[1]))) throw new Error('h.body(points, fill, o): points is a list of 3 or more [x, y] around the outline');
  const P = pts.map(p => [+p[0], +p[1]]), xs = P.map(p => p[0]), ys = P.map(p => p[1]);
  return solid(outline(P, opt(o).sharp), { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }, fill, opt(o));
}
function ball(x, y, r, fill, o) { o = opt(o); if (typeof offSeat === 'function') offSeat(x, y); r = Math.max(0, r); const ry = Math.max(0, num(o.ry, r)); return solid(oval(x, y, r, ry, num(o.turn, 0)), { x0: x - r, x1: x + r, y0: y - ry, y1: y + ry }, fill, o); }
function slab(x, y, w, hh, fill, o) {
  o = { sharp: true, ...opt(o) }; w = Math.max(1, w); hh = Math.max(1, hh); const s = solid(box(x, y, w, hh, num(o.r, 28)), { x0: x, x1: x + w, y0: y, y1: y + hh }, fill, o);
  if (o.bolts) for (const [px, py] of [[x + 30, y + 30], [x + w - 30, y + 30], [x + 30, y + hh - 30], [x + w - 30, y + hh - 30]]) { ctx.fillStyle = mix(col(fill, 'hero'), ink(), 0.35); ctx.fill(oval(px, py, 10)); line(oval(px, py, 10), 4); }
  return s;
}
// the traveller: one small solid thing, about 120 px at size 1, never a lone dot
function bit(x, y, s, o) {
  o = opt(o); const c = col(o.colour || o.color, 'follow'), kind = String(o.kind || 'pair');
  const paint = (p, f = c) => { ctx.fillStyle = f; ctx.fill(p); line(p, 6); }, dot = (px, r, f) => { paint(oval(px, 0, r), f); ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fill(oval(px - r * 0.34, -r * 0.42, r * 0.26, r * 0.15, -0.6)); };
  ctx.save(); ctx.translate(x, y); ctx.rotate(num(o.turn, 0)); ctx.scale(num(s, 1), num(s, 1)); ctx.globalAlpha *= clamp(num(o.alpha, 1));
  if (kind === 'triple') { dot(-42, 25); dot(42, 25); dot(0, 32, mix(c, ink(), 0.3)); }
  else if (kind === 'drop') { const p = new Path2D(); p.moveTo(0, -58); p.bezierCurveTo(16, -26, 40, -6, 40, 20); p.arc(0, 20, 40, 0, Math.PI); p.bezierCurveTo(-40, -6, -16, -26, 0, -58); p.closePath(); paint(p); ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fill(oval(-15, 18, 8, 15, 0.3)); }
  else if (kind === 'puff') { const p = new Path2D(); p.moveTo(-58, 26); p.bezierCurveTo(-84, 22, -74, -20, -44, -14); p.bezierCurveTo(-34, -52, 18, -52, 26, -20); p.bezierCurveTo(58, -34, 80, 4, 54, 26); p.closePath(); paint(p); }
  else if (kind === 'spark') paint(outline([[10, -60], [-34, 8], [-4, 8], [-12, 60], [34, -12], [4, -12]], 4));
  else if (kind === 'ball') dot(0, 44);
  else { dot(25, 34); dot(-25, 34); }
  ctx.restore();
}
// a toothed wheel, turned by a
function gear(x, y, r, a, fill, o) {
  r = Math.max(0, r); const n = Math.round(within(opt(o).teeth, clamp(r / 14, 8, 18), 3, 60)), d = r * 0.16, p = new Path2D(), A = num(a, 0), c = col(fill, '#b9c7c6');
  for (let i = 0; i < n; i++) for (const [f, R] of [[0, r - d], [0.16, r - d], [0.26, r], [0.56, r], [0.66, r - d]]) p.lineTo(x + Math.cos(A + (i + f) / n * T2) * R, y + Math.sin(A + (i + f) / n * T2) * R);
  p.closePath(); ctx.fillStyle = c; ctx.fill(p); line(p);
  for (let i = 0; i < 5; i++) { const q = oval(x + Math.cos(A + i / 5 * T2) * r * 0.5, y + Math.sin(A + i / 5 * T2) * r * 0.5, r * 0.13); ctx.fillStyle = mix(c, ink(), 0.25); ctx.fill(q); line(q, 5); }
  ctx.fillStyle = paper(); ctx.fill(oval(x, y, r * 0.2)); line(oval(x, y, r * 0.2)); return { x, y, x0: x - r, x1: x + r, y0: y - r, y1: y + r };
}

// a person from the side, facing right, feet at (x, y), hgt px tall, with no drawn face. Returns where the body's parts are
const POSES = ['run', 'walk', 'stand', 'reach', 'hold', 'sit'];
function person(x, y, hgt, o) {
  o = opt(o); const pose = POSES.includes(o.pose) ? o.pose : 'stand', run = pose === 'run', moving = run || pose === 'walk', sit = pose === 'sit', amp = run ? 1 : 0.5, t = num(o.t, 0), s = within(hgt, 800, 20, 8000) / 930, ph = t * (run ? 8.4 : 5.2) + 0.9;
  const skin = o.skin || '#b5613d', far = mix(skin, ink(), 0.28), top = col(o.top, 'paper'), shorts = col(o.bottom, 'ink'), shoe = col(o.shoe, 'strong'), stripe = pal('strong', '#c8321f'), hot = String(o.hot || ''), heat = clamp(num(o.heat, 1));
  const bob = moving ? -14 * amp * Math.abs(Math.sin(ph)) : 2 * Math.sin(t * 2), hip = [-30, (sit ? 230 : 60) + bob], N = [run ? 66 : pose === 'walk' ? 6 : -14, hip[1] - 270], out = {};
  const paint = (p, c, w = 8) => { ctx.fillStyle = c; ctx.fill(p); line(p, w); }, glow = (p, yes) => { if (yes) paint(p, mix('#c9573c', '#ff5a36', heat), 7); };
  // a leg as its knee and foot: a the thigh's angle from straight down, b the shin's
  const leg = (q, front) => {
    const sn = Math.sin(q); let a = front ? 0.09 : -0.13, knee = 0.05;
    if (moving) { a = (run ? 0.16 : 0.05) + 0.92 * amp * sn; knee = (run ? 0.25 : 0.08) + 1.35 * amp * Math.max(0, Math.sin(q - 1.35 + Math.PI) * 0.5 + 0.5) * (sn < 0.35 ? 1 : 0.75); } else if (sit) { a = 1.5; knee = 1.5; }
    const k = [hip[0] + Math.sin(a) * 205, hip[1] + Math.cos(a) * 205], b = a - knee; return { k, f: [k[0] + Math.sin(b) * 205, k[1] + Math.cos(b) * 205], a, b };
  };
  const drawLeg = (q, c, front) => {
    const g = leg(q, front), calf = oval(lerp(g.k[0], g.f[0], 0.32) - Math.cos(g.b) * 14, lerp(g.k[1], g.f[1], 0.32) + Math.sin(g.b) * 14, 32, 68, -g.b);
    paint(limb(...g.k, 40, ...g.f, 21), c); line(calf, 16); ctx.fillStyle = c; ctx.fill(calf); ctx.fill(limb(...g.k, 36, ...g.f, 17));
    ctx.save(); ctx.translate(...g.f); ctx.rotate(moving ? -g.b * 0.9 : 0); const sh = new Path2D(); sh.moveTo(-30, -16); sh.quadraticCurveTo(-40, 34, -20, 38); sh.lineTo(96, 38); sh.quadraticCurveTo(104, 12, 60, 4); sh.lineTo(22, -22); sh.closePath(); paint(sh, shoe); ctx.fillStyle = paper(); ctx.fillRect(-24, 28, 118, 9); ctx.restore();
    paint(limb(...hip, 72, ...g.k, 42), c); const mid = [lerp(hip[0], g.k[0], 0.74), lerp(hip[1], g.k[1], 0.74)], low = [lerp(g.k[0], g.f[0], 0.34), lerp(g.k[1], g.f[1], 0.34)];
    if (front) { glow(oval(...mid, 60, 29, Math.PI / 2 - g.a), hot === 'thigh'); glow(oval(...low, 46, 22, Math.PI / 2 - g.b), hot === 'calf'); Object.assign(out, { thigh: mid, calf: low, foot: g.f }); }
    const L2 = o.long ? 190 : 66, w = o.long ? 50 : 74, pt = new Path2D(); ctx.save(); ctx.translate(...hip); ctx.rotate(Math.PI / 2 - g.a); pt.moveTo(L2, -w); pt.lineTo(0, -77); pt.arc(0, 0, 77, -Math.PI / 2, Math.PI / 2, true); pt.lineTo(L2, w); pt.closePath(); paint(pt, shorts); ctx.restore();
  };
  const ARM = { reach: [1.75, 0.12], hold: [0.5, 1.2], sit: [0.7, 0.9] };
  const arm = (q, c, front) => {
    const [a, bend] = moving ? [-0.15 - 0.95 * amp * Math.sin(q), run ? 1.55 : 0.5] : (front && ARM[pose]) || [front ? 0.1 : -0.1, 0.15], sh = [N[0] - 18, N[1] + 46], e = [sh[0] + Math.sin(a) * 128, sh[1] + Math.cos(a) * 128], b = a + bend, w = [e[0] + Math.sin(b) * 122, e[1] + Math.cos(b) * 122];
    paint(limb(...e, 27, ...w, 20), c); paint(oval(w[0] + Math.sin(b) * 16, w[1] + Math.cos(b) * 16, 28), c); paint(limb(...sh, 37, ...e, 27), c);
    if (front) { const m = u => [lerp(sh[0], e[0], u), lerp(sh[1], e[1], u)]; glow(limb(...m(0.3), 22, ...m(0.78), 16), hot === 'arm'); out.hand = [w[0] + Math.sin(b) * 22, w[1] + Math.cos(b) * 22]; }
  };
  ctx.save(); ctx.translate(x, y - 508 * s); ctx.scale(s, s);
  arm(ph + Math.PI, far, false); drawLeg(ph + Math.PI, far, false);
  const head = oval(N[0] + 52, N[1] - 122, 66, 78, 0.18), nose = new Path2D(), hair = new Path2D(); paint(limb(N[0] - 4, N[1] + 10, 34, N[0] + 26, N[1] - 60, 30), skin);
  nose.moveTo(N[0] + 108, N[1] - 122); nose.lineTo(N[0] + 134, N[1] - 100); nose.lineTo(N[0] + 104, N[1] - 88); nose.closePath(); line(head, 16); line(nose, 16); ctx.fillStyle = skin; ctx.fill(nose); ctx.fill(head);
  hair.ellipse(N[0] + 34, N[1] - 152, 70, 60, -0.1, Math.PI * 0.72, Math.PI * 1.95); hair.closePath(); ctx.fillStyle = col(o.hair, 'ink'); ctx.fill(hair);
  if (o.tail !== false) { const w = moving ? 1 : 0.15, q = new Path2D(); q.moveTo(N[0] - 24, N[1] - 150); q.quadraticCurveTo(N[0] - 60 - 40 * w, N[1] - 150 - 20 * w + 12 * w * Math.sin(ph * 2), N[0] - 56 - 76 * w, N[1] - 56 - 56 * w + 16 * w * Math.sin(ph * 2 + 1)); q.quadraticCurveTo(N[0] - 40 - 30 * w, N[1] - 100, N[0] - 18, N[1] - 108); q.closePath(); ctx.fill(q); }
  if (run) { ctx.save(); ctx.translate(N[0] + 50, N[1] - 150); ctx.rotate(0.14); ctx.fillStyle = stripe; ctx.fillRect(-68, -12, 134, 22); ctx.restore(); }
  glow(oval(N[0] + 44, N[1] - 132, 34, 30), hot === 'head'); out.head = [N[0] + 48, N[1] - 130];
  const trunk = limb(hip[0] + 4, hip[1] - 14, 70, N[0] - 12, N[1] + 62, 84); paint(trunk, top); ctx.save(); ctx.clip(trunk); ctx.translate(...hip); ctx.rotate(Math.atan2(N[0] - hip[0], 270)); ctx.fillStyle = stripe; ctx.fillRect(-120, -150, 260, 30); ctx.restore();
  out.chest = [N[0] + 4, N[1] + 70]; out.belly = [hip[0] + 14, hip[1] - 66];
  drawLeg(ph, skin, true); arm(ph, skin, true); glow(oval(...out.chest, 34, 42), hot === 'chest'); glow(oval(...out.belly, 38, 32), hot === 'belly'); ctx.restore();
  const at = ([px, py]) => [x + px * s, y - 508 * s + py * s];
  return { ...Object.fromEntries(Object.entries(out).map(([k, v]) => [k, at(v)])), x, y, x0: x - 220 * s, x1: x + 250 * s, y0: y - 930 * s, y1: y };
}

// ---- places: each fills the width of the frame between two heights and takes lt, so it moves by itself
const CELL = ['#ffb7a8', '#f58e80'], key = (...a) => 'ink:' + a.join('|'), strip = (im, w, off, y) => { for (let x = -mod(off, w); x < W; x += w) ctx.drawImage(im, x, y); };
const inBand = (y0, y1, f) => { ctx.save(); ctx.beginPath(); ctx.rect(0, y0, W, y1 - y0); ctx.clip(); f(); ctx.restore(); };
// a wall seen from the side: one row of flat cells at y, and the solid wall behind it out to the frame's edge (o.fill, a palette name or colour, default the first
// cell colour; o.fill: false for the row alone). side "floor": the open space is above y and the wall runs down to y 1920; "roof": the open space is below y and the
// wall runs up to y 0. The fill goes beneath what is drawn only in a template with a `field:` (the canvas is clear then, window.FIELD_ON); without one it is drawn plainly on top. Run 20261214-060500 called h.cells(1440, 'floor') as "everything below the captions" and the row alone left y 1544 to 1920 unpainted
function cells(y, side, lt, o) {
  o = opt(o); y = num(y, 0); const C = hues(o.colours, CELL), core = o.core === false ? '' : col(o.core, '#d96a62'), off = num(lt, 0) * num(o.speed, 0);
  const im = cache(key('cells', C, core), 400, 112, g => { for (let i = -1; i < 3; i++) { const x = i * 200 + 100, p = new Path2D(); p.moveTo(x - 102, 34); p.bezierCurveTo(x - 70, 4, x + 70, 4, x + 102, 34); p.lineTo(x + 102, 84); p.bezierCurveTo(x + 60, 100, x - 60, 100, x - 102, 84); p.closePath(); g.fillStyle = C[mod(i, 2) % C.length]; g.fill(p); line(p, 6, INK); if (core) { g.fillStyle = core; g.fill(oval(x, 52, 34, 14)); } } });
  if (o.fill !== false) { ctx.save(); if (window.FIELD_ON) ctx.globalCompositeOperation = 'destination-over'; ctx.fillStyle = col(o.fill, C[0]); if (side === 'roof') ctx.fillRect(0, -H, W, H + y - 52); else ctx.fillRect(0, y + 52, W, H); ctx.restore(); } // beneath whatever is drawn already (fibres, tiles) with a field, else on top; the row draws its own outline over it
  if (side === 'roof') { ctx.save(); ctx.translate(0, y); ctx.scale(1, -1); strip(im, 400, off, -8); ctx.restore(); } else strip(im, 400, off, y - 8);
}
// many small real things going by between two heights. o.draw(i): draws one at (0, 0), about 300 px wide; left out: round flat cells
function crowd(y0, y1, lt, o) {
  o = opt(o); [y0, y1] = band(y0, y1); lt = num(lt, 0); const r = rng(num(o.seed, 12)), n = clamp(num(o.n, 7), 0, 40), c = col(o.colour || o.color, '#ea7f78');
  const one = typeof o.draw === 'function' ? o.draw : () => { const p = oval(0, 0, 150, 84); ctx.fillStyle = c; ctx.fill(p); line(p, 6); ctx.fillStyle = mix(c, INK, 0.16); ctx.fill(oval(0, 4, 80, 38)); };
  inBand(y0, y1, () => {
    ctx.globalAlpha *= clamp(num(o.alpha, 0.6));
    for (let i = 0; i < n; i++) { const s = num(o.size, 0.8) * (0.7 + 0.6 * r()), x = mod(r() * 1700 + lt * num(o.speed, 140) * (0.8 + 0.4 * r()), 1700) - 310, y = lerp(y0 + 40, y1 - 40, r()) + Math.sin(lt * 0.8 + i) * 12, a = r() * 1.2 - 0.6 + lt * 0.12; ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s); one(i); ctx.restore(); }
  });
}
// a tube across the frame: its ground, things carried along in it, and its two walls ("cells", "pipe" or "none")
function channel(y0, y1, lt, o) {
  o = opt(o); [y0, y1] = band(y0, y1); lt = num(lt, 0); ctx.fillStyle = col(o.fill, '#fbc5ba'); ctx.fillRect(0, y0 - 32, W, y1 - y0 + 64); if (o.crowd !== false) crowd(y0, y1, lt, { speed: num(o.speed, 140), ...opt(o.crowd) });
  if (o.wall === 'none') return;
  if (o.wall === 'pipe') {
    const c = col(o.wallColour, '#b9c7c6');
    for (const y of [y0 - 52, y1]) { ctx.fillStyle = c; ctx.fillRect(-20, y, W + 40, 52); ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fillRect(-20, y + 8, W + 40, 10); line(box(-20, y, W + 40, 52, 0)); for (let x = 90; x < W; x += 300) { const f = box(x, y - 10, 60, 72, 10); ctx.fillStyle = mix(c, INK, 0.14); ctx.fill(f); line(f, 6); } }
    return;
  }
  const w = { speed: num(o.wallSpeed, 0), colours: o.colours, core: o.core, fill: false }; // a channel is one band: the walls must not paint over the places beside it
  cells(y0, 'roof', lt, w); cells(y1, 'floor', lt, w);
}
// long bundles lying across the frame that pull past each other: muscle, wood, cable, rope
function fibres(y0, y1, lt, o) {
  o = opt(o); [y0, y1] = band(y0, y1); lt = num(lt, 0); const c = col(o.fill, '#f58a63'), l = col(o.lines, '#c94f36'), core = o.core === false ? '' : col(o.core, '#8d4a8f'), rows = Math.max(1, Math.round((y1 - y0) / 173)), hh = (y1 - y0) / rows;
  const im = cache(key('fibres', c, l, core, Math.round(hh)), 1480, Math.ceil(hh) + 8, g => {
    const p = box(0, 4, 1480, hh - 2, 60); g.fillStyle = c; g.fill(p); g.save(); g.clip(p);
    for (let i = 0; i < 32; i++) { const q = new Path2D(); q.moveTo(i * 48, 0); q.quadraticCurveTo(i * 48 + 18, hh / 2, i * 48, hh); line(q, i & 1 ? 7 : 15, rgba(l, 0.75)); }
    g.fillStyle = 'rgba(255,250,240,0.4)'; g.fillRect(0, 22, 1480, 14); if (core) for (let i = 0; i < 6; i++) { const q = oval(150 + i * 250, hh * 0.76, 44, 15); g.fillStyle = core; g.fill(q); line(q, 5, INK); } g.restore(); line(p, LINE, INK);
  });
  inBand(y0, y1, () => {
    ctx.fillStyle = l; ctx.fillRect(0, y0, W, y1 - y0); const q = num(o.pull, 60) * Math.sin(lt * 2.4);
    for (let i = 0; i < rows; i++) { const y = y0 + i * hh, w = mod(lt * 620 + i * 560, 1800) - 360, g = ctx.createLinearGradient(w - 260, 0, w + 260, 0); ctx.drawImage(im, -200 + q * (i & 1 ? -1 : 1), y); g.addColorStop(0, 'rgba(255,240,225,0)'); g.addColorStop(0.5, 'rgba(255,240,225,0.4)'); g.addColorStop(1, 'rgba(255,240,225,0)'); ctx.fillStyle = g; ctx.fillRect(w - 260, y + 8, 520, hh - 12); }
  });
}
// big round rooms side by side, gently breathing: air sacs, foam, a sponge, bubbles in dough
function rooms(y0, y1, lt, o) {
  o = opt(o); [y0, y1] = band(y0, y1); lt = num(lt, 0); const f = col(o.fill, PAPER), e = col(o.edge, '#ffb7a8'), hh = Math.ceil(y1 - y0) + 120, size = clamp(num(o.size, 240), 90, 500), sx = size * 1.5, nx = Math.max(2, Math.ceil(1300 / sx)), wide = nx * sx;
  const im = cache(key('rooms', f, e, hh, size, num(o.seed, 5)), wide, hh, g => {
    g.fillStyle = mix(e, PAPER, 0.5); g.fillRect(0, 0, wide, hh); const r = rng(num(o.seed, 5)), q = [];
    for (let j = 0; j * size * 1.25 < hh + size; j++) for (let i = 0; i < nx; i++) q.push([(i + (j & 1 ? 0.5 : 0) + 0.24 * (r() - 0.5)) * sx, (j + 0.25 * (r() - 0.5)) * size * 1.25, size * (0.92 + 0.26 * r()), r() * 6]);
    for (const [x, y, R, a] of q) for (const dx of [-wide, 0, wide]) { const p = new Path2D(); for (let k = 0; k < 48; k++) { const b = k / 48 * T2, m = R * (1 + 0.05 * Math.sin(b * 5 + a)); p.lineTo(x + dx + Math.cos(b) * m, y + Math.sin(b) * m * 0.92); } p.closePath(); g.fillStyle = f; g.fill(p); line(p, 26, e); line(p, 5, INK); }
  });
  inBand(y0, y1, () => strip(im, wide, 100 + Math.sin(lt * 0.5) * 60, y0 - 60 + Math.sin(lt * 1.1) * 26));
}
// rows of blocks: tissue (core on), bricks, kitchen tiles, crates
function tiles(y0, y1, lt, o) {
  o = opt(o); [y0, y1] = band(y0, y1); const w = Math.round(within(o.w, 200, 24, W * 2)), hh = Math.round(within(o.h, 150, 24, H * 2)), C = hues(o.colours, ['#f8c4b4', '#f2ad9f']), core = o.core ? col(o.core === true ? '' : o.core, '#d4706e') : '', rows = clamp(Math.ceil((y1 - y0) / hh), 1, 100), gap = col(o.gap, mix(C[0], INK, 0.2)), r = num(o.r, core ? 56 : 10);
  const im = cache(key('tiles', w, hh, C, core, rows, gap, r, !!o.soft), w * 2, rows * hh, g => { g.fillStyle = gap; g.fillRect(0, 0, w * 2, rows * hh); for (let j = 0; j < rows; j++) for (let i = -1; i < 3; i++) { const x = i * w + (j & 1 ? w / 2 : 0), p = box(x + 6, j * hh + 6, w - 12, hh - 12, r); g.fillStyle = C[mod(i + j, 2) % C.length]; g.fill(p); line(p, 5, o.soft ? rgba(INK, 0.35) : INK); if (core) { g.fillStyle = core; g.fill(oval(x + w / 2 + 8, j * hh + hh / 2, w * 0.15, hh * 0.16)); } } });
  inBand(y0, y1, () => strip(im, w * 2, num(lt, 0) * num(o.speed, 0), y0));
}
// a thick pipe through the points, with something flowing inside it
function pipe(pts, lt, o) {
  o = opt(o); if (!Array.isArray(pts) || pts.length < 2) throw new Error('h.pipe(points, lt, o): points is a list of 2 or more [x, y]');
  const r = within(o.r, 46, 2, 500), c = col(o.fill, '#b9c7c6'), p = new Path2D(); pts.forEach((q, i) => { if (!i) p.moveTo(...q); else if (i < pts.length - 1) p.arcTo(...q, ...pts[i + 1], r * 1.5); else p.lineTo(...q); });
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; for (const [w, k] of [[r * 2 + LINE * 2, ink()], [r * 2, c], [r * 1.15, mix(c, INK, 0.28)]]) { ctx.lineWidth = w; ctx.strokeStyle = k; ctx.stroke(p); }
  if (o.flow !== false) { ctx.setLineDash([r * 1.1, r * 1.3]); ctx.lineDashOffset = -num(lt, 0) * num(o.speed, 160); ctx.lineWidth = r * 0.62; ctx.strokeStyle = col(o.flow, 'follow'); ctx.stroke(p); } ctx.restore();
}
const hills = (c, hgt, seed, y, off) => strip(cache(key('hill', seed, c), 2160, 420, g => { const r = rng(seed), a = [0, 1, 2].map(() => r() * 6), p = new Path2D(); p.moveTo(-20, 440); for (let x = -20; x <= 2180; x += 20) { const u = x / 2160 * T2; p.lineTo(x, 420 - hgt * (0.68 + 0.18 * Math.sin(u * 2 + a[0]) + 0.12 * Math.sin(u * 5 + a[1]) + 0.03 * Math.sin(u * 11 + a[2]))); } p.lineTo(2180, 440); p.closePath(); g.fillStyle = c; g.fill(p); line(p, 6, INK); }), 2160, off, y);
const cloud = () => { const q = new Path2D(); q.moveTo(-110, 30); q.bezierCurveTo(-150, 24, -140, -22, -92, -20); q.bezierCurveTo(-70, -70, 20, -70, 36, -26); q.bezierCurveTo(90, -50, 140, 4, 100, 30); q.closePath(); ctx.fillStyle = PAPER; ctx.fill(q); line(q, 5, rgba(INK, 0.5)); };
const grass = () => cache(key('grass'), 1200, 420, g => {
  const r = rng(17), p = new Path2D(); p.moveTo(-20, 440); p.lineTo(-20, 50); p.lineTo(0, 50); for (let x = 0; x < 1200; x += 100) p.quadraticCurveTo(x + 50, 8, x + 100, 50); p.lineTo(1220, 50); p.lineTo(1220, 440); p.closePath(); g.fillStyle = '#8fc27c'; g.fill(p); line(p, LINE, INK);
  for (let i = 0; i < 16; i++) { const x = 40 + i * 74 + r() * 20, y = 120 + r() * 220; if (i % 3) { const q = new Path2D(); for (const [a, b] of [[-20, 34], [0, 46], [20, 34]]) { q.moveTo(x + a, y); q.lineTo(x + a * 1.3, y - b); } line(q, 8, '#4f8a55'); } else { for (let k = 0; k < 6; k++) { const q = oval(x + Math.cos(k / 6 * T2) * 17, y + Math.sin(k / 6 * T2) * 17, 12); g.fillStyle = PAPER; g.fill(q); line(q, 4, INK); } g.fillStyle = '#e8694a'; g.fill(oval(x, y, 12)); line(oval(x, y, 12), 4, INK); } }
});
// the viewer's world outside: sky, low sun, hills, a ground that goes by ("track", "road" or "grass") and grass below the captions.
// o.speed: 1 the pace of a runner, 0 standing still (only the clouds move)
function outdoors(lt, o) {
  o = opt(o); lt = num(lt, 0); const y = num(o.y, 1300), kind = ['road', 'grass'].includes(o.ground) ? o.ground : 'track', T = lt * num(o.speed, 1);
  ctx.fillStyle = col(o.sky, '#fff1cf'); ctx.fillRect(0, 0, W, H); ctx.fillStyle = col(o.sun, '#ffd9a6'); ctx.fill(oval(540, y - 480, 400));
  for (const [x, cy, s] of [[180, 300, 1], [760, 210, 0.8], [1330, 380, 1.1]]) { ctx.save(); ctx.translate(mod(x + lt * 26, 1700) - 300, cy); ctx.scale(s, s); cloud(); ctx.restore(); }
  hills('#f0a27e', 300, 3, y - 460, T * 36); ctx.fillStyle = '#f0a27e'; ctx.fillRect(0, y - 50, W, 60); hills('#d97a66', 210, 8, y - 370, T * 90 + 400); ctx.fillStyle = '#d97a66'; ctx.fillRect(0, y - 10, W, 14);
  ctx.fillStyle = { track: '#e8694a', road: '#a3a5ba', grass: '#a9cf95' }[kind]; ctx.fillRect(0, y, W, H - y); ctx.fillStyle = ink(); ctx.fillRect(0, y, W, 7);
  if (kind !== 'grass') for (const [dy, w, sp] of [[12, 7, 420], [98, 10, 560], [220, 14, 760]]) { ctx.fillStyle = PAPER; if (kind === 'track') ctx.fillRect(0, y + dy, W, w); ctx.fillStyle = kind === 'road' ? PAPER : rgba(INK, 0.35); for (let i = 0; i < 5; i++) ctx.fillRect(mod(i * 300 - T * sp, 1500) - 300, y + dy + w + 16, 150, w * 0.8); }
  strip(grass(), 1200, T * 1240, y + 260);
}
// the viewer's world inside: a room with a window, a shelf, a lamp that swings, and a counter (its top at y) to stand things on
function indoors(lt, o) {
  o = opt(o); lt = num(lt, 0); const y = num(o.y, 1300), wall = col(o.wall, '#fff1cf'), wood = col(o.counter, '#f0c27a'), flat = { r: 8, shine: false };
  ctx.fillStyle = wall; ctx.fillRect(0, 0, W, y); tiles(y - 330, y, 0, { w: 180, h: 110, colours: [mix(wall, '#ffffff', 0.5), wall], gap: mix(wall, '#f0a27e', 0.5), r: 8, soft: true });
  const wx = 640, wy = y - 970, ww = 360, wh = 420, pane = box(wx, wy, ww, wh, 24), bar = new Path2D(); ctx.save(); ctx.clip(pane); ctx.fillStyle = '#cfe6ee'; ctx.fillRect(wx, wy, ww, wh); ctx.fillStyle = '#ffd9a6'; ctx.fill(oval(wx + 250, wy + 120, 60));
  for (const [a, b, s] of [[0, 130, 0.9], [330, 240, 0.7]]) { ctx.save(); ctx.translate(wx + mod(a + lt * 40, 660) - 150, wy + b); ctx.scale(s, s); cloud(); ctx.restore(); } ctx.fillStyle = '#8fc27c'; ctx.fill(oval(wx + 120, wy + wh + 60, 260, 140)); ctx.restore();
  bar.moveTo(wx + ww / 2, wy); bar.lineTo(wx + ww / 2, wy + wh); bar.moveTo(wx, wy + wh / 2); bar.lineTo(wx + ww, wy + wh / 2); line(bar, 9); line(pane, 12);
  const sy = y - 640; slab(70, sy, 460, 34, wood, flat); [['#c8321f', 80], ['#158a78', 110], ['#ffc61a', 70], ['#5b7cf0', 96]].forEach(([c, hh], i) => { const x = 100 + i * 108; slab(x, sy - hh, 74, hh, mix(c, PAPER, 0.25), { r: 16 }); slab(x + 8, sy - hh - 20, 58, 22, '#b9c7c6', flat); });
  ctx.save(); ctx.translate(310, 0); ctx.rotate(0.07 * Math.sin(lt * 1.5)); const cord = new Path2D(), shade = outline([[-40, 190], [40, 190], [110, 290], [-110, 290]], 12); cord.moveTo(0, -20); cord.lineTo(0, 190); line(cord, 8); ctx.fillStyle = '#ffd9a6'; ctx.fill(oval(0, 296, 34, 26)); line(oval(0, 296, 34, 26), 6); ctx.fillStyle = '#158a78'; ctx.fill(shade); line(shade); ctx.restore();
  ctx.fillStyle = mix(wood, INK, 0.1); ctx.fillRect(0, y, W, H - y); for (let i = 0; i < 3; i++) { slab(24 + i * 350, y + 96, 332, 700, wood, { r: 18, shine: false }); slab(130 + i * 350, y + 150, 120, 26, '#b9c7c6', flat); } slab(-30, y, W + 60, 62, mix(wood, PAPER, 0.45), flat);
  const q = 16 * Math.sin(lt * 2.2); for (const [x, c] of [[110, '#c8321f'], [810, '#158a78']]) { const cl = outline([[x, y + 250], [x + 150, y + 250], [x + 150 + q, y + 520], [x + 75 + q * 1.3, y + 560], [x + q, y + 520]], 10); ctx.fillStyle = c; ctx.fill(cl); ctx.save(); ctx.clip(cl); ctx.fillStyle = PAPER; for (let k = 0; k < 3; k++) ctx.fillRect(x - 40, y + 310 + k * 74, 280, 22); ctx.restore(); line(cl); }
}
// inside a machine: pale plates with bolts, pipes along the top, gears turning below the captions. The stage stays clear
function machine(lt, o) {
  o = opt(o); const f = col(o.fill, '#dfe6e4'), part = col(o.part, '#b9c7c6'), warm = col(o.warm, '#f0c27a'), v = num(o.speed, 1) * num(lt, 0); ctx.fillStyle = f; ctx.fillRect(0, 0, W, H);
  ctx.drawImage(cache(key('plates', f, part), W, H, g => { for (const [x, y, w, hh] of [[-30, 330, 560, 520], [550, 330, 560, 520], [-30, 870, 1140, 610]]) { const p = box(x, y, w, hh, 26); g.fillStyle = mix(f, PAPER, 0.35); g.fill(p); line(p, 5, rgba(INK, 0.45)); for (const [a, b] of [[x + 56, y + 42], [x + w - 56, y + 42], [x + 56, y + hh - 42], [x + w - 56, y + hh - 42]]) { g.fillStyle = part; g.fill(oval(a, b, 13)); line(oval(a, b, 13), 5, INK); } } }), 0, 0);
  if (o.pipes !== false) { pipe([[-80, 250], [420, 250], [420, -80]], v, { r: 34, fill: warm, flow: false }); pipe([[-80, 110], [760, 110], [760, 250], [1180, 250]], v, { r: 50, fill: part, flow: o.flow }); }
  ctx.fillStyle = mix(part, INK, 0.25); ctx.fillRect(0, 1500, W, H - 1500); ctx.fillStyle = ink(); ctx.fillRect(0, 1497, W, LINE); const a = v * 0.9;
  gear(150, 1720, 190, a, warm); gear(462, 1790, 150, -a * 1.26 + 0.1, part); gear(770, 1730, 180, a * 1.05, part); gear(1030, 1830, 120, -a * 1.58 + 0.12, warm);
}

// ---- small staging helpers
// a point on a bowed way from a to b (u 0 to 1), for a traveller
const bow = (a, b, u, hgt) => { const e = easeInOut(u), dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, k = num(hgt, 90) * Math.sin(e * Math.PI); return [lerp(a[0], b[0], e) - dy / l * k, lerp(a[1], b[1], e) + dx / l * k]; };
function arrow(a, b, o) {
  if (![a, b].every(q => Array.isArray(q) && q.length > 1)) throw new Error('h.arrow([x1, y1], [x2, y2], o): two points');
  o = opt(o); const w = within(o.w, 13, 1, 200), m = bow(a, b, 0.5, num(o.bow, 0) * 2), t = Math.atan2(b[1] - m[1], b[0] - m[0]), c = col(o.colour || o.color, 'ink'), p = new Path2D(), e = [b[0] - Math.cos(t) * w * 2, b[1] - Math.sin(t) * w * 2], n = [-Math.sin(t) * w * 1.9, Math.cos(t) * w * 1.9];
  p.moveTo(a[0], a[1]); p.quadraticCurveTo(m[0], m[1], e[0], e[1]); line(p, w, c); ctx.fillStyle = c; ctx.fill(outline([b, [e[0] + n[0], e[1] + n[1]], [e[0] - n[0], e[1] - n[1]]], 3));
}
// a round window that opens beside a part and shows its inside: draw(R) draws around (0, 0), clipped to the ring
function inset(x, y, r, to, k, draw) {
  const R = within(r, 220, 0, H) * easeBack(clamp(num(k, 10) / 0.55)); if (R < 4) return null; const ring = oval(x, y, R); ctx.save();
  if (Array.isArray(to)) { const a = Math.atan2(to[1] - y, to[0] - x); for (const [w, c] of [[16, ink()], [8, paper()]]) for (const s of [-1.25, 1.25]) { const p = new Path2D(); p.moveTo(to[0], to[1]); p.lineTo(x + Math.cos(a + s) * R * 0.97, y + Math.sin(a + s) * R * 0.97); line(p, w, c); } }
  ctx.save(); ctx.clip(ring); ctx.fillStyle = paper(); ctx.fill(ring); ctx.translate(x, y); if (typeof draw === 'function') draw(R); ctx.restore(); line(ring, 26); line(ring, 12, paper()); ctx.restore(); return { x, y, x0: x - R, x1: x + R, y0: y - R, y1: y + R };
}
// everything a kit needs but its places: makeKit returns {...h.look(palette), bg}
function look(palette) {
  const P = { ink: INK, paper: PAPER, ...opt(palette) }, font = (size, weight = 800) => `${weight} ${size}px "Nunito", sans-serif`;
  const own = v => (v == null || v === '' ? null : P[v] || (/^(#|rgb|hsl)/i.test(String(v)) ? v : null)), shade = (o, d) => own(o.colour) || own(o.color) || d; // #176: both spellings, a palette name or a colour
  const panel = (c, x, y, w, hh, o) => { c.save(); c.globalAlpha *= clamp(num(opt(o).alpha, 1)); const p = box(x, y, w, hh, 26); c.fillStyle = shade(opt(o), P.paper); c.fill(p); c.lineWidth = 5; c.strokeStyle = P.ink; c.stroke(p); c.restore(); };
  const title = (c, text, x, y, o) => { o = opt(o); const k = num(o.k, 9); if (k < 0) return; c.save(); c.globalAlpha *= clamp(k / 0.2); c.font = font(num(o.size, 64), 900); c.textAlign = o.align || 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 12; c.strokeStyle = P.paper; c.strokeText(text, x, y); c.fillStyle = shade(o, P.ink); c.fillText(text, x, y); c.restore(); };
  return { palette: P, font, panel, title, post: () => {} };
}

// ---- drawing that shows nothing: the canvas skips a call with NaN in it, and a fill() of a path that was thrown away, without a word. While
// a kit, an asset or a shot is checked, each such call is noted once with the line it is on. A fill() or stroke() of a path that never had a
// shape is no mistake (no seat is filled yet, a line is at its start): it is noted only when beginPath() dropped a shape nothing had used. DOTS: small discs on the frame with no outline ("confetti")
let WATCH = null, HELPING = 0, PATHS = new WeakMap(); const pathOf = c => { let q = PATHS.get(c); if (!q) PATHS.set(c, q = { n: 0, shape: false, used: false, lost: false }); return q; }, DOTS = { n: 0, small: false, full: false }, bad = v => v === undefined || typeof v === 'function' || (typeof v === 'number' && !Number.isFinite(v));
const show = v => (typeof v === 'number' ? String(Math.round(v * 10) / 10) : typeof v === 'function' ? 'a function' : v === undefined ? 'undefined' : typeof v === 'string' ? `'${v}'` : '[...]');
const note = msg => { const e = new Error(msg), at = (String(e.stack).match(/<anonymous>:\d+:\d+/g) || [''])[0]; if (!WATCH.has(at + msg.slice(0, 14))) WATCH.set(at + msg.slice(0, 14), { m: msg, e }); };
const WRAP = { beginPath: 0, moveTo: 1, lineTo: 1, arc: 1, arcTo: 1, ellipse: 1, rect: 1, roundRect: 1, quadraticCurveTo: 1, bezierCurveTo: 1, fillRect: 2, fill: 3, stroke: 3, clip: 4, isPointInPath: 4, isPointInStroke: 4 };
// how many values a call cannot do without: arc's and ellipse's last one and roundRect's radius may be left out
const MUST = { arc: 5, ellipse: 7, roundRect: 4 }, badAt = (k, a) => a.some((v, i) => bad(v) && (i < (MUST[k] ?? 9) || (k === 'roundRect' && v !== undefined)));
function watchCanvas() {
  // the stage already replaced some methods of its own canvas (roundRect, fillRect), so those are wrapped there too
  for (const C of [CanvasRenderingContext2D.prototype, OffscreenCanvasRenderingContext2D.prototype, CTX0]) for (const [k, kind] of Object.entries(WRAP)) {
    if (!Object.hasOwn(C, k)) continue; const f0 = C[k]; C[k] = function (...a) {
      if (WATCH) {
        const q = pathOf(this);
        if (kind === 0) { q.lost = !q.used && (q.shape || q.lost); q.n = 0; q.shape = q.used = false; DOTS.small = DOTS.full = false; }
        else if (kind < 3) {
          if (badAt(k, a)) note(`ctx.${k}(${a.map(show).join(', ')}): a value is not a number, so the canvas draws nothing here (h.rng(seed) gives a function: const r = h.rng(5); then r() is a number)`);
          else if (kind === 1) { q.n++; if (k !== 'moveTo') q.shape = true; DOTS.small = !HELPING && this === CTX0 && q.n === 1 && k === 'arc' && a[2] * Math.abs(this.getTransform().a) < 17; }
        } else if (!(a[0] instanceof Path2D)) {
          const none = !q.shape && q.lost; q.used = true; if (kind === 4) return f0.apply(this, a);
          if (none) note(`ctx.${k}() has no shape to draw, so nothing shows here: ctx.beginPath() came again after the shape was made (h.rr and h.poly begin their own path). Make the shape, then fill() and stroke() it with no beginPath() in between`); else if (DOTS.small && k === 'fill') { DOTS.n++; DOTS.full = true; DOTS.small = false; } else if (DOTS.full) { DOTS.n--; DOTS.full = false; } // an outlined one is a thing, not a dot
        }
      }
      return f0.apply(this, a);
    };
  }
}
// run f with the watch on: {errors: one line each, with at(e) adding the place in the code, dots: how many small loose discs it drew}
window.inkWatch = (f, at = () => '') => { if (!WATCHING) { f(); return { errors: [], dots: 0 }; } const had = WATCH; WATCH = new Map(); PATHS = new WeakMap(); DOTS.n = 0; DOTS.small = DOTS.full = false; try { f(); return { errors: [...WATCH.values()].slice(0, 5).map(q => q.m + at(q.e)), dots: DOTS.n }; } finally { WATCH = had; } };

const isCtx = v => v instanceof CanvasRenderingContext2D || v instanceof OffscreenCanvasRenderingContext2D;
const NEEDS = { ball: 3, slab: 4, bit: 2, gear: 3, person: 3, cells: 1, crowd: 2, channel: 2, fibres: 2, rooms: 2, tiles: 2, inset: 3, rr: 4 }; // how many numbers come first
// a ctx given first (h.rr(ctx, x, ...), seen in run 20261213-183155) is dropped: the helpers know which canvas they draw on
const wrap2 = (k, f) => (...a) => { if (isCtx(a[0])) a = a.slice(1); if (WATCH && Array.from({ length: NEEDS[k] || 0 }, (_, i) => a[i]).some(v => !Number.isFinite(v))) note(`h.${k}(${a.map(show).join(', ')}): its first ${NEEDS[k]} value${NEEDS[k] > 1 ? 's are numbers' : ' is a number'}, so it draws nothing here`); HELPING++; try { return f(...a); } finally { HELPING--; } };
// the draws-nothing watch, for every template: it needs none of the ink helpers below
let WATCHING = false;
window.useWatch = () => { if (WATCHING) return; WATCHING = true; watchCanvas(); };
window.useInk = () => {
  if (window.INK_ON) return; window.INK_ON = true; window.useWatch();
  for (const [k, f] of Object.entries({ body, ball, slab, bit, gear, person, cells, crowd, channel, fibres, rooms, tiles, pipe, outdoors, indoors, machine, arrow, inset, rr: HK.rr, poly: HK.poly })) HK[k] = wrap2(k, f);
  HK.bow = bow; HK.look = look;
};
})();
