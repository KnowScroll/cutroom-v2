function drawAsset(ctx, p, h, kit) {
  const W = p.w || 900;
  const H = p.h || 820;
  const stage = p.stage || "intro";
  const bank = Number.isFinite(p.bank) ? p.bank : 0;
  const t = p.t || 0;
  const pal = kit.palette;

  ctx.save();

  const left = -W * 0.42;
  const right = W * 0.42;
  const top = -H * 0.44;
  const bottom = H * 0.37;
  const chartW = right - left;
  const chartH = bottom - top;

  const giantActive = stage === "red giant" || stage === "comparison";
  const superActive = stage === "supergiant" || stage === "comparison";
  const dwarfActive = stage === "white dwarf" || stage === "comparison";
  const mainActive = stage === "intro" || stage === "comparison";

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const mainTop = [
    [left + 4, top + chartH * 0.05],
    [left + chartW * 0.20, top + chartH * 0.25],
    [left + chartW * 0.39, top + chartH * 0.45],
    [left + chartW * 0.58, top + chartH * 0.64],
    [left + chartW * 0.78, top + chartH * 0.83],
    [right - 4, bottom - chartH * 0.02]
  ];
  const mainBottom = [
    [left + 4, top + chartH * 0.12],
    [left + chartW * 0.20, top + chartH * 0.32],
    [left + chartW * 0.39, top + chartH * 0.52],
    [left + chartW * 0.58, top + chartH * 0.71],
    [left + chartW * 0.78, top + chartH * 0.90],
    [right - 4, bottom + chartH * 0.05]
  ];

  ctx.fillStyle = h.rgba(pal.accent2, mainActive ? 0.82 : 0.56);
  h.poly(mainTop.concat(mainBottom.slice().reverse()));
  ctx.fill();

  const giantPoly = [
    [left + chartW * 0.06, top + chartH * 0.13],
    [left + chartW * 0.29, top + chartH * 0.05],
    [left + chartW * 0.39, top + chartH * 0.20],
    [left + chartW * 0.34, top + chartH * 0.40],
    [left + chartW * 0.10, top + chartH * 0.44]
  ];
  const superPoly = [
    [left + chartW * 0.66, top + chartH * 0.08],
    [left + chartW * 0.94, top + chartH * 0.11],
    [left + chartW * 0.93, top + chartH * 0.34],
    [left + chartW * 0.69, top + chartH * 0.38]
  ];
  const dwarfPoly = [
    [left + chartW * 0.63, bottom - chartH * 0.24],
    [left + chartW * 0.92, bottom - chartH * 0.18],
    [left + chartW * 0.89, bottom - chartH * 0.03],
    [left + chartW * 0.60, bottom - chartH * 0.07]
  ];

  const drawRegion = (poly, colour, active) => {
    ctx.fillStyle = h.rgba(colour, active ? 0.13 : 0.065);
    h.poly(poly);
    ctx.fill();
    ctx.strokeStyle = h.rgba(colour, active ? 0.95 : 0.22);
    ctx.lineWidth = active ? 3 : 2;
    h.poly(poly);
    ctx.stroke();
  };

  drawRegion(giantPoly, pal.accent, giantActive);
  drawRegion(superPoly, pal.accent, superActive);
  drawRegion(dwarfPoly, pal.accent2, dwarfActive);

  const drawStar = (x, y, radius, active) => {
    const sx = 1 + bank * 0.055;
    const sy = 1 - bank * 0.04;
    const light = active ? pal.model_light : h.mix(pal.model_mid, pal.model_light, 0.48);
    const mid = active ? pal.model_mid : h.mix(pal.model_mid, pal.model_dark, 0.25);
    const dark = active ? pal.model_dark : h.mix(pal.model_dark, pal.model_mid, 0.42);
    const vertices = [
      [x, y - radius * 1.08 * sy],
      [x + radius * 0.70 * sx, y - radius * 0.34 * sy],
      [x + radius * 0.55 * sx, y + radius * 0.72 * sy],
      [x - radius * 0.50 * sx, y + radius * 0.82 * sy],
      [x - radius * 0.72 * sx, y - radius * 0.32 * sy]
    ];
    ctx.fillStyle = light;
    h.poly([vertices[0], vertices[1], [x, y], vertices[4]]);
    ctx.fill();
    ctx.fillStyle = mid;
    h.poly([vertices[1], vertices[2], [x, y]]);
    ctx.fill();
    ctx.fillStyle = dark;
    h.poly([vertices[2], vertices[3], [x, y]]);
    ctx.fill();
    ctx.fillStyle = h.mix(mid, dark, 0.38);
    h.poly([vertices[3], vertices[4], [x, y]]);
    ctx.fill();
  };

  const mainStars = [
    [0.05, 0.10, 7], [0.14, 0.23, 8], [0.23, 0.36, 9],
    [0.33, 0.49, 10], [0.43, 0.62, 10], [0.54, 0.75, 9],
    [0.64, 0.87, 8]
  ];
  mainStars.forEach((star, index) => {
    const pulse = 1 + 0.025 * Math.sin(t * 1.6 + index * 0.7);
    drawStar(left + chartW * star[0], top + chartH * star[1], star[2] * pulse, false);
  });

  drawStar(left + chartW * 0.14, top + chartH * 0.25, 14, giantActive);
  drawStar(left + chartW * 0.29, top + chartH * 0.20, 13, giantActive);
  drawStar(left + chartW * 0.76, top + chartH * 0.21, 15, superActive);
  drawStar(left + chartW * 0.89, top + chartH * 0.19, 14, superActive);
  drawStar(left + chartW * 0.71, bottom - chartH * 0.13, 12, dwarfActive);
  drawStar(left + chartW * 0.86, bottom - chartH * 0.10, 11, dwarfActive);

  ctx.strokeStyle = h.rgba(pal.ink, 0.9);
  ctx.lineWidth = 3;

  ctx.beginPath();
  ctx.moveTo(left, bottom);
  ctx.lineTo(right, bottom);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(right - 12, bottom - 7);
  ctx.lineTo(right, bottom);
  ctx.lineTo(right - 12, bottom + 7);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(left, bottom);
  ctx.lineTo(left, top);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(left - 7, top + 12);
  ctx.lineTo(left, top);
  ctx.lineTo(left + 7, top + 12);
  ctx.stroke();

  const drawLabel = (text, x, y, colour, size, weight) => {
    ctx.font = kit.font(size, weight);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 7;
    ctx.strokeStyle = h.rgba(pal.bg, 0.96);
    ctx.strokeText(text, x, y);
    ctx.fillStyle = colour;
    ctx.fillText(text, x, y);
  };

  ctx.font = kit.font(38, 600);
  ctx.fillStyle = h.rgba(pal.ink, 0.74);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("HOTTER", left + chartW * 0.17, bottom + 50);
  ctx.fillText("COOLER", left + chartW * 0.83, bottom + 50);

  ctx.save();
  ctx.translate(left - 46, top + chartH * 0.48);
  ctx.rotate(-Math.PI / 2);
  ctx.font = kit.font(38, 600);
  ctx.fillStyle = h.rgba(pal.ink, 0.74);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("MORE LUMINOUS", 0, 0);
  ctx.restore();

  ctx.save();
  ctx.translate(left - 46, bottom - chartH * 0.32);
  ctx.rotate(-Math.PI / 2);
  ctx.font = kit.font(38, 600);
  ctx.fillStyle = h.rgba(pal.ink, 0.74);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("FAINTER", 0, 0);
  ctx.restore();

  const mainOpacity = stage === "intro" ? 1 : stage === "supergiant" ? 0.45 : 0.88;
  drawLabel("MAIN SEQUENCE", left + chartW * 0.42, top + chartH * 0.56,
    h.rgba(pal.accent2, mainOpacity), 36, 700);
  drawLabel("GIANTS", left + chartW * 0.20, top + chartH * 0.34,
    h.rgba(pal.accent, giantActive ? 1 : stage === "supergiant" ? 0.45 : 0.78), 40, 700);
  drawLabel("SUPERGIANTS", left + chartW * 0.81, top + chartH * 0.29,
    h.rgba(pal.accent, superActive ? 1 : stage === "supergiant" ? 1 : 0.45), 40, 700);
  drawLabel("WHITE DWARFS", left + chartW * 0.77, bottom - chartH * 0.13,
    h.rgba(pal.accent2, dwarfActive ? 1 : stage === "supergiant" ? 0.45 : 0.78), 40, 700);

  ctx.restore();
}