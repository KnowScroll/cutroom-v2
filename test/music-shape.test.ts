import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { z } from 'zod';

// The level ride of engine/audio.mjs (#131): a track that fails music_fit is shaped by a bounded gain ride, and music_fit is measured again
// on the shaped file. All audio is made here from sine waves; nothing is a real track.

const root = mkdtempSync(path.join(tmpdir(), 'cutroom-shape-'));
const varDir = path.join(root, 'var');
process.env['CUTROOM_VAR'] = varDir;
const { pickMusic, fitTrack, mixReel, RIDE } = await import('../engine/audio.mjs');

function makeTrack(name: string, secs: number, volume: string): string {
  const file = path.join(root, `${name}.mp3`);
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `sine=f=330:d=${String(secs)}`,
    '-af',
    `volume='${volume}':eval=frame`,
    file,
  ]);
  return file;
}
// 42 s tracks for a 40 s reel whose payoff is at 30 s
const DUR = 40;
const PAYOFF = 30;
const tracks = {
  // quiet for 10 s, then builds: the quiet opening fails (quiet_s 15 > 4)
  quiet: makeTrack('quiet', 42, 'if(lt(t,10),0.3,if(lt(t,30),0.3+(t-10)*0.035,1-(t-30)*0.04))'),
  // loud at 6-12 s and 4 dB lower the rest of the time: the peak is 21 s from the payoff
  misplaced: makeTrack('misplaced', 42, 'if(between(t,6,12),1,0.62)'),
  // a 40 dB climb: no ride within the bounds can fix it
  unfixable: makeTrack('unfixable', 42, 'max(0.01,t/40)'),
  // a steady build that peaks at 31 s, near the payoff, then falls gently: passes as it is, with a clear margin (peak 0.5 s away, no quiet opening)
  passing: makeTrack('passing', 42, 'if(lt(t,31),0.55+t*0.45/31,1-(t-31)*0.04)'),
};

// 70 s: its starts 0 to 5 see the loudest moment at the end of the window (9.5 s from the payoff, a FAIL) but rise 5.6 dB, which scores
// higher than any start that passes; starts 7 to 12 pass (rise 2 dB, peak 2 s away) because the later bump is in view
const twoStarts = makeTrack(
  'twostarts',
  70,
  'if(lt(t,12),0.45,if(lt(t,14),0.45+(t-12)*0.175,if(lt(t,38),0.8+(t-14)*0.0042,if(lt(t,40),0.9-(t-38)*0.03,if(lt(t,42),1.0,0.6)))))',
);

let current = tracks.quiet;
let models: string[] = [];
const server: Server = createServer((req, res) => {
  let body = '';
  req.on('data', (c: Buffer) => (body += c.toString()));
  req.on('end', () => {
    models.push(z.object({ model: z.string() }).parse(JSON.parse(body)).model);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const b64 = readFileSync(current).toString('base64');
    const half = Math.floor(b64.length / 8) * 4;
    for (const part of [b64.slice(0, half), b64.slice(half)])
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { audio: { data: part } } }] })}\n\n`);
    res.end(`data: ${JSON.stringify({ choices: [], usage: { cost: 0.08 } })}\n\ndata: [DONE]\n\n`);
  });
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
process.env['CUTROOM_OPENROUTER_URL'] =
  `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
mkdirSync(path.join(varDir, 'cache'), { recursive: true });
writeFileSync(path.join(varDir, 'cache', 'incompetech_pieces.json'), '[]');
process.on('exit', () => {
  server.close();
  rmSync(root, { recursive: true, force: true });
});

const lib = path.join(varDir, 'music-library');
const plan = { music: { feel: 'Driving Bright', bpm: '90-115' } };
function fresh(track: string): string {
  current = track;
  models = [];
  rmSync(lib, { recursive: true, force: true });
  return mkdtempSync(path.join(root, 'work-'));
}
const sha = (f: string): string => createHash('sha256').update(readFileSync(f)).digest('hex');
const Saved = z.object({
  file: z.string(),
  shaping: z
    .object({
      applied: z.literal(true),
      original_file: z.string(),
      max_lift_db: z.number(),
      max_cut_db: z.number(),
      max_slope_db_s: z.number(),
    })
    .optional(),
  fit: z.object({ pass: z.boolean() }),
});
const saved = (work: string): z.infer<typeof Saved> =>
  Saved.parse(JSON.parse(readFileSync(path.join(work, 'music.json'), 'utf8')));

// loudness per 0.5 s (dB) of a file, measured on its own, to compare a shaped copy with its source
function envOf(file: string, from: number): number[] {
  const raw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-ss', String(from), '-i', file, '-f', 'f32le', '-ac', '1', '-ar', '8000', '-'],
    { maxBuffer: 1 << 28 },
  );
  const x = new Float32Array(
    raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length - (raw.length % 4)),
  );
  const out: number[] = [];
  for (let i = 0; i + 4000 <= x.length; i += 4000) {
    let s = 0;
    for (let k = 0; k < 4000; k++) s += (x[i + k] ?? 0) ** 2;
    out.push(20 * Math.log10(Math.sqrt(s / 4000) + 1e-5));
  }
  return out;
}

await test('the synthetic tracks fail as they are, except the steady build', async () => {
  const before = await Promise.all(Object.values(tracks).map((f) => fitTrack(f, DUR, PAYOFF)));
  assert.deepEqual(
    before.map((b) => b.pass),
    [false, false, false, true],
  );
});

await test('fitTrack returns a start that passes when one exists, even if another start scores higher', async () => {
  const rows = await fitTrack(twoStarts, DUR, PAYOFF, true);
  const top = [...rows].sort((a, b) => b.score - a.score)[0];
  assert.equal(top?.pass, false, 'the highest score is a failing start');
  assert.equal(top.start, 0);
  assert.ok(rows.some((r) => r.start >= 7 && r.start <= 12 && r.pass));
  const best = await fitTrack(twoStarts, DUR, PAYOFF);
  assert.equal(best.pass, true);
  assert.ok(best.start >= 7 && best.start <= 12, `start ${String(best.start)}`);
  assert.equal(rows[0]?.pass, true, 'all=true lists the passing starts first');
  // so a track that passes in one place is used as it is, not shaped
  const work = fresh(twoStarts);
  const bed = await pickMusic({ key: 'k', plan, dur: DUR, payoff: PAYOFF, workDir: work });
  assert.equal(bed.fit.pass, true);
  assert.equal(bed.shaping, undefined);
  assert.equal(existsSync(path.join(work, 'music_shaped.wav')), false);
});

await test('a quiet start is lifted: the shaped file passes music_fit when measured, within the bounds', async () => {
  const work = fresh(tracks.quiet);
  const bed = await pickMusic({ key: 'k', plan, dur: DUR, payoff: PAYOFF, workDir: work });
  assert.equal(bed.source, 'lyria');
  assert.equal(bed.fit.pass, true);
  assert.ok(bed.shaping);
  assert.equal(bed.file, path.join(work, 'music_shaped.wav'));
  // measured again on the file that is mixed in, not on a prediction
  const again = await fitTrack(bed.file, DUR, PAYOFF);
  assert.equal(again.pass, true);
  assert.equal((again.quiet_s ?? 99) <= 4, true);
  // the ride is inside its stated bounds, measured from the two files
  assert.ok(bed.shaping.max_lift_db <= RIDE.max_lift_db && bed.shaping.max_lift_db > 0);
  assert.ok(bed.shaping.max_cut_db <= RIDE.max_cut_db);
  assert.ok(bed.shaping.max_slope_db_s <= RIDE.max_slope_db_s);
  const orig = envOf(tracks.quiet, bed.shaping.original_start);
  const shaped = envOf(bed.file, 0);
  const diff = shaped.map((v, i) => v - (orig[i] ?? v));
  assert.ok(Math.max(...diff) <= RIDE.max_lift_db + 0.6, `lift ${String(Math.max(...diff))}`);
  assert.ok(Math.min(...diff) >= -RIDE.max_cut_db - 0.6);
  for (let i = 1; i < diff.length; i++)
    assert.ok(
      Math.abs((diff[i] ?? 0) - (diff[i - 1] ?? 0)) / 0.5 <= RIDE.max_slope_db_s + 0.8,
      `slope at ${String(i / 2)} s`,
    );
  // music.json records it; the unshaped track is untouched and is the work folder's own file
  const s = saved(work);
  assert.equal(s.shaping?.original_file, path.join(work, 'music_lyria.mp3'));
  assert.equal(s.file, bed.file);
});

await test('a misplaced peak is moved to the payoff', async () => {
  const bed = await pickMusic({
    key: 'k',
    plan,
    dur: DUR,
    payoff: PAYOFF,
    workDir: fresh(tracks.misplaced),
  });
  assert.equal(bed.fit.pass, true);
  assert.ok(bed.shaping);
  assert.ok((bed.fit.peak_gap_s ?? 99) <= 6);
  assert.ok(bed.shaping.before.peak_gap_s > 6, 'it failed before the ride');
});

await test('an unfixable track is not shaped and stays a fail', async () => {
  const work = fresh(tracks.unfixable);
  const bed = await pickMusic({ key: 'k', plan, dur: DUR, payoff: PAYOFF, workDir: work });
  assert.equal(bed.fit.pass, false);
  assert.equal(bed.shaping, undefined);
  assert.deepEqual(
    readdirSync(work).filter((f) => f.startsWith('music_shaped')),
    [],
  );
});

await test('a track that already passes is left untouched', async () => {
  const work = fresh(tracks.passing);
  const bed = await pickMusic({ key: 'k', plan, dur: DUR, payoff: PAYOFF, workDir: work });
  assert.equal(bed.fit.pass, true);
  assert.equal(bed.shaping, undefined);
  assert.equal(bed.file, path.join(work, 'music_lyria.mp3'));
  assert.equal(existsSync(path.join(work, 'music_shaped.wav')), false);
});

await test('a saved track that passes naturally is preferred to a shaped one, and the library file is never modified', async () => {
  const work = fresh(tracks.quiet);
  // the library already holds the steady build, with a matching mood and enough length
  mkdirSync(lib, { recursive: true });
  const savedSha = sha(tracks.passing);
  writeFileSync(path.join(lib, `${savedSha}.mp3`), readFileSync(tracks.passing));
  appendFileSync(
    path.join(lib, 'index.jsonl'),
    JSON.stringify({
      sha256: savedSha,
      file: `${savedSha}.mp3`,
      model: 'm',
      prompt: 'p',
      mood: ['Driving'],
      bpm: [90, 115],
      length_s: 42,
      created: '2026-01-01T00:00:00Z',
      job: 'j',
    }) + '\n',
  );
  const bed = await pickMusic({ key: 'k', plan, dur: DUR, payoff: PAYOFF, workDir: work });
  assert.equal(bed.shaping, undefined);
  assert.equal(path.basename(bed.file), `${savedSha}.mp3`);
  assert.equal(bed.fit.pass, true);
  // the bought track is in the library byte for byte
  const files = readdirSync(lib).filter((f) => f.endsWith('.mp3'));
  for (const f of files) assert.equal(sha(path.join(lib, f)), f.replace('.mp3', ''));
});

await test('a resumed run gives the same result, buys nothing, and does not shape a track twice', async () => {
  const work = fresh(tracks.quiet);
  const first = await pickMusic({ key: 'k', plan, dur: DUR, payoff: PAYOFF, workDir: work });
  assert.equal(models.length, 1);
  const shapedBefore = statSync(first.file).mtimeMs;
  const bytes = sha(first.file);
  const again = await pickMusic({ key: 'k', plan, dur: DUR, payoff: PAYOFF, workDir: work });
  assert.equal(models.length, 1, 'one Lyria track per job');
  assert.equal(again.usd, 0);
  assert.equal(again.file, first.file);
  assert.deepEqual(again.shaping, first.shaping);
  assert.equal(again.fit.pass, true);
  assert.equal(statSync(again.file).mtimeMs, shapedBefore);
  assert.equal(sha(again.file), bytes);
});

await test('a fix round with a new payoff shapes the unshaped track again, never the shaped copy', async () => {
  const work = fresh(tracks.quiet);
  const first = await pickMusic({ key: 'k', plan, dur: DUR, payoff: PAYOFF, workDir: work });
  const next = await pickMusic({ key: 'k', plan, dur: DUR, payoff: 22, workDir: work });
  assert.equal(models.length, 1, 'one Lyria track per job');
  assert.equal(next.fit.pass, true);
  assert.ok(next.shaping);
  assert.equal(next.shaping.original_file, path.join(work, 'music_lyria.mp3'));
  assert.notEqual(next.shaping.original_file, first.file);
  assert.deepEqual(
    readdirSync(work).filter((f) => f.startsWith('music_shaped')),
    ['music_shaped.wav'],
  );
});

await test('a shaped file that is gone is not a second purchase: the original is tried, then the free chain', async () => {
  const work = fresh(tracks.quiet);
  const first = await pickMusic({ key: 'k', plan, dur: DUR, payoff: PAYOFF, workDir: work });
  assert.ok(first.shaping);
  rmSync(first.file);
  const again = await pickMusic({ key: 'k', plan, dur: DUR, payoff: PAYOFF, workDir: work });
  assert.equal(models.length, 1, 'one Lyria track per job');
  assert.equal(again.usd, 0);
  assert.equal(again.fit.pass, true);
  assert.ok(again.shaping, 'shaped again from an original');
  assert.equal(existsSync(again.file), true);
  assert.equal(saved(work).fit.pass, true);
});

await test('a moved work folder is not a second purchase either: the library copy of the same track is used', async () => {
  const work = fresh(tracks.quiet);
  await pickMusic({ key: 'k', plan, dur: DUR, payoff: PAYOFF, workDir: work });
  const moved = `${work}-moved`;
  renameSync(work, moved);
  const again = await pickMusic({ key: 'k', plan, dur: DUR, payoff: PAYOFF, workDir: moved });
  assert.equal(models.length, 1, 'one Lyria track per job');
  assert.equal(again.usd, 0);
  assert.equal(again.fit.pass, true);
  assert.ok(again.shaping);
  assert.equal(path.dirname(again.file), moved);
  assert.equal(path.dirname(again.shaping.original_file), lib);
  assert.equal(existsSync(again.file), true);
});

await test('a saved library track that was shaped is not lost when its shaped file is gone or the work folder moved', async () => {
  for (const how of ['deleted', 'moved'] as const) {
    const work = fresh(tracks.quiet);
    mkdirSync(lib, { recursive: true });
    const sh = sha(tracks.quiet);
    writeFileSync(path.join(lib, `${sh}.mp3`), readFileSync(tracks.quiet));
    appendFileSync(
      path.join(lib, 'index.jsonl'),
      JSON.stringify({
        sha256: sh,
        file: `${sh}.mp3`,
        model: 'm',
        prompt: 'p',
        mood: ['Driving'],
        bpm: [90, 115],
        length_s: 42,
        created: '2026-01-01T00:00:00Z',
        job: 'j',
      }) + '\n',
    );
    const first = await pickMusic({
      key: undefined,
      plan,
      dur: DUR,
      payoff: PAYOFF,
      workDir: work,
    });
    assert.ok(first.shaping, how);
    assert.equal(first.shaping.original_file, path.join(lib, `${sh}.mp3`));
    let dir = work;
    if (how === 'deleted') rmSync(first.file);
    else {
      dir = `${work}-moved`;
      renameSync(work, dir);
    }
    const again = await pickMusic({ key: 'k', plan, dur: DUR, payoff: PAYOFF, workDir: dir });
    assert.equal(models.length, 0, `${how}: nothing bought`);
    assert.equal(again.source, 'lyria', how);
    assert.equal(again.fit.pass, true, how);
    assert.ok(again.shaping, how);
    assert.equal(again.shaping.original_file, path.join(lib, `${sh}.mp3`), how);
    assert.equal(existsSync(again.file), true, how);
  }
});

await test('voice over music and the gaps are measured on a shaped track in a real mix', async () => {
  const work = fresh(tracks.quiet);
  const bed = await pickMusic({ key: 'k', plan, dur: DUR, payoff: PAYOFF, workDir: work });
  assert.ok(bed.shaping);
  const voice = path.join(work, 'voice.wav');
  const sfx = path.join(work, 'sfx.wav');
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `sine=f=180:d=${String(DUR)}`,
    '-af',
    "volume='if(lt(mod(t,5),2.5),0.5,0)':eval=frame",
    '-ar',
    '48000',
    voice,
  ]);
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `anullsrc=r=48000:cl=stereo`,
    '-t',
    String(DUR),
    sfx,
  ]);
  const speech: [number, number][] = [];
  for (let t = 0; t < DUR; t += 5) speech.push([t, t + 2.5]);
  const mix = await mixReel({
    voiceWav: voice,
    sfxWav: sfx,
    musicFile: bed.file,
    musicStart: bed.fit.start,
    dur: DUR,
    speech,
    swells: [PAYOFF - 0.4],
    out: path.join(work, 'mix.wav'),
  });
  assert.equal(mix.pass, true);
  assert.ok(mix.voice_over_music_db >= 10 && mix.voice_over_music_db <= 14);
  assert.equal(typeof mix.music_in_gaps_db, 'number');
});

server.close();
