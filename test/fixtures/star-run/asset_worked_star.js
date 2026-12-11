function drawAsset(ctx, p, h, kit) {
  const pal = kit.palette;
  const stage = p.stage || "red giant";
  const stageScale = stage === "supergiant" ? 1.35 : stage === "white dwarf" ? 0.75 : 1;
  const requestedScale = Number(p.size);
  const scale = h.clamp(
    Number.isFinite(requestedScale) ? requestedScale : stageScale,
    0.75,
    1.35
  );
  const bank = h.clamp(Number(p.bank) || 0, -1, 1);
  const pulse = 1 + Math.sin((p.t || 0) * 1.35) * 0.008;

  const light = pal.model_light;
  const mid = pal.model_mid;
  const dark = pal.model_dark;

  let rx;
  let ry;
  let coreScale;
  let centerY;

  if (stage === "supergiant") {
    rx = 77;
    ry = 65;
    coreScale = 0.18;
    centerY = -39;
  } else if (stage === "white dwarf") {
    rx = 39;
    ry = 42;
    coreScale = 0.42;
    centerY = -48;
  } else {
    rx = 61;
    ry = 55;
    coreScale = 0.25;
    centerY = -43;
  }

  const roll = bank * 0.045;
  const s = scale * pulse;

  ctx.save();
  ctx.translate(0, centerY);
  ctx.rotate(roll);
  ctx.scale(s, s);

  // Full faceted envelope. Its changing proportions carry the stellar stage.
  ctx.fillStyle = dark;
  h.poly([
    [-rx * 0.96, -ry * 0.12],
    [-rx * 0.7, -ry * 0.72],
    [-rx * 0.08, -ry],
    [rx * 0.62, -ry * 0.76],
    [rx * 0.98, -ry * 0.1],
    [rx * 0.76, ry * 0.66],
    [rx * 0.08, ry],
    [-rx * 0.68, ry * 0.72]
  ]);
  ctx.fill();

  // Broad upper-left planes catch the light.
  ctx.fillStyle = light;
  h.poly([
    [-rx * 0.96, -ry * 0.12],
    [-rx * 0.7, -ry * 0.72],
    [-rx * 0.08, -ry],
    [-rx * 0.1, -ry * 0.3]
  ]);
  ctx.fill();

  ctx.fillStyle = light;
  h.poly([
    [-rx * 0.7, -ry * 0.72],
    [-rx * 0.08, -ry],
    [rx * 0.62, -ry * 0.76],
    [-rx * 0.1, -ry * 0.3]
  ]);
  ctx.fill();

  // A narrow crown facet breaks the perfect sphere without making it spiky.
  ctx.fillStyle = light;
  h.poly([
    [-rx * 0.08, -ry],
    [rx * 0.62, -ry * 0.76],
    [rx * 0.27, -ry * 0.34],
    [-rx * 0.1, -ry * 0.3]
  ]);
  ctx.fill();

  // Central and lower side planes.
  ctx.fillStyle = mid;
  h.poly([
    [-rx * 0.1, -ry * 0.3],
    [rx * 0.27, -ry * 0.34],
    [rx * 0.86, ry * 0.02],
    [rx * 0.76, ry * 0.66]
  ]);
  ctx.fill();

  ctx.fillStyle = mid;
  h.poly([
    [-rx * 0.1, -ry * 0.3],
    [rx * 0.76, ry * 0.66],
    [rx * 0.08, ry],
    [-rx * 0.34, ry * 0.58]
  ]);
  ctx.fill();

  // Dark right and underside planes preserve consistent upper-left lighting.
  ctx.fillStyle = dark;
  h.poly([
    [rx * 0.27, -ry * 0.34],
    [rx * 0.62, -ry * 0.76],
    [rx * 0.98, -ry * 0.1],
    [rx * 0.86, ry * 0.02]
  ]);
  ctx.fill();

  ctx.fillStyle = dark;
  h.poly([
    [rx * 0.86, ry * 0.02],
    [rx * 0.76, ry * 0.66],
    [rx * 0.08, ry],
    [rx * 0.34, ry * 0.18]
  ]);
  ctx.fill();

  // Small internal facet cluster adds depth while staying neutral.
  ctx.fillStyle = light;
  h.poly([
    [-rx * coreScale * 0.9, -ry * coreScale * 0.35],
    [-rx * coreScale * 0.18, -ry * coreScale * 0.8],
    [rx * coreScale * 0.55, -ry * coreScale * 0.3],
    [rx * coreScale * 0.02, -ry * coreScale * 0.05]
  ]);
  ctx.fill();

  ctx.fillStyle = mid;
  h.poly([
    [rx * coreScale * 0.02, -ry * coreScale * 0.05],
    [rx * coreScale * 0.55, -ry * coreScale * 0.3],
    [rx * coreScale * 0.66, ry * coreScale * 0.24],
    [rx * coreScale * 0.08, ry * coreScale * 0.5],
    [-rx * coreScale * 0.42, ry * coreScale * 0.18]
  ]);
  ctx.fill();

  ctx.fillStyle = dark;
  h.poly([
    [rx * coreScale * 0.08, ry * coreScale * 0.5],
    [rx * coreScale * 0.66, ry * coreScale * 0.24],
    [rx * coreScale * 0.38, ry * coreScale * 0.42]
  ]);
  ctx.fill();

  // Stage-specific surface structure: swollen giants stay rounded, while the
  // white dwarf is visibly compact and sharply crystalline.
  if (stage === "white dwarf") {
    ctx.fillStyle = light;
    h.poly([
      [-rx * 0.38, -ry * 0.8],
      [rx * 0.16, -ry * 1.04],
      [rx * 0.38, -ry * 0.48],
      [-rx * 0.05, -ry * 0.3]
    ]);
    ctx.fill();

    ctx.fillStyle = mid;
    h.poly([
      [rx * 0.16, -ry * 1.04],
      [rx * 0.88, -ry * 0.5],
      [rx * 0.62, -ry * 0.08],
      [rx * 0.38, -ry * 0.48]
    ]);
    ctx.fill();

    ctx.fillStyle = light;
    h.poly([
      [-rx * 0.86, -ry * 0.22],
      [-rx * 0.58, -ry * 0.76],
      [-rx * 0.3, -ry * 0.88],
      [-rx * 0.44, -ry * 0.34]
    ]);
    ctx.fill();
  } else if (stage === "supergiant") {
    ctx.fillStyle = mid;
    h.poly([
      [-rx * 0.7, -ry * 0.48],
      [-rx * 0.22, -ry * 0.98],
      [rx * 0.12, -ry * 0.96],
      [rx * 0.02, -ry * 0.52]
    ]);
    ctx.fill();

    ctx.fillStyle = light;
    h.poly([
      [-rx * 0.7, -ry * 0.48],
      [-rx * 0.22, -ry * 0.98],
      [-rx * 0.02, -ry * 0.64]
    ]);
    ctx.fill();
  } else {
    ctx.fillStyle = mid;
    h.poly([
      [-rx * 0.76, -ry * 0.24],
      [-rx * 0.3, -ry * 0.94],
      [rx * 0.08, -ry * 0.9],
      [rx * 0.04, -ry * 0.42]
    ]);
    ctx.fill();

    ctx.fillStyle = light;
    h.poly([
      [-rx * 0.76, -ry * 0.24],
      [-rx * 0.3, -ry * 0.94],
      [-rx * 0.12, -ry * 0.52]
    ]);
    ctx.fill();
  }

  ctx.restore();
}