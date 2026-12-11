function makeKit(h) {
  const P = {
    bg: "#17151E",
    ink: "#F3EFE8",
    accent: "#52D39B",
    accent2: "#72D7F2",
    mountain_light: "#C4C1CC",
    mountain_mid: "#888590",
    mountain_dark: "#55525E",
    model_light: "#D8D7DA",
    model_mid: "#A8A7AC",
    model_dark: "#77767D",
    panel: "#28252F"
  };

  const C = {
    skyTop: "#12111A",
    skyHorizon: "#383342",
    floorNear: "#121119",
    grid: "#777481",
    fog: h.mix(P.accent2, P.mountain_light, 0.70),
    panelEdge: h.rgba(P.ink, 0.20)
  };

  const palette = Object.assign({}, P, {
    skyTop: C.skyTop,
    skyHorizon: C.skyHorizon,
    floorNear: C.floorNear,
    grid: C.grid,
    fog: C.fog,
    panelEdge: C.panelEdge
  });

  const font = (size, weight = 700) =>
    `${weight} ${size}px Selawik, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;

  function poly(g, points, fill) {
    h.poly(points);
    g.fillStyle = fill;
    g.fill();
  }

  function makeWorld(kind) {
    const horizon = kind === "low" ? 930 : 780;
    const peakCount = kind === "low" ? 12 : 13;
    const minPeak = kind === "low" ? 95 : 70;
    const maxPeak = kind === "low" ? 180 : 140;

    return h.cache(`stellar-atlas-world-${kind}`, 1080, 1920, (g) => {
      const sky = g.createLinearGradient(0, 0, 0, horizon);
      sky.addColorStop(0, C.skyTop);
      sky.addColorStop(0.58, h.mix(C.skyTop, C.skyHorizon, 0.38));
      sky.addColorStop(0.86, h.mix(C.skyTop, C.skyHorizon, 0.76));
      sky.addColorStop(1, C.skyHorizon);
      g.fillStyle = sky;
      g.fillRect(0, 0, 1080, horizon + 2);

      const floor = g.createLinearGradient(0, horizon, 0, 1920);
      floor.addColorStop(0, h.mix(P.bg, P.mountain_dark, 0.26));
      floor.addColorStop(0.30, P.bg);
      floor.addColorStop(1, C.floorNear);
      g.fillStyle = floor;
      g.fillRect(0, horizon, 1080, 1920 - horizon);

      const r = h.rng(kind === "low" ? 173 : 91);
      const span = 1080 / peakCount;

      for (let row = 0; row < 2; row++) {
        const baseY = horizon - row * 16;
        const offset = row * 31;
        const count = peakCount - row;
        const step = 1080 / count;

        for (let i = 0; i < count; i++) {
          const x = offset + i * step + (r() - 0.5) * step * 0.26;
          const height = minPeak + r() * (maxPeak - minPeak) * (row === 0 ? 0.86 : 1);
          const left = x - height * 0.80;
          const right = x + height * 0.90;
          const split = left + (right - left) * (0.38 + r() * 0.20);
          const apex = [x, baseY - height];

          const light = row === 0
            ? h.mix(P.mountain_light, P.mountain_mid, 0.18)
            : P.mountain_light;
          const dark = row === 0
            ? h.mix(P.mountain_mid, P.mountain_dark, 0.10)
            : P.mountain_mid;

          poly(g, [[left, baseY], apex, [split, baseY]], light);
          poly(g, [apex, [split, baseY], [right, baseY]], dark);
        }
      }

      const fog = g.createLinearGradient(0, horizon - 135, 0, horizon + 125);
      fog.addColorStop(0, h.rgba(C.fog, 0));
      fog.addColorStop(0.28, h.rgba(C.fog, 0.12));
      fog.addColorStop(0.48, h.rgba(C.fog, 0.25));
      fog.addColorStop(0.62, h.rgba(C.fog, 0.15));
      fog.addColorStop(1, h.rgba(C.fog, 0));
      g.fillStyle = fog;
      g.fillRect(0, horizon - 135, 1080, 260);

      g.save();
      g.globalAlpha = 0.26;
      g.strokeStyle = C.grid;
      g.lineWidth = 2;
      const vp = 540;
      const spacing = kind === "low" ? 118 : 92;

      for (let i = -8; i <= 8; i++) {
        const bottomX = vp + i * spacing;
        g.beginPath();
        g.moveTo(vp + i * 4, horizon);
        g.lineTo(bottomX, 1920);
        g.stroke();
      }

      for (let k = 0; k < 12; k++) {
        const y = horizon + 50 * Math.pow(k + 1, 1.6);
        if (y < 1920) {
          g.beginPath();
          g.moveTo(0, y);
          g.lineTo(1080, y);
          g.stroke();
        }
      }
      g.restore();

      const r2 = h.rng(kind === "low" ? 457 : 229);
      g.save();
      for (let i = 0; i < 130; i++) {
        const x = r2() * 1080;
        const y = r2() * horizon;
        const a = 0.025 + r2() * 0.055;
        g.fillStyle = h.rgba(P.ink, a);
        const size = 1 + r2() * 2.6;
        g.fillRect(x, y, size, size);
      }
      g.restore();

      const glow = g.createRadialGradient(540, horizon - 95, 20, 540, horizon - 95, 520);
      glow.addColorStop(0, h.rgba(P.accent2, 0.09));
      glow.addColorStop(0.55, h.rgba(P.accent2, 0.025));
      glow.addColorStop(1, h.rgba(P.accent2, 0));
      g.fillStyle = glow;
      g.fillRect(0, 0, 1080, horizon + 150);
    });
  }

  const fieldWorld = makeWorld("field");
  const lowWorld = makeWorld("low");

  function bg(ctx, lt, name) {
    const kind = name === "low" ? "low" : "field";
    const world = kind === "low" ? lowWorld : fieldWorld;
    const horizon = kind === "low" ? 930 : 780;

    ctx.drawImage(world, 0, 0);

    const breathe = 0.5 + 0.5 * Math.sin(lt * 0.48);
    const glow = ctx.createRadialGradient(540, horizon - 55, 20, 540, horizon - 55, 540);
    glow.addColorStop(0, h.rgba(P.accent2, 0.032 + breathe * 0.016));
    glow.addColorStop(0.62, h.rgba(P.accent2, 0.010));
    glow.addColorStop(1, h.rgba(P.accent2, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 1080, horizon + 240);

    const s = (lt * 0.25) % 1;
    ctx.save();
    ctx.globalAlpha = 0.26;
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 2;
    for (let k = 0; k < 11; k++) {
      const y = horizon + 50 * Math.pow(k + s, 1.6);
      if (y >= horizon && y < 1920) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(1080, y);
        ctx.stroke();
      }
    }
    ctx.restore();

    const cycle = lt % 4;
    if (cycle < 1) {
      const p = h.easeInOut(cycle);
      ctx.save();
      ctx.translate(540, horizon - 35);
      ctx.rotate(-0.44 + p * 0.48);
      ctx.globalAlpha = p * 0.10;
      const wedge = ctx.createLinearGradient(-580, 0, 580, 0);
      wedge.addColorStop(0, h.rgba(P.accent2, 0));
      wedge.addColorStop(0.46, h.rgba(P.accent2, 0.78));
      wedge.addColorStop(1, h.rgba(P.accent2, 0));
      ctx.fillStyle = wedge;
      ctx.beginPath();
      ctx.moveTo(-570, -440);
      ctx.lineTo(570, -440);
      ctx.lineTo(570, 440);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    const haze = ctx.createLinearGradient(0, horizon - 105, 0, horizon + 90);
    haze.addColorStop(0, h.rgba(P.accent2, 0));
    haze.addColorStop(0.56, h.rgba(P.accent2, 0.045));
    haze.addColorStop(1, h.rgba(P.accent2, 0));
    ctx.fillStyle = haze;
    ctx.fillRect(0, horizon - 105, 1080, 195);
  }

  function panel(ctx, x, y, w, hgt, opts = {}) {
    const alpha = opts.alpha == null ? 0.88 : opts.alpha;

    ctx.save();
    ctx.globalAlpha *= alpha;
    h.rr(x, y, w, hgt, opts.radius == null ? 14 : opts.radius);
    ctx.fillStyle = opts.color || P.panel;
    ctx.fill();
    ctx.globalAlpha /= alpha;
    ctx.strokeStyle = opts.border || C.panelEdge;
    ctx.lineWidth = opts.borderWidth == null ? 2 : opts.borderWidth;
    ctx.stroke();
    ctx.restore();
  }

  function title(ctx, text, x, y, opts = {}) {
    const size = opts.size || 72;
    const align = opts.align || "center";
    const color = opts.color || P.ink;
    const k = opts.k;
    let scale = 1;
    let alpha = 1;
    let dy = 0;

    if (k != null) {
      if (k < 0) return;
      const p = h.clamp(k / 0.25, 0, 1);
      scale = h.easeBack(p, 1.7);
      alpha = h.clamp(k / 0.16, 0, 1);
      dy = (1 - h.easeOut(p)) * 12;
    }

    ctx.save();
    ctx.translate(x, y + dy);
    if (scale !== 1) ctx.scale(scale, scale);
    ctx.globalAlpha *= alpha;
    ctx.font = font(size, opts.weight || 700);
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.shadowColor = h.rgba(P.bg, 0.94);
    ctx.shadowBlur = 11;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  function post(ctx, lt) {
    const vignette = ctx.createRadialGradient(540, 880, 300, 540, 960, 1120);
    vignette.addColorStop(0, h.rgba(P.bg, 0));
    vignette.addColorStop(0.67, h.rgba(P.bg, 0.025));
    vignette.addColorStop(1, h.rgba(P.bg, 0.30));
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, 1080, 1920);
  }

  return { palette, font, bg, panel, title, post };
}