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

// ---------- matching a name: in code, never by asking the model ----------
// An asset id or a background name is split into words. A few filler words may stand around the name ("the", "human", "molecule"); anything
// else means it is another thing ("heart_shaped_box", "lung_cancer_chart", "muscle_car"). In doubt: no match, and the model draws as before.
const words = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
const FILLER = new Set(['the', 'a', 'an', 'my', 'your', 'human', 'single', 'one', 'whole', 'main', 'hero']);
const PLACE_FILLER = new Set([...FILLER, 'inside', 'in', 'interior', 'of', 'view', 'place', 'scene', 'background', 'bg', 'cutaway', 'wall', 'walls']);
const said = (w, names, filler) => { const rest = w.filter(x => !filler.has(x)).join(' '); return names.some(n => n === rest); };
// What a thing cannot show: if the plan's own id, description, params or states name one of these, the model draws it as before.
// A word ending in * is a stem (squeez* hits squeezes and squeezing); a longer entry is a phrase; any other word must match whole.
const cannotShow = (a, list) => {
  const text = ' ' + words(JSON.stringify({ id: a.id, description: a.description, params: a.params, states: a.states })).join(' ') + ' ';
  return (list || []).find(e => text.includes(' ' + e.replace(/\*$/, '') + (e.endsWith('*') ? '' : ' '))) || null;
};

const THINGS = {}, PLACES = {};
const thing = (id, o) => (THINGS[id] = { id, ...o });
const place = (id, o) => (PLACES[id] = { id, ...o });

// ---------- drawing helpers ----------
let LW = 7;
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
const ball = (x, y, r, fill, o = {}) => { solid(oval(x, y, r), fill, o.w ?? LW); shine(x - r * 0.34, y - r * 0.42, r * 0.26, r * 0.15, -0.6, 0.8); };
const oxygen = (x, y, s = 1, a = 0) => { ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s); const c = C('follow', '#ffc61a'); ball(25, 0, 34, c); ball(-25, 0, 34, c); ctx.restore(); };
const co2 = (x, y, s = 1, a = 0) => { ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s); const c = C('other', '#158a78'); ball(-42, 0, 25, c); ball(42, 0, 25, c); ball(0, 0, 32, mix(c, ink(), 0.3)); ctx.restore(); };
const clip2 = (path, f) => { ctx.save(); ctx.clip(path); f(); ctx.restore(); };
const withLine = p => { LW = p && p.line != null ? fit(p.line, 7, 0, 30) : 7; };
// idle motion comes from the clock (p.t); the stage holds it at 0 (window.READY_HOLD) while the still-picture check draws
const motion = p => (window.READY_HOLD ? 0 : num(p && p.t, 0));

// ---------- haemoglobin: four lobes, each with a bite cut out of its outer edge where oxygen sits ----------
// seats 0 to 4 (a fraction: the next oxygen is on its way in); loose 0 tight and compact, 1 loose and open (the shape after the first oxygen)
thing('haemoglobin', {
  cannot: ['carbon monoxide'], names: ['haemoglobin', 'hemoglobin', 'hb', 'haemoglobin molecule', 'hemoglobin molecule'], filler: ['molecule', 'protein'], w: 720, h: 700, animated: true,
  description: 'Haemoglobin, drawn by the engine: four blue lobes in two colours, each with a round bite cut out of its outer edge (a seat) where one oxygen pair sits. Params: seats, loose. h.asset returns seat1, seat2, seat3, seat4 as [x, y] (the seats fill in that order: top right, bottom left, top left, bottom right), where an oxygen arrives.',
  params: [
    { name: 'seats', type: 'number', description: 'how many of its four seats hold oxygen, 0 to 4 (2.5: the third is on its way in)' },
    { name: 'loose', type: 'number', description: 'how loose its shape is, 0 tight and compact (hard to fill), 1 loose and open (easy to fill); left out: 1 once any seat is filled, else 0. It says nothing of how hard it holds oxygen: only the shape' },
  ],
  states: [{ seats: 0, loose: 0 }, { seats: 2, loose: 1 }, { seats: 4, loose: 1 }],
  draw(p) {
    const seats = fit(p.seats, 0, 0, 4), g = fit(p.loose, seats > 0.5 ? 1 : 0, 0, 1), t = motion(p);
    const d = lerp(122, 150, g), R = lerp(160, 168, g), cup = lerp(52, 68, g), tilt = lerp(-0.13, 0.07, g), br = 1 + 0.01 * Math.sin(t * 2.2) * (0.5 + g);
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
    for (const q of lobes) { const f = clamp(seats - q.k); if (f > 0.5) oxygen(q.mx, q.my, 0.94 * lerp(0.7, 1, (f - 0.5) * 2), q.a + Math.PI / 2); }
    ctx.restore();
    return Object.fromEntries(lobes.map((q, i) => [`seat${i + 1}`, [q.mx * br, q.my * br]]));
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
  cannot: ['sickle*','squeez*','fold*','burst*'], names: ['red blood cell', 'red cell', 'erythrocyte', 'rbc', 'red blood corpuscle'], filler: [], w: 760, h: 560, animated: true,
  description: 'A red blood cell, drawn by the engine: a red disc with a dimple. Cut open, it shows its pale inside with three haemoglobin molecules in it. Params: cut, load.',
  params: [
    { name: 'cut', type: 'number', description: '0 closed, 1 cut open so its inside shows (0.5: half way)' },
    { name: 'load', type: 'number', description: 'how many oxygens each haemoglobin inside holds, 0 to 4 (shows only once it is cut open)' },
  ],
  states: [{ cut: 0, load: 0 }, { cut: 1, load: 0 }, { cut: 1, load: 4 }],
  draw(p) {
    const cut = fit(p.cut, 0, 0, 1), load = fit(p.load, 0, 0, 4), t = motion(p), red = C('blood', mix(C('strong', '#c8321f'), paper(), 0.42)), pale = mix(red, paper(), 0.7);
    const wob = a => 1 + 0.012 * Math.sin(a * 3 + t * 1.4) + 0.008 * Math.sin(a * 5 - t), ring = (rx, ry, cx = 0, cy = 0) => { const q = new Path2D(); for (let k = 0; k < 72; k++) { const a = k / 72 * T2, m = wob(a); q.lineTo(cx + Math.cos(a) * rx * m, cy + Math.sin(a) * ry * m); } q.closePath(); return q; };
    const body = ring(350, 235, 0, 0), e = easeInOut(cut);
    solid(body, red, LW + 2);
    clip2(body, () => { stroke(ring(350, 235, 0, 40), 24, mix(red, paper(), 0.35)); });
    const ix = lerp(190, 282, e), iy = lerp(104, 178, e), cy = lerp(34, 14, e), inner = ring(ix, iy, 0, cy);
    solid(inner, mix(mix(red, ink(), 0.07), pale, e), LW);
    clip2(inner, () => {
      // the far wall of the inside, a little darker along the top
      ctx.fillStyle = rgba(ink(), 0.08 * e); ctx.fillRect(-400, cy - iy - 4, 800, iy * 0.55);
      if (e > 0.02) { const s = e * (0.62 + 0.0), items = [[-160, cy - 30, 0.42, 0.3], [165, cy - 36, 0.42, 0.6], [0, cy + 50, 0.42, 0.9]]; for (const [x, y, k, ph] of items) { ctx.save(); ctx.translate(x, y + 5 * Math.sin(t * 1.3 + ph * 6)); ctx.scale(k * s, k * s); THINGS.haemoglobin.draw({ seats: load, loose: load > 0.5 ? 1 : 0, t: t + ph, line: LW ? LW * 1.4 : 0 }); ctx.restore(); } }
    });
    if (!LW) stroke(inner, 5, mix(red, ink(), 0.3));
    shine(-215, -150, 92, 26, -0.55, 0.5);
    return {};
  },
});

// ---------- lungs: a real pair with the windpipe and the branches inside, filling with breath ----------
thing('lungs', {
  cannot: ['one lung','diaphragm*'], names: ['lungs', 'lung', 'lung tissue', 'pair of lungs', 'both lungs', 'lungs tissue', 'human lungs'], filler: [], w: 820, h: 900, animated: true,
  description: 'A pair of lungs, drawn by the engine: the windpipe, two branches and the tree of airways inside two pink lobes. Param: breath.',
  params: [{ name: 'breath', type: 'number', description: 'how full of air the lungs are, 0 empty and small to 1 full and wide' }],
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
  names: ['muscle cell', 'muscle fibre', 'muscle fiber', 'muscle cells', 'myocyte'], filler: [], w: 900, h: 420, animated: true,
  description: 'A muscle cell, drawn by the engine: one long orange cell with dark cross stripes and purple nuclei along its edge. Param: contract.',
  params: [{ name: 'contract', type: 'number', description: 'how contracted it is, 0 relaxed and long to 1 contracted, shorter and fatter, its stripes closer' }], states: [{ contract: 0 }, { contract: 1 }],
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

// ---------- places: each fills the whole frame and moves by itself on lt ----------
const strip = (im, w, off, y) => { for (let x = -mod(off, w); x < W; x += w) ctx.drawImage(im, x, y); };
const key = (...a) => 'ready:' + a.join('|');
// round air sacs, breathing
place('lungs', {
  names: ['lungs', 'lung', 'lung tissue', 'air sacs', 'air sac', 'alveoli', 'lung interior'], filler: [],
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
  names: ['blood vessel', 'vessel', 'capillary', 'bloodstream', 'blood stream', 'artery', 'vein', 'blood'], filler: [],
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

// ---------- the library's own API for the engine and the stage ----------
const API = {
  THINGS, PLACES,
  // the thing or place an asset or background name belongs to, or null; a is {id, kind, description} (a place: {name})
  matchThing(a, why) {
    if (!a || a.kind === 'character' || a.kind === 'vehicle') return null;
    const w = words(a.id);
    for (const t of Object.values(THINGS)) if (said(w, t.names, new Set([...FILLER, ...t.filler]))) {
      const word = cannotShow(a, t.cannot); if (word) { if (why) why.blocked = { thing: t.id, word }; return null; }
      return t.id;
    }
    return null;
  },
  matchPlace(b) {
    if (!b || b.plain) return null;
    const w = words(b.name);
    for (const t of Object.values(PLACES)) if (said(w, t.names, PLACE_FILLER)) return t.id;
    return null;
  },
};
window.READY = API;

// the asset's own code: one call into the library
API.assetCode = id => `function drawAsset(ctx, p, h, kit) {\n  return h.ready(${JSON.stringify(id)}, p);\n}`;

const STAGE_PARAMS = ['t', 'dt', 'line', 'who', 'mouth', 'flip', 'front', 'pose'];
window.useReady = spec => {
  window.READY_SPEC = spec || window.READY_SPEC || {};
  HK.ready = (id, p) => {
    const t = THINGS[id]; if (!t) throw new Error(`no ready drawing "${id}"; the library has ${Object.keys(THINGS).join(', ')}`);
    p = p && typeof p === 'object' ? p : {};
    // while a shot is being checked, a param the drawing does not have is an error that names the real ones (it would silently draw the
    // default); in the final render it is ignored. t, dt, line, who, mouth, flip, front and pose belong to the stage, not to the drawing
    if (typeof STRICT !== 'undefined' && STRICT && typeof IN_SHOT !== 'undefined' && IN_SHOT) {
      const own = t.params.map(q => q.name), bad = Object.keys(p).filter(k => !own.includes(k) && !STAGE_PARAMS.includes(k));
      if (bad.length) throw new Error(`the ready drawing "${id}" has no param ${bad.map(k => `"${k}"`).join(', ')}; its params are: ${own.join(', ')}`);
    }
    withLine(p); ctx.save(); try { return t.draw(p) || {}; } finally { ctx.restore(); }
  };
  // a matched place replaces that place of the kit's background and nothing else the kit draws
  window.readyKit = kit => {
    const map = (window.READY_SPEC && window.READY_SPEC.places) || {};
    if (!kit || typeof kit.bg !== 'function' || !Object.keys(map).length) return kit;
    const bg0 = kit.bg; kit.bg = function (c, lt, name, ...r) { const id = map[name]; if (!id || !PLACES[id]) return bg0.call(this, c, lt, name, ...r); LW = 7; PLACES[id].draw(window.READY_HOLD ? 0 : num(lt, 0)); };
    return kit;
  };
};
})();
