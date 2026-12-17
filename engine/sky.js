// cutroom-v2 #201: the story of the colour of our own sky, told in full-screen scenes drawn by the engine. Runs 20261216-111150 and 20261216-191701 (8 cuts, none
// approved) put a small picture of the sky on top of a sky; the owner could not tell what was what. Here the whole frame is the one sky, each thing has its
// name, and a colour means the same in every scene (blue light is blue). engine/sky.mjs picks the scene of each shot from its lines.
// A classic script after ready.js (it uses ctx, mix, rgba, clamp, easeInOut, W, H, HK, IN_SCENE); at load it only defines things.
'use strict';
(() => {
const INK = '#1d1a4a', PAPER = '#fffaf0', LINE = 7, T2 = Math.PI * 2;
const RED = '#f0372f', ORANGE = '#ff8c1f', YELLOW = '#ffd52e', GREEN = '#3cc65a', BLUE = '#2468ff', WHITE = '#fff6cf';
const path = d => new Path2D(d), circle = (x, y, r) => { const p = new Path2D(); p.arc(x, y, r, 0, T2); return p; };
// k: how far something that starts at `at` has come, 0 to 1
const since = (lt, at, s = 0.7) => easeInOut(clamp((lt - at) / s));
function shape(p, fill, w = LINE) { ctx.lineJoin = ctx.lineCap = 'round'; ctx.fillStyle = fill; ctx.fill(p); if (w) { ctx.lineWidth = w; ctx.strokeStyle = INK; ctx.stroke(p); } }
const inside = (p, f) => { ctx.save(); ctx.clip(p); f(); ctx.restore(); };
const down = (y1, colours) => { const g = ctx.createLinearGradient(0, 0, 0, y1); colours.forEach((c, i) => g.addColorStop(i / (colours.length - 1), c)); return g; };
const fillAll = c => { ctx.fillStyle = c; ctx.fillRect(0, 0, W, H); };

// ---------- the parts ----------
const DAY = ['#1f74e8', '#3b8df0', '#57a5f7', '#bfe3ff'], DUSK = ['#3b3f94', '#b4508c', '#f2603f', '#ffb347'];
const sky = dusk => fillAll(down(1400, DAY.map((c, i) => mix(c, DUSK[i], dusk))));
function sun(x, y, r, dusk = 0, t = 0) {
  const glow = mix('#ffec96', '#ffb45a', dusk), R = r * (2.6 + 0.12 * Math.sin(t * 1.3)), g = ctx.createRadialGradient(x, y, r * 0.8, x, y, R); g.addColorStop(0, rgba(glow, 0.85)); g.addColorStop(1, rgba(glow, 0)); ctx.fillStyle = g; ctx.fill(circle(x, y, R));
  shape(circle(x, y, r), mix('#ffd93b', '#ff6a3a', dusk)); inside(circle(x, y, r - 3), () => { ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fill(circle(x - r * 0.3, y - r * 0.3, r * 0.62)); });
}
const CLOUD = path('M-120 40 C-165 40 -165 -22 -112 -22 C-108 -78 -38 -92 -14 -52 C18 -92 92 -70 88 -18 C142 -24 146 40 100 40 Z'), BELLY = path('M-170 14 C-90 34 60 34 170 8 L170 60 L-170 60 Z');
function cloud(x, y, s, dusk, t) {
  ctx.save(); ctx.translate(x + 16 * (t - 4), y); ctx.scale(s, s); ctx.fillStyle = mix('#ffffff', '#f7a08a', dusk); ctx.fill(CLOUD);
  inside(CLOUD, () => { ctx.fillStyle = mix('#dbe9fb', '#d9698a', dusk); ctx.fill(BELLY); }); ctx.lineJoin = 'round'; ctx.lineWidth = LINE / s; ctx.strokeStyle = INK; ctx.stroke(CLOUD); ctx.restore();
}
// thin cloud far up
function far(t, dusk, y0 = 0) {
  ctx.save(); ctx.lineCap = 'round'; ctx.strokeStyle = rgba(mix('#ffffff', '#ffc9a0', dusk), 0.7);
  for (let i = 0; i < 9; i++) { const y = y0 + 90 + i * 118, x = ((i * 433 + t * (12 + 3 * (i % 3))) % 1500) - 260, w = 150 + 60 * (i % 3); ctx.lineWidth = 13; ctx.beginPath(); ctx.moveTo(x, y); ctx.bezierCurveTo(x + w * 0.4, y - 16, x + w * 0.6, y + 14, x + w, y); ctx.moveTo(x + 40, y + 27); ctx.lineTo(x + w * 0.7, y + 25); ctx.stroke(); }
  ctx.restore();
}
// a few birds, where no Sun passes
function birds(t) {
  ctx.save(); ctx.lineCap = 'round'; ctx.strokeStyle = INK; ctx.lineWidth = 6;
  for (let i = 0; i < 3; i++) { const x = 90 + i * 74 + 16 * t, y = 620 + 34 * (i % 2) + 8 * Math.sin(t + i), f = 12 + 9 * Math.sin(t * 7 + i * 2); ctx.beginPath(); ctx.moveTo(x - 24, y - f); ctx.quadraticCurveTo(x - 10, y - f, x, y); ctx.quadraticCurveTo(x + 10, y - f, x + 24, y - f); ctx.stroke(); }
  ctx.restore();
}
const HILLS = [path('M-20 1400 C200 1290 420 1330 620 1380 C800 1420 960 1370 1100 1310 L1100 1940 L-20 1940 Z'), path('M-20 1560 C240 1440 560 1440 1100 1600 L1100 1940 L-20 1940 Z'), path('M-20 1780 C300 1700 700 1720 1100 1800 L1100 1940 L-20 1940 Z')];
const GRASS = [['#8ed081', '#8d6a78'], ['#5cb865', '#5d5a6f'], ['#3f9d55', '#3f4a5c']], NEAR_GRASS = [GRASS[0], ['#3d9450', '#454360'], ['#297243', '#2a3148']];
let NEAR = false; // the same hills from lower down: dark, tall grass in front, so two outdoor scenes in a row do not share their foreground
// the hills, with grass that bends in the wind
function ground(dusk, t) {
  const G = NEAR ? NEAR_GRASS : GRASS, tall = NEAR ? 1.3 : 1; HILLS.forEach((p, i) => shape(p, mix(G[i][0], G[i][1], dusk)));
  // row by row, bigger towards the viewer; some carry a flower
  for (const [y0, n, k0] of [[1620, 15, 0.8], [1700, 13, 1], [1800, 12, 1.15], [1885, 11, 1.3]].slice(0, NEAR ? 3 : 4)) for (let i = 0; i < n; i++) {
    const x = (i + 0.5 + 0.3 * Math.sin(i * 5 + y0)) * W / n, y = y0 + 20 * Math.sin(i * 3.1 + y0), b = 14 * Math.sin(t * 1.9 + i * 0.8 + y0), k = k0 * tall; ctx.strokeStyle = rgba(INK, 0.55); ctx.lineWidth = 6; ctx.beginPath();
    for (const q of [-15, 0, 15]) { ctx.moveTo(x + q * 0.5 * k, y); ctx.quadraticCurveTo(x + q * k, y - 26 * k, x + (q * 1.5 + b) * k, y - 48 * k); } ctx.stroke();
    if ((i + n) % 3 === 0) { const f = circle(x + b * k, y - 52 * k, 11 * k); shape(f, mix(i % 2 ? '#ffffff' : '#ffd52e', '#e08a9a', dusk), 4); }
  }
}
const CROWN = path('M0 -260 C60 -262 88 -214 72 -178 C104 -140 70 -84 0 -86 C-70 -84 -104 -140 -72 -178 C-88 -214 -60 -262 0 -260 Z');
function tree(x, y, s, dusk, t) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s); shape(path('M-13 0 L-9 -90 L9 -90 L13 0 Z'), mix('#9a6238', '#4c3a4a', dusk), LINE / s); ctx.rotate(0.012 * Math.sin(t * 1.1)); shape(CROWN, mix('#43a35b', '#3d5560', dusk), LINE / s);
  inside(CROWN, () => { ctx.fillStyle = 'rgba(255,255,255,0.2)'; ctx.fill(circle(-26, -206, 48)); }); ctx.restore();
}
// a person from the side who looks up at the sky; (x, y) the feet, f: 1 looks right, -1 left. The eye is at eyeOf
const eyeOf = (x, y, s, f) => [x + f * 34 * s, y - 250 * s];
function person(x, y, s, f, dusk = 0) {
  const l = LINE / s, skin = mix('#f2b48c', '#d98a68', dusk), top = mix('#e8453c', '#b8322f', dusk), legs = mix('#34418f', '#2a2f5e', dusk);
  ctx.save(); ctx.translate(x, y); ctx.scale(s * f, s);
  shape(path('M-26 -96 L-30 -8 L-4 -8 L2 -78 L10 -8 L36 -8 L28 -96 Z'), legs, l); shape(path('M-34 -10 L-2 -10 L-2 2 L-34 2 Z'), INK, l); shape(path('M8 -10 L46 -10 C48 -4 46 2 42 2 L8 2 Z'), INK, l);
  shape(path('M-34 -92 C-44 -150 -36 -196 -4 -200 C30 -200 40 -160 34 -92 Z'), top, l);
  ctx.save(); ctx.translate(4, -236); ctx.rotate(-0.42);
  shape(path('M-12 22 L-10 48 L14 48 L14 22 Z'), skin, l);
  shape(path('M38 -6 C40 22 18 38 -4 36 C-30 34 -42 14 -40 -8 C-38 -32 -18 -42 2 -42 C24 -42 36 -28 38 -14 L48 -2 C48 2 44 4 38 4 Z'), skin, l);
  shape(path('M34 -24 C20 -22 2 -22 -4 -8 C-6 4 -14 6 -14 18 C-18 32 -32 30 -40 12 C-52 -26 -30 -56 4 -54 C26 -52 38 -38 34 -24 Z'), mix('#4a2c20', '#2c2036', dusk), l);
  ctx.fillStyle = INK; ctx.fill(circle(22, -6, 4.6)); ctx.lineWidth = 4.5; ctx.strokeStyle = INK; ctx.stroke(path('M20 18 C24 22 30 20 33 15')); ctx.restore();
  shape(path('M-18 -180 C-34 -158 -34 -120 -22 -100 L-4 -104 C-12 -124 -8 -150 2 -168 Z'), mix(top, '#000000', 0.14), l); shape(circle(-13, -96, 10), skin, l); ctx.restore();
}
// a wave of light running from a to b; red waves are long, blue ones short. k: how much of the way it has come; head: its arrow head
function wave(a, b, c, t, { w = 20, up = 14, len = 80, head = 36, line = 6, k = 1 } = {}) {
  if (k <= 0.02) return; const full = Math.hypot(b[0] - a[0], b[1] - a[1]), L = full * k, hd = Math.min(head, L * 0.6), E = head ? L - hd * 1.1 : L, n = Math.max(4, Math.round(E / 5)), p = new Path2D();
  for (let i = 0; i <= n; i++) { const u = E * i / n, y = up * Math.sin(u / len * T2 - t * 2.6) * Math.max(0, Math.min(1, u / 16, (E - u) / 40)); i ? p.lineTo(u, y) : p.moveTo(u, y); }
  const h = new Path2D(); if (head) { h.moveTo(L, 0); h.lineTo(L - hd * 1.35, -hd * 0.82); h.lineTo(L - hd * 1.35, hd * 0.82); h.closePath(); }
  ctx.save(); ctx.translate(...a); ctx.rotate(Math.atan2(b[1] - a[1], b[0] - a[0])); ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = INK; ctx.lineWidth = w + line * 2; ctx.stroke(p); if (head) { ctx.lineWidth = line * 2 + 4; ctx.stroke(h); }
  ctx.strokeStyle = c; ctx.lineWidth = w; ctx.stroke(p); if (head) { ctx.fillStyle = c; ctx.fill(h); ctx.lineWidth = 4; ctx.stroke(h); } ctx.restore();
}
// one bit of air: two joined balls
function air(x, y, r, turn, t = 0) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(turn + 0.1 * Math.sin(t * 1.2 + x));
  for (const k of [-1, 1]) { const p = circle(k * r * 0.68, 0, r); ctx.fillStyle = '#f4f7ff'; ctx.fill(p); inside(p, () => { ctx.fillStyle = '#c5d3f2'; ctx.fill(circle(k * r * 0.68 + r * 0.1, r * 0.95, r * 0.95)); }); ctx.lineWidth = LINE; ctx.strokeStyle = INK; ctx.stroke(p); ctx.fillStyle = '#ffffff'; ctx.fill(circle(k * r * 0.68 - r * 0.35, -r * 0.38, r * 0.16)); }
  ctx.restore();
}
// the name of a thing on a pill; to: the point on the thing its line ends at
function name(x, y, text, k, { bg = PAPER, fg = INK, size = 50, to } = {}) {
  if (!(k > 0)) return; ctx.save(); ctx.globalAlpha = k; ctx.font = `900 ${size}px Nunito`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; const w = ctx.measureText(text).width + size * 1.1, hh = size * 1.65;
  if (to) { ctx.strokeStyle = INK; ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(...to); ctx.stroke(); ctx.fillStyle = INK; ctx.fill(circle(...to, 11)); }
  const p = new Path2D(); p.roundRect(x - w / 2, y - hh / 2, w, hh, hh * 0.32); shape(p, bg); ctx.fillStyle = fg; ctx.fillText(text, x, y + size * 0.05); ctx.restore();
}
const onBlue = { bg: BLUE, fg: '#ffffff' }, onRed = { bg: RED, fg: '#ffffff' }, onOrange = { bg: ORANGE };
const toward = (p, a, r) => [p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r];

// ---------- the scenes: at: when each of its changes begins, in seconds of the shot (engine/sky.mjs says which words) ----------
const SCENES = {
  // the person under the sky; turn: the seconds at which day turns to sunset (null: it stays as it is), dusk: it is sunset from the start (and day after the turn)
  look(t, { turn = null, dusk = false }) {
    const n = turn == null ? 0 : since(t, turn, 1.6), d = dusk ? 1 - n : n; sky(d); far(t, d); sun(lerp(820, 665, d), lerp(360, 1255, d), lerp(110, 125, d), d, t); birds(t); cloud(250, 420, 1.25, d, t); cloud(720, 720, 0.95, d, t); cloud(170, 860, 0.7, d, t); ground(d, t); tree(905, 1440, 1.35, d, t); person(400, 1440, 1.75, 1, d);
  },
  // the two skies side by side
  both(t) {
    const half = (x, d) => { ctx.save(); ctx.beginPath(); ctx.rect(x, 0, W / 2, H); ctx.clip(); ctx.translate(x, 0); sky(d); far(t, d); sun(400, lerp(420, 1270, d), 92, d, t); cloud(170, 640, 0.8, d, t); cloud(400, 880, 0.62, d, t); ground(d, t); person(190, 1440, 1.6, 1, d); ctx.restore(); };
    half(0, 0); half(W / 2, 1); ctx.strokeStyle = INK; ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.stroke();
    name(270, 240, 'DAY', since(t, 0.2, 0.3), { size: 54 }); name(810, 240, 'SUNSET', since(t, 0.2, 0.3), { size: 54 });
  },
  // sunlight opens into its colours
  colours(t, { at }) {
    fillAll(down(1400, ['#9cc8f5', '#cfe4fa', '#f0f8ff'])); far(t, 0); const A = 1.12, S = [230, 330], c = Math.cos(A), s = Math.sin(A), P = (u, v) => [S[0] + c * u - s * v, S[1] + s * u + c * v], k = since(t, at[0], 1.1);
    [[BLUE, 62], [GREEN, 84], [YELLOW, 104], [ORANGE, 126], [RED, 150]].forEach(([col, len], i) => { const from = P(420, (2 - i) * 22); wave(from, toward(from, A - (i - 2) * 0.17, 510), col, t, { w: 22, up: 15, len, head: 38, k }); });
    const beam = new Path2D(), g = ctx.createLinearGradient(...S, ...P(450, 0)); beam.moveTo(...P(0, -48)); beam.lineTo(...P(450, -62)); beam.quadraticCurveTo(...P(480, 0), ...P(450, 62)); beam.lineTo(...P(0, 48)); beam.closePath(); g.addColorStop(0, '#ffe98a'); g.addColorStop(0.6, '#fffbe6'); g.addColorStop(1, '#ffffff'); shape(beam, g);
    sun(...S, 140, 0, t); name(720, 470, 'SUNLIGHT', since(t, 0.2, 0.3), { size: 52, to: P(330, -20) }); name(850, 1180, 'ITS COLOURS', since(t, at[0] + 0.6, 0.3)); ground(0, t);
  },
  // close to the air: sunlight meets one bit of it and goes on in all directions
  bounce(t, { at }) {
    fillAll(down(1920, ['#cfe4fb', '#eaf4fe', '#d3e6fa'])); specks(t); const M = [570, 890], k = since(t, at[0], 0.9);
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8; if (i !== 3 && i !== 4) wave(toward(M, a, 150), toward(M, a, 440), WHITE, t, { w: 26, up: 17, len: 110, head: 46, k }); }
    wave([-40, 890], [430, 890], WHITE, t, { w: 34, up: 24, len: 150, head: 0 }); air(...M, 112, 0.35, t);
    name(215, 730, 'SUNLIGHT', since(t, 0.2, 0.3), { to: [215, 870] }); name(570, 390, 'AIR', since(t, 0.5, 0.3), { to: [545, 810] });
  },
  // red goes past the air, blue is thrown about: at: [red, blue]
  compare(t, { at }) {
    fillAll('#e9f3fd'); ctx.fillStyle = '#d3e6fa'; ctx.fillRect(0, 860, W, H - 860); ctx.strokeStyle = INK; ctx.lineWidth = LINE; ctx.beginPath(); ctx.moveTo(0, 860); ctx.lineTo(W, 860); ctx.stroke(); specks(t);
    const r = since(t, at[0], 0.9), b = since(t, at[1], 0.8), M = [580, 1170]; air(540, 510, 92, 0.35, t); wave([-40, 510], [1030, 510], RED, t, { w: 30, up: 30, len: 260, head: 56, k: Math.max(0.3, r) });
    for (const a of [-2.35, -1.57, -0.8, 0, 0.8, 1.57, 2.35]) { const e = Math.abs(Math.sin(a)) > 0.9 ? 225 : 310; wave([M[0] + Math.cos(a) * 115, M[1] + Math.sin(a) * 105], [M[0] + Math.cos(a) * 375, M[1] + Math.sin(a) * e], BLUE, t, { w: 22, up: 15, len: 62, head: 40, k: b }); }
    wave([-40, 1170], [450, 1170], BLUE, t, { w: 30, up: 26, len: 100, head: 0 }); air(...M, 86, 0.35, t);
    name(230, 720, 'AIR', since(t, 0.2, 0.3), { to: [455, 540] }); name(540, 280, 'RED GOES STRAIGHT ON', since(t, at[0] + 0.2, 0.3), { ...onRed, size: 56 }); name(540, 860, 'BLUE BOUNCES EVERYWHERE', since(t, at[1] + 0.2, 0.3), { ...onBlue, size: 56 });
  },
  // light reaches the eyes from all over the sky: blue, or light of no said colour
  around(t, { at, blue = true }) {
    sky(0); far(t, 0); sun(880, 270, 105, 0, t); ground(0, t); tree(950, 1440, 1.1, 0, t); const eye = [eyeOf(310, 1440, 1.6, 1)[0] + 20, 1030], B = [[250, 480, 0.5], [620, 600, -0.4], [880, 860, 0.3]], c = blue ? BLUE : WHITE;
    B.forEach(([x, y, r], i) => { const a = Math.atan2(eye[1] - y, eye[0] - x), d = Math.hypot(eye[0] - x, eye[1] - y), k = since(t, at[0] + i * 0.25, 0.9);
      for (const q of [1.75, -1.75, 2.75, -2.75]) wave(toward([x, y], a + q, 78), toward([x, y], a + q, 172), blue ? '#8cc2ff' : WHITE, t, { w: 13, up: 8, len: 42, head: 26, line: 5, k: Math.max(0.35, k) });
      wave(toward([x, y], a, 84), toward([x, y], a, d - 70), c, t, { w: 26, up: 16, len: blue ? 70 : 110, head: 46, k }); air(x, y, 56, r, t); });
    person(310, 1440, 1.6, 1); name(480, 330, 'AIR', since(t, 0.2, 0.3), { to: [290, 470] }); name(690, 1130, blue ? 'BLUE LIGHT' : 'SUNLIGHT', since(t, at[0] + 0.6, 0.3), blue ? onBlue : {});
  },
  // the Earth from the side: a short way through the air at noon, a long one at sunset
  way(t, { at }) {
    fillAll('#17184a'); for (let i = 0; i < 60; i++) { ctx.fillStyle = `rgba(255,255,255,${0.5 + 0.3 * Math.sin(t * 1.7 + i)})`; ctx.fill(circle((i * 397) % 1080, (i * 211) % 1300, 2 + (i % 3))); }
    const cx = 800, R = 760, T = 270, ty = 1180, cy = ty + R, hy = ty - 118, ex = cx - Math.sqrt((R + T) ** 2 - (cy - hy) ** 2), top = ty - T, g = ctx.createRadialGradient(cx, cy, R, cx, cy, R + T), k = since(t, at[0], 1.4);
    g.addColorStop(0, '#b9e0ff'); g.addColorStop(1, '#5a9ff2'); shape(circle(cx, cy, R + T), g); shape(circle(cx, cy, R), '#5cb865'); shape(circle(cx, cy, R - 150), '#3f9d55');
    ctx.save(); ctx.setLineDash([4, 26]); ctx.lineDashOffset = -t * 40; ctx.lineCap = 'round'; ctx.lineWidth = 12; ctx.strokeStyle = '#fff2b8'; ctx.beginPath(); ctx.moveTo(cx, 400); ctx.lineTo(cx, top - 16); ctx.moveTo(205, hy); ctx.lineTo(ex - 12, hy); ctx.stroke(); ctx.restore();
    wave([cx, top + 4], [cx, ty - 168], YELLOW, t, { w: 34, up: 0, head: 44 }); wave([ex, hy], [cx - 52, hy], ORANGE, t, { w: 34, up: 0, head: 50, k: Math.max(0.12, k) });
    sun(cx, 290, 100, 0, t); sun(95, hy, 100, 0.7, t); person(cx, ty + 6, 0.58, -1);
    name(555, 290, 'NOON', since(t, 0.2, 0.3), { size: 54 }); name(580, 935, 'SHORT WAY', since(t, 0.5, 0.3), { bg: YELLOW }); name(170, hy - 190, 'SUNSET', since(t, at[0], 0.3), { size: 54 }); name(390, 1290, 'LONG WAY THROUGH AIR', since(t, at[0] + 0.6, 0.3), { ...onOrange, to: [470, hy + 22] });
  },
  // the low Sun: on the long way blue is thrown aside, red and orange reach the person
  away(t, { at }) {
    const d = 0.8, k = since(t, at[0], 0.9), y = 1120, B = [[335, 0.3], [630, -0.35]]; sky(d); far(t, d, -260); cloud(760, 380, 1.25, d, t); cloud(240, 560, 0.9, d, t); sun(60, y, 150, 1, t); ground(d, t);
    wave([235, y - 26], [790, y - 26], ORANGE, t, { w: 24, up: 11, len: 140, head: 40 }); wave([235, y + 34], [790, y + 34], RED, t, { w: 24, up: 11, len: 165, head: 40 });
    for (const [x] of B) for (const a of [-2.15, -1.57, -0.99]) wave(toward([x, y], a, 66), toward([x, y], a, 205), BLUE, t, { w: 18, up: 11, len: 52, head: 34, k }); for (const [x, r] of B) air(x, y + 4, 52, r, t);
    person(900, 1440, 1.6, -1, d); name(480, 810, 'BLUE BOUNCES AWAY', since(t, at[0] + 0.2, 0.3), onBlue); name(450, 1290, 'RED REACHES YOU', since(t, at[0] + 0.9, 0.3), onRed);
  },
  // close to the person: the blue is gone, only red and orange arrive, and the sky turns red
  red(t, { at }) {
    const d = 0.6 + 0.4 * since(t, at[0], 1.4), k = Math.max(0.3, since(t, at[0], 0.9)); sky(d); far(t, d, -420); cloud(330, 330, 1.5, d, t); cloud(860, 560, 1.1, d, t); sun(90, 930, 235, 1, t);
    wave([345, 905], [655, 905], ORANGE, t, { w: 34, up: 15, len: 150, head: 54, k }); wave([345, 1000], [655, 1000], RED, t, { w: 34, up: 15, len: 180, head: 54, k });
    person(850, 1755, 3.2, -1, d); ground(d, t); name(370, 1260, 'RED REACHES YOU', since(t, at[0] + 0.2, 0.3), { ...onRed, size: 54 });
  },
};
// far bits of air, faint, round the big one
const specks = t => { ctx.save(); ctx.globalAlpha = 0.35; for (const [x, y, r] of [[90, 130, 0.4], [330, 90, 1.1], [960, 150, 1.2], [760, 80, 0.2], [80, 1390, 0.9], [1000, 1400, 0.3], [110, 1650, 0.7], [330, 1780, 1.3], [540, 1660, 0.2], [730, 1820, 2.1], [930, 1690, -0.4], [120, 1860, 0.1], [560, 1880, 1.7], [1000, 1880, 0.8]]) air(x + 34 * Math.sin(t * 0.7 + y), y + 24 * Math.cos(t * 0.8 + x), 34, r + 0.3 * t); ctx.restore(); };

window.SKY_SCENES = Object.keys(SCENES);
HK.sky = (id, lt, o = {}) => {
  if (!SCENES[id]) throw new Error(`no sky scene "${id}"; there are ${window.SKY_SCENES.join(', ')}`);
  ctx.save(); IN_SCENE = true; NEAR = !!o.near; try { SCENES[id](lt, { at: [0.3], ...o }); } finally { IN_SCENE = NEAR = false; ctx.restore(); }
};
})();
