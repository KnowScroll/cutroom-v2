import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { VOICES, VOICE_MODELS } from '../engine/audio.mjs';
import { bakeoff, CANDIDATES, LINES, type BakeoffRow } from '../studio/tools/voice_bakeoff.mjs';
import { VOICE_MODEL_KEYS } from '../src/config.ts';

// The bake-off tool against a fake OpenRouter (fetch replaced at the network edge) that answers generated voiced tones:
// the pitch swings by `swing` semitones three times a second, so the engine's own measure reads about swing / sqrt(2).
const RATE = 24000;
function tone(swing: number, seconds = 3): Buffer {
  const n = RATE * seconds;
  const pcm = Buffer.alloc(n * 2);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    phase += (2 * Math.PI * 140 * 2 ** ((swing * Math.sin(2 * Math.PI * 3 * t)) / 12)) / RATE;
    const env = t % 1.5 > 1.2 ? 0 : 1; // a pause after each 1.2 s of speech
    let v = 0;
    for (let h = 1; h <= 5; h++) v += Math.sin(h * phase) / h;
    pcm.writeInt16LE(Math.round(v * env * 6000), i * 2);
  }
  return pcm;
}
function wav(pcm: Buffer): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

interface Seen {
  model: string;
  voice: string;
  input: string;
  response_format: string;
}
async function withFakeOpenRouter(seen: Seen[], fn: () => Promise<void>): Promise<void> {
  const real = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    assert.equal(input, 'https://openrouter.ai/api/v1/audio/speech');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-key');
    const body = JSON.parse(init?.body as string) as Seen; // the engine sends a JSON string
    seen.push(body);
    const err = (status: number) =>
      Promise.resolve(new Response(`{"error":{"code":${String(status)}}}`, { status }));
    if (body.model === 'fish-audio/s3-pro:free') return err(404); // a free tier that is gone
    if (body.model === 'google/gemini-3.8-flash-tts') {
      // Charon and Aoede are lively, Puck is flat, Kore is refused (a voice the model does not have)
      if (body.voice === 'Kore') return err(400);
      return Promise.resolve(
        new Response(new Uint8Array(wav(tone(body.voice === 'Puck' ? 0 : 8))), {
          headers: { 'content-type': 'audio/wav' },
        }),
      );
    }
    if (body.model === 'microsoft/mai-voice-2.1') {
      // raw PCM, with a cost in a header
      return Promise.resolve(
        new Response(new Uint8Array(tone(8)), {
          headers: {
            'content-type': `audio/pcm;rate=${String(RATE)};channels=1`,
            'x-openrouter-cost': '0.0005',
          },
        }),
      );
    }
    if (body.model === 'elevenlabs/eleven-v4-turbo') {
      return Promise.resolve(
        new Response(new Uint8Array(wav(tone(8))), { headers: { 'content-type': 'audio/wav' } }),
      );
    }
    if (body.model === 'qwen/qwen-audio-3.1-tts-flash') {
      // paid for, but not audio: ffmpeg cannot decode it
      return Promise.resolve(
        new Response('this is not audio', { headers: { 'content-type': 'audio/mpeg' } }),
      );
    }
    return err(500);
  };
  try {
    await fn();
  } finally {
    globalThis.fetch = real;
  }
}

await test('the bake-off measures each voice, skips a vanished model and goes on', async () => {
  const out = await mkdtemp(path.join(tmpdir(), 'bakeoff-'));
  const seen: Seen[] = [];
  const log: string[] = [];
  try {
    await withFakeOpenRouter(seen, async () => {
      const { rows, spent } = await bakeoff({
        key: 'test-key',
        out,
        models: ['gemini-tts', 'fish-s3-free', 'mai', 'eleven-v4-turbo', 'qwen-tts'],
        say: (s) => log.push(s),
      });
      const row = (m: string, v: string): BakeoffRow => {
        const r = rows.find((x) => x.model === m && x.voice === v);
        if (r === undefined) throw new Error(`no row for ${m} ${v}`);
        return r;
      };
      const measured = (m: string, v: string) => {
        const r = row(m, v);
        if (r.status !== 'ok' || !('pass' in r)) throw new Error(`${m} ${v}: ${r.status}`);
        return r;
      };
      // lively and flat voices of one model; the gate is 4 st
      const charon = measured('gemini-tts', 'Charon');
      const puck = measured('gemini-tts', 'Puck');
      assert.equal(charon.pass, true);
      assert.ok((charon.pitch_st_sd ?? 0) >= 4, String(charon.pitch_st_sd));
      assert.equal(puck.pass, false);
      assert.ok((puck.pitch_st_sd ?? 99) < 1);
      assert.equal(row('gemini-tts', 'Kore').status, 'refused: 400');
      assert.ok(charon.words_per_s > 2 && charon.words_per_s < 20, String(charon.words_per_s));
      // no price header: characters x the model's price
      const chars = LINES.reduce((a, l) => a + l.length, 0);
      assert.equal(charon.cost_source, 'chars x price');
      const price = VOICE_MODELS['gemini-tts']?.usdPerChar ?? NaN;
      assert.ok(Math.abs(charon.cost_usd - chars * price) < 1e-6);
      // a 404 model is recorded for each voice and skipped cleanly; the run reached mai after it
      assert.deepEqual(
        rows.filter((r) => r.model === 'fish-s3-free').map((r) => r.status),
        Array(4).fill('refused: 404'),
      );
      // a reported cost wins over the price, and raw PCM answers decode
      const mai = measured('mai', 'ethan');
      assert.equal(mai.cost_source, 'reported');
      assert.ok(Math.abs(mai.cost_usd - 4 * 0.0005) < 1e-9);
      // a clip paid for and then undecodable still counts: its cost is on the row and in the total, and the error is a failure, not a refusal
      const bad = row('qwen-tts', 'brian');
      assert.match(bad.status, /^failed: /);
      const lineOne = (LINES[0] ?? '').length * (VOICE_MODELS['qwen-tts']?.usdPerChar ?? NaN);
      assert.ok('cost_usd' in bad && Math.abs(bad.cost_usd - lineOne) < 1e-6);
      const sum = rows.reduce((a, r) => a + ('cost_usd' in r ? r.cost_usd : 0), 0);
      assert.ok(Math.abs(spent - sum) < 1e-5);
    });
    // the voice id the API got is Microsoft's full id; Gemini was asked for wav (it answers no mp3)
    assert.ok(
      seen.some(
        (s) => s.model === 'microsoft/mai-voice-2.1' && s.voice === 'en-US-Ethan:MAI-Voice-2.1',
      ),
    );
    assert.ok(
      seen
        .filter((s) => s.model === 'google/gemini-3.8-flash-tts')
        .every((s) => s.response_format === 'wav'),
    );
    // eleven lines carry a tone tag from the writer's set, as on a real reel; others get none
    const eleven = seen.filter((s) => s.model === 'elevenlabs/eleven-v4-turbo').slice(0, 4);
    assert.deepEqual(
      eleven.map((s) => /^\[([^\]]+)\] /.exec(s.input)?.[1]),
      ['curious', 'matter-of-fact', 'calm', 'excited'],
    );
    assert.ok(
      seen
        .filter((s) => s.model === 'microsoft/mai-voice-2.1')
        .every((s) => !s.input.startsWith('[')),
    );
    assert.ok(!LINES.some((l) => /\d/.test(l)), 'numbers are spelled as words');
    assert.ok(log.some((l) => /running cost/.test(l)));
    assert.deepEqual(
      (await readdir(path.join(out, 'gemini-tts'))).filter((f) => f.startsWith('Charon')).sort(),
      ['Charon-1.wav', 'Charon-2.wav', 'Charon-3.wav', 'Charon-4.wav'],
    );
    const md = await readFile(path.join(out, 'results.md'), 'utf8');
    assert.match(md, /\| gemini-tts \| Charon \| [\d.]+ \| [\d.]+ \| [\d.]+ \| yes \|/);
    assert.match(md, /\| fish-s3-free \| 0327fdb5da9e4fd782899a8058c8ae2b \| refused: 404 /);
    // the key is in nothing the tool wrote or printed
    const everything = [md, await readFile(path.join(out, 'results.json'), 'utf8'), ...log].join(
      '\n',
    );
    assert.ok(!everything.includes('test-key'));
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

await test('every candidate is a voice model with real voices, and the harness knows each key', () => {
  assert.deepEqual(Object.keys(CANDIDATES), [
    'gemini-tts',
    'mai',
    'eleven-v4-turbo',
    'heygen-paid',
    'fish-drama',
    'qwen-tts',
    'fish-s3-free',
  ]);
  for (const [key, voices] of Object.entries(CANDIDATES)) {
    const family = VOICE_MODELS[key]?.family ?? '';
    assert.equal(voices.length, 4, key);
    for (const v of voices) assert.ok(VOICES[family]?.[v], `${key}: ${v}`);
  }
  assert.deepEqual([...VOICE_MODEL_KEYS].sort(), Object.keys(VOICE_MODELS).sort());
});
