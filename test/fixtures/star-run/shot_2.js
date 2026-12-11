function draw(ctx, lt, sh, h, kit) {
  kit.bg(ctx, lt, "field");

  const p = kit.palette;
  const cue = h.cue("supergiant");
  const changeK = lt - cue;
  const visible = changeK >= 0;

  h.asset("h_r_diagram", 540, 790, 1, {
    stage: visible ? "supergiant" : "intro",
    bank: visible ? 0.2 : 0
  });

  let starX = 170;
  let starY = 430;
  let bank = 0;

  if (visible) {
    const q = h.clamp(changeK / 0.7, 0, 1);
    const e = h.easeOut(q);
    starX = h.lerp(170, 760, e);
    starY = h.lerp(430, 480, e);
    bank = h.lerp(-0.08, 0.2, h.easeInOut(q));
  }

  h.asset("worked_star", starX, starY, 1.35, {
    stage: "supergiant",
    size: 1.35,
    bank
  });

  if (visible) {
    const pathPoints = [
      [170, 430],
      [300, 388],
      [430, 420],
      [565, 465],
      [680, 480],
      [760, 480]
    ];

    h.route(pathPoints, changeK, {
      dur: 1.0,
      colour: p.accent,
      width: 6,
      pin: false,
      ghost: true
    });

    for (let i = 0; i < pathPoints.length - 1; i++) {
      const pulse = 1 + 0.08 * Math.sin((lt * Math.PI * 2) / 1.2 + i);
      ctx.save();
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = p.accent2;
      ctx.beginPath();
      ctx.arc(pathPoints[i][0], pathPoints[i][1], 8 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  if (visible) {
    const tagText = "SUPERGIANT";
    ctx.font = kit.font(44, "bold");
    const tagWidth = ctx.measureText(tagText).width;
    const tagPanelWidth = tagWidth + 48;
    const tagPanelHeight = 72;
    const tagY = 1250;
    const pop = h.easeBack(h.clamp(changeK / 0.25, 0, 1));
    const cy = tagY + tagPanelHeight / 2;

    ctx.save();
    ctx.translate(540, cy);
    ctx.scale(pop, pop);
    ctx.translate(-540, -cy);

    kit.panel(ctx, 540 - tagPanelWidth / 2, tagY, tagPanelWidth, tagPanelHeight, {
      accent: p.accent,
      alpha: 0.95
    });
    kit.title(ctx, tagText, 540, cy, {
      size: 44,
      color: p.accent,
      align: "center"
    });
    ctx.restore();
  }

  if (visible) {
    const cardX = 90;
    const cardY = 340;
    const cardW = 900;
    const cardH = 360;

    kit.panel(ctx, cardX, cardY, cardW, cardH, {
      accent: p.accent2,
      alpha: 0.9
    });

    const rows = [
      ["TEMPERATURE", "30,000 K"],
      ["LUMINOSITY", "100,000 L SUN"],
      ["MASS", "20 M SUN"]
    ];

    rows.forEach((row, i) => {
      const rowK = changeK - i * 0.18;
      if (rowK < 0) return;

      const e = h.easeOut(h.clamp(rowK / 0.35, 0, 1));
      const y = 400 + i * 120;

      ctx.save();
      ctx.globalAlpha = e * 0.65;
      ctx.fillStyle = p.ink;
      ctx.font = kit.font(40, "bold");
      ctx.textAlign = "left";
      ctx.fillText(row[0], 130, y);

      ctx.globalAlpha = e;
      ctx.fillStyle = p.accent2;
      ctx.font = kit.font(64, "bold");
      ctx.textAlign = "right";
      ctx.fillText(row[1], 950, y);
      ctx.restore();

      if (i < 2) {
        ctx.save();
        ctx.globalAlpha = 0.15;
        ctx.fillStyle = p.ink;
        ctx.fillRect(130, y + 34, 820, 2);
        ctx.restore();
      }
    });
  }

  const headerText = "H";
  ctx.font = kit.font(64, "bold");
  const headerWidth = ctx.measureText(headerText).width;
  const headerPanelWidth = headerWidth + 56;

  kit.panel(ctx, 540 - headerPanelWidth / 2, 200, headerPanelWidth, 104, {
    accent: p.accent,
    alpha: 0.9
  });
  kit.title(ctx, headerText, 540, 252, {
    size: 64,
    color: p.accent,
    align: "center"
  });
}