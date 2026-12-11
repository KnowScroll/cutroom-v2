function draw(ctx, lt, sh, h, kit) {
  kit.bg(ctx, lt, "field");

  const line = sh.lines[0];
  const words = line ? line.words : [];
  const cue = h.cue("separate region");
  const reveal = lt >= cue;
  const revealK = h.clamp((lt - cue) / 0.42, 0, 1);
  const revealEase = h.easeOut(revealK);

  const diagram = h.asset(
    "h_r_diagram",
    540,
    790,
    1,
    { stage: "supergiant", bank: 0.2 }
  );

  const star = h.asset(
    "worked_star",
    760,
    500,
    1.35,
    { stage: "supergiant", size: 1.35, bank: 0.2 }
  );

  if (reveal) {
    ctx.save();
    ctx.globalAlpha = 0.34 * revealEase;
    ctx.fillStyle = kit.palette.accent;
    h.rr(625, 360, 285, 165, 24);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = revealEase;
    ctx.strokeStyle = kit.palette.accent;
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(620, 615);
    ctx.lineTo(676, 578);
    ctx.lineTo(724, 548);
    ctx.stroke();

    ctx.fillStyle = kit.palette.accent2;
    ctx.beginPath();
    ctx.moveTo(607, 615);
    ctx.lineTo(620, 603);
    ctx.lineTo(633, 615);
    ctx.lineTo(620, 628);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = kit.palette.accent;
    ctx.beginPath();
    ctx.arc(620, 615, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Carried header.
  ctx.font = kit.font(64, "bold");
  const headerText = "H";
  const headerWidth = ctx.measureText(headerText).width;
  kit.panel(ctx, 540 - headerWidth / 2 - 28, 200, headerWidth + 56, 104);
  kit.title(ctx, headerText, 540, 252, {
    size: 64,
    align: "center",
    color: kit.palette.ink
  });

  // Card is moved fully below the diagram and its labels.
  const cardX = 90;
  const cardY = 1120;
  const cardW = 900;
  const cardH = 300;

  const firstRow = words.find(w => /supergiants|separate|region/i.test(w.w));
  const firstStart = firstRow ? firstRow.start : (line ? line.start : 0);

  if (lt >= firstStart) {
    const rowK = h.clamp((lt - firstStart) / 0.3, 0, 1);
    const rowAlpha = h.easeOut(rowK);

    kit.panel(ctx, cardX, cardY, cardW, cardH);

    ctx.save();
    ctx.globalAlpha = rowAlpha;
    ctx.font = kit.font(40, "normal");
    kit.title(ctx, "TEMPERATURE", 130, 1170, {
      size: 40,
      align: "left",
      color: kit.palette.ink
    });
    ctx.font = kit.font(64, "bold");
    kit.title(ctx, "30,000 K", 950, 1170, {
      size: 64,
      align: "right",
      color: kit.palette.accent2
    });
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 0.15;
    ctx.strokeStyle = kit.palette.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(130, 1220);
    ctx.lineTo(950, 1220);
    ctx.stroke();
    ctx.restore();
  }

  const secondRow = words.find(w => /after|core|hydrogen|consumed/i.test(w.w));
  const secondStart = secondRow ? secondRow.start : firstStart + 0.4;

  if (lt >= secondStart) {
    const rowK = h.clamp((lt - secondStart) / 0.3, 0, 1);
    const rowAlpha = h.easeOut(rowK);

    ctx.save();
    ctx.globalAlpha = rowAlpha;
    ctx.font = kit.font(40, "normal");
    kit.title(ctx, "LUMINOSITY", 130, 1270, {
      size: 40,
      align: "left",
      color: kit.palette.ink
    });
    ctx.font = kit.font(64, "bold");
    kit.title(ctx, "100,000 L SUN", 950, 1270, {
      size: 64,
      align: "right",
      color: kit.palette.accent2
    });
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 0.15;
    ctx.strokeStyle = kit.palette.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(130, 1320);
    ctx.lineTo(950, 1320);
    ctx.stroke();
    ctx.restore();
  }

  const thirdRow = words.find(w => /consumed|hydrogen/i.test(w.w));
  const thirdStart = thirdRow ? thirdRow.start : secondStart + 0.4;

  if (lt >= thirdStart) {
    const rowK = h.clamp((lt - thirdStart) / 0.3, 0, 1);
    const rowAlpha = h.easeOut(rowK);

    ctx.save();
    ctx.globalAlpha = rowAlpha;
    ctx.font = kit.font(40, "normal");
    kit.title(ctx, "MASS", 130, 1370, {
      size: 40,
      align: "left",
      color: kit.palette.ink
    });
    ctx.font = kit.font(64, "bold");
    kit.title(ctx, "20 M SUN", 950, 1370, {
      size: 64,
      align: "right",
      color: kit.palette.accent2
    });
    ctx.restore();
  }

  void diagram;
  void star;
}