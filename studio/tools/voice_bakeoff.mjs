// Voice bake-off (#96): speaks the same 4 lines in up to 4 voices of each candidate OpenRouter speech model, through the engine's own
// speak() path, and measures what the harness's gates measure: pitch spread in semitones (voiceCheck, the voice_pitch gate, over the 4 lines
// joined), words per second (each clip trimmed of silence, as recordRate counts), and cost.
//   OPENROUTER_API_KEY=... node studio/tools/voice_bakeoff.mjs --out <dir> [--models gemini-tts,mai,...] [--max-usd 3]
// Writes <dir>/<model>/<voice>-<n>.wav, <dir>/results.json and <dir>/results.md. The key comes from the environment only and is never printed or
// written. A model that answers 4xx/5xx (or is gone, like a free tier that ended) is recorded as "refused: <status>" and skipped; the run goes on.
// Does not touch the engine's voice cache or rates.json. Real speech calls cost money: under $0.3 for the whole default list.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const engine = file => import(pathToFileURL(path.join(ROOT, 'engine', file)).href);
const { speak, voiceModel, VOICES, voiceCheck } = await engine('audio.mjs');
const { run, withRetry, decodeMono, trimSilence, SR } = await engine('lib.mjs');

// the issue's order; the voices of each: narrator candidate first, then two men and two women in all (sex as the voice lists in engine/audio.mjs say)
export const CANDIDATES = {
  'gemini-tts': ['Charon', 'Puck', 'Kore', 'Aoede'],
  mai: ['ethan', 'jasper', 'olivia', 'iris'],
  'eleven-v4-turbo': ['george', 'chris', 'matilda', 'jessica'],
  'heygen-paid': ['meredith', 'lucian', 'sabrina', 'weston'],
  'fish-drama': ['0327fdb5da9e4fd782899a8058c8ae2b', '802e3bc2b27e49c2995d23ef70e6ac89', '933563129e564b19a115bedd57b7406a', '14a35dc1f1024e61a69cab445c0a8f7d'],
  'qwen-tts': ['brian', 'eric', 'emily', 'ava'],
  'fish-s3-free': ['0327fdb5da9e4fd782899a8058c8ae2b', '802e3bc2b27e49c2995d23ef70e6ac89', '933563129e564b19a115bedd57b7406a', '14a35dc1f1024e61a69cab445c0a8f7d'],
};
export const LINES = [
  'What if the smallest country on Earth could fit inside a football stadium?', // a hook question
  'Vatican City covers just forty-four hectares, holds about eight hundred people, and has stood since nineteen twenty-nine.', // numbers, spelled as words as the writer requires
  'It has its own post office, a railway station, and a quiet garden behind the old walls.', // calm explanation
  'So next time you plan a road trip, remember: you could cross a whole country on foot in ten minutes!', // payoff
];
// each line's tone, as the writer sets them (cleanTone keeps these; only the eleven family sends it, as a [tag] before the line, like a real reel)
export const TONES = ['curious', 'matter-of-fact', 'calm', 'excited'];
export const GATE_ST = 4;
const words = s => s.split(/\s+/).filter(Boolean).length;
const safe = s => s.replace(/[^\w.-]/g, '_');
const statusOf = e => /HTTP (\d{3})/.exec(String(e?.message))?.[1] ?? null;
// a response header that carries the call's cost in dollars, if OpenRouter sent one
const reportedUsd = headers => {
  for (const [k, v] of Object.entries(headers || {})) if (/cost|usd/i.test(k) && Number.isFinite(+v) && +v >= 0) return +v;
  return null;
};

// tally.usd is the run's spend: each clip is added as soon as its call returns, so a later failure keeps what was paid
async function oneVoice({ key, model, voice, dir, say, tally }) {
  const cuts = [], row = { model, voice, status: 'ok', clips: [] };
  let usd = 0, reported = true, chars = 0, headerNames = [];
  try {
  for (const [i, text] of LINES.entries()) {
    const r = await withRetry(() => speak(key, model, text, voice, TONES[i]), 2);
    const rep = reportedUsd(r.headers);
    usd += rep ?? r.usd; tally.usd += rep ?? r.usd; if (rep === null) reported = false; chars += r.input.length;
    const src = path.join(dir, `${safe(voice)}-${i + 1}.src`), wav = path.join(dir, `${safe(voice)}-${i + 1}.wav`);
    fs.writeFileSync(src, r.buf);
    try { await run('ffmpeg', ['-v', 'error', '-y', '-i', src, '-ac', '1', '-ar', String(SR), wav]); } finally { fs.rmSync(src, { force: true }); }
    const pcm = await decodeMono(wav), { start, end } = trimSilence(pcm), cut = pcm.subarray(start, end);
    cuts.push({ cut, words: words(text) });
    headerNames = Object.keys(r.headers || {});
    row.clips.push(path.basename(wav));
  }
  } catch (e) { e.voiceUsd = usd; throw e; }
  const all = new Float32Array(cuts.reduce((a, c) => a + c.cut.length, 0)); let o = 0;
  for (const c of cuts) { all.set(c.cut, o); o += c.cut.length; }
  const secs = all.length / SR, m = voiceCheck(all);
  Object.assign(row, {
    pitch_st_sd: m.pitch_st_sd, median_f0_hz: m.median_f0_hz ?? null, words_per_s: +(cuts.reduce((a, c) => a + c.words, 0) / secs).toFixed(2), seconds: +secs.toFixed(1),
    cost_usd: +usd.toFixed(6), cost_source: reported ? 'reported' : 'chars x price', chars, response_headers: headerNames,
    pass: m.pitch_st_sd != null && m.pitch_st_sd >= GATE_ST,
  });
  say(`  ${model} ${voice}: pitch ${m.pitch_st_sd} st, ${row.words_per_s} words/s, $${row.cost_usd.toFixed(4)} (${row.cost_source}) ${row.pass ? 'PASS' : 'below gate'}`);
  return row;
}

export async function bakeoff({ key, out, models = Object.keys(CANDIDATES), maxUsd = 3, say = console.log }) {
  fs.mkdirSync(out, { recursive: true });
  const rows = [], tally = { usd: 0 };
  const spentNow = () => tally.usd;
  const save = () => { fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ lines: LINES, gate_st: GATE_ST, total_usd: +spentNow().toFixed(6), rows }, null, 1)); fs.writeFileSync(path.join(out, 'results.md'), table(rows, spentNow())); };
  for (const model of models) {
    const voices = CANDIDATES[model];
    if (!voices) throw new Error(`unknown model key "${model}": use ${Object.keys(CANDIDATES).join(', ')}`);
    const fam = voiceModel(model).family;
    for (const v of voices) if (!VOICES[fam][v]) throw new Error(`${model}: "${v}" is not in the engine's ${fam} voice list`);
    say(`${model} (${voiceModel(model).id}): ${voices.join(', ')}`);
    if (spentNow() >= maxUsd) { rows.push({ model, voice: '*', status: `skipped: budget $${maxUsd} used` }); say('  skipped: budget used'); continue; }
    const dir = path.join(out, model); fs.mkdirSync(dir, { recursive: true });
    for (const voice of voices) {
      try {
        rows.push(await oneVoice({ key, model, voice, dir, say, tally }));
      } catch (e) {
        const status = statusOf(e), usd = +(e?.voiceUsd ?? 0).toFixed(6);
        // the key can sit in no message: speak() puts only the model id, the HTTP status and the start of the body in an error
        rows.push({ model, voice, status: status === null ? `failed: ${String(e?.message).slice(0, 80)}` : `refused: ${status}`, cost_usd: usd, error: String(e?.message).slice(0, 200) });
        say(`  ${model} ${voice}: ${status === null ? 'failed' : `refused: ${status}`}${usd ? ` ($${usd} already spent)` : ''}`);
      }
      say(`  running cost $${spentNow().toFixed(4)}`);
    }
    save();
  }
  save();
  return { rows, spent: tally.usd };
}

const cell = x => (x == null ? '-' : String(x));
function table(rows, spent) {
  const head = '| model | voice | pitch spread (st) | words/s | cost (USD) | pass >= 4 st |\n|---|---|---|---|---|---|\n';
  const body = rows.map(r => (r.status === 'ok'
    ? `| ${r.model} | ${r.voice} | ${cell(r.pitch_st_sd)} | ${r.words_per_s} | ${r.cost_usd.toFixed(4)} | ${r.pass ? 'yes' : 'no'} |`
    : `| ${r.model} | ${r.voice} | ${r.status} | - | ${(r.cost_usd ?? 0).toFixed(4)} | no |`)).join('\n');
  return `${head}${body}\n\nTotal cost: $${spent.toFixed(4)}. Cost is OpenRouter's reported cost when a response header carries it, else characters x price (row cost_source in results.json).\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
  const key = process.env.OPENROUTER_API_KEY, out = arg('out');
  if (!out) { console.error('usage: OPENROUTER_API_KEY=... node studio/tools/voice_bakeoff.mjs --out <dir> [--models a,b] [--max-usd 3]'); process.exit(2); }
  if (!key) { console.error('OPENROUTER_API_KEY is not set in the environment'); process.exit(2); }
  const models = arg('models')?.split(',').map(s => s.trim()).filter(Boolean);
  const { rows, spent } = await bakeoff({ key, out: path.resolve(out), ...(models ? { models } : {}), maxUsd: +(arg('max-usd') ?? 3) });
  console.log(`done: ${rows.filter(r => r.status === 'ok').length} voices measured, ${rows.filter(r => r.status !== 'ok').length} refused or skipped, $${spent.toFixed(4)}; ${path.join(path.resolve(out), 'results.md')}`);
}
