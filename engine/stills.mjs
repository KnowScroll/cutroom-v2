// --until stills (cutroom-v2 #146): one full-size still per shot at its payoff, and one contact sheet with the shot numbers.
// The stage draws the same frames the render would; nothing here buys music or renders video.
import fs from 'node:fs';
import path from 'node:path';

const AFTER_CUE_S = 0.8; // the same moment the review packet shows (src/review.ts): the cue word plus this
const norm = w => String(w).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const same = (a, b) => a === b || (b.length >= 4 && (a.startsWith(b) || b.startsWith(a)) && Math.abs(a.length - b.length) <= 3);

// seconds into the shot: the cue word's start plus AFTER_CUE_S, else 55% of the shot; never past its last frame
export function payoffAt(shot) {
  const last = Math.max(0, shot.dur - 1 / 30), want = norm(String(shot.cue || '').split(/\s+/)[0] || '');
  if (want) for (const l of shot.lines || []) for (const w of l.words || []) if (same(norm(w.w), want)) return Math.min(w.start + AFTER_CUE_S, last);
  return Math.min(shot.dur * 0.55, last);
}

// stage: the engine's {browser, newPage}; tl: the timeline. Writes shot-01.jpg ... and contact-sheet.jpg into outDir.
export async function saveStills(tl, outDir, stage) {
  fs.mkdirSync(outDir, { recursive: true });
  const files = [], urls = [], page = await stage.newPage();
  try {
    await page.evaluate(t => window.setup(t), tl);
    for (const [i, s] of tl.shots.entries()) {
      const url = await page.evaluate(t => window.frame(t), s.start + payoffAt(s));
      const file = path.join(outDir, `shot-${String(i + 1).padStart(2, '0')}.jpg`);
      fs.writeFileSync(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')); files.push(file); urls.push(url);
    }
  } finally { await page.close(); }
  // a plain page (the stage's own pages block every request but its own) lays the tiles out and numbers them
  const plain = await stage.browser.newPage();
  try {
    const sheet = await plain.evaluate(async list => {
      const cols = Math.min(list.length, 5), rows = Math.ceil(list.length / cols), w = 270, h = 480, gap = 8;
      const c = document.createElement('canvas'); c.width = cols * (w + gap) + gap; c.height = rows * (h + gap) + gap;
      const ctx = c.getContext('2d'); ctx.fillStyle = '#111'; ctx.fillRect(0, 0, c.width, c.height);
      for (const [i, u] of list.entries()) {
        const im = new Image(); im.src = u; await im.decode();
        const x = gap + (i % cols) * (w + gap), y = gap + Math.floor(i / cols) * (h + gap);
        ctx.drawImage(im, x, y, w, h);
        ctx.fillStyle = '#000c'; ctx.fillRect(x, y, 52, 44); ctx.fillStyle = '#fff'; ctx.font = 'bold 30px sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; ctx.fillText(String(i + 1), x + 26, y + 23);
      }
      return c.toDataURL('image/jpeg', 0.9);
    }, urls);
    const contact = path.join(outDir, 'contact-sheet.jpg');
    fs.writeFileSync(contact, Buffer.from(sheet.slice(sheet.indexOf(',') + 1), 'base64'));
    return { files, sheet: contact };
  } finally { await plain.close(); }
}
