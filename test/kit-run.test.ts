// cutroom-v2 #197: the kit's path through the real engine (engine/asset_reel.mjs), the model a stand-in that answers with the kits a test gives.
// Run 20261216-111150 lost all five places of its sky story to one weak place no shot used. The work folder has everything but the kit.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseLog } from '../src/engine.ts';
import { startFakeMiniMax, type Step } from './fixtures/fake-minimax.ts';
import { openStage } from './fixtures/stage.ts';

const repo = join(import.meta.dirname, '..');
const usage = { input_tokens: 1, output_tokens: 1 };
const PAL = { hero: '#3f46c8', hero2: '#5b7cf0', follow: '#ffc61a', other: '#158a78', strong: '#c8321f', ink: '#1d1a4a', paper: '#fffaf0' }; // prettier-ignore
interface Place {
  name: string;
  description: string;
}
const DAY: Place = { name: 'day_and_sunset', description: 'An outdoor sky over low hills.' };
const AIR: Place = { name: 'air_cutaway', description: 'An atmospheric cross-section, the Sun above.' }; // prettier-ignore
const CLOUDS: Place = { name: 'sunset_clouds', description: 'A warm sunset sky above a low horizon.' }; // prettier-ignore

// a kit whose places are the given code; every other place is the model's own, and so is kit.mark
const OWN = 'h.machine(lt);';
const kitOf = (places: Record<string, string>) => `function makeKit(h) {
  const draw = { ${Object.entries(places).map(([n, code]) => `${n}: (ctx, lt) => { ${code} }`).join(', ')} };
  return { ...h.look(${JSON.stringify(PAL)}), mark: () => 'own', bg: (ctx, lt, name) => { if (draw[name]) draw[name](ctx, lt); else { ${OWN} } } };
}`; // prettier-ignore
const WEAK = "ctx.fillStyle = '#fbe8cf'; ctx.fillRect(0, 0, h.W, h.H);";
const CRASH = 'nothing.here();';
const UNPAINTED = 'h.tiles(0, 1200, lt, { speed: 60 });';

const LINE = 'Light meets the air.';
const dirs: string[] = [];
async function folder(used: Place[], unused: Place[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'cutroom-kit-'));
  dirs.push(dir);
  const work = join(dir, 'reel-work');
  await mkdir(work);
  const plan = {
    title: 'Sky',
    template: 'breakdown-explainer',
    style: { name: 'Ink', description: 'Ink.', palette: PAL, font: 'Nunito', backgrounds: [...used, ...unused] }, // prettier-ignore
    cast: { narrator: { voice: 'narrator', asset: null } },
    assets: [{ id: 'prism', kind: 'prop', description: 'A prism.', w: 800, h: 800, states: [{}], params: [] }], // prettier-ignore
    shots: used.map((b) => ({ background: b.name, uses: ['prism'], idea: 'x', lines: [{ who: 'narrator', text: LINE }] })), // prettier-ignore
  };
  const seed: Record<string, string> = {
    'plan.json': JSON.stringify(plan),
    'reference.txt': 'Light.',
    'asset_prism.js': "function drawAsset(ctx, p, h, kit) { h.ball(0, 0, 272, 'hero'); }",
    'sheet-review.json': '{"rounds":0}',
  };
  for (const [name, text] of Object.entries(seed)) await writeFile(join(work, name), text);
  await writeFile(join(dir, 'empty.env'), '');
  // the one line is voiced already (engine/audio.mjs voiceCacheKey for kokoro), so no speech is made
  const voice = join(dir, 'var', 'cache', 'voice');
  await mkdir(voice, { recursive: true });
  const clip = `${createHash('sha1').update(`kokoro-82m|mp3|bm_george|${LINE}`).digest('hex')}.mp3`;
  const ff = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=2.2', '-ac', '1', '-ar', '48000', join(voice, clip)]); // prettier-ignore
  assert.equal(ff.status, 0, String(ff.stderr));
  return dir;
}

interface Made {
  log: string;
  /** How many times the model was asked for the kit. */
  asked: number;
  kit: string;
  plan: { simple_kit?: string; simple_places?: { name: string; why: string }[] };
}
async function make(dir: string, kits: string[]): Promise<Made> {
  let asked = 0;
  const fake = await startFakeMiniMax((raw): Step => {
    if (!raw.includes('Write makeKit')) return { kind: 'http', status: 400, body: '{}' };
    const craft = raw.includes('reply with just KEEP');
    const text = craft ? 'KEEP' : '```js\n' + (kits[asked++] ?? '') + '\n```';
    return { kind: 'stream', chunks: [text], usage };
  });
  try {
    const child = spawn(
      process.execPath,
      [
        join(repo, 'engine', 'asset_reel.mjs'),
        ...['Why the sky is blue', '--template', 'breakdown-explainer', '--seconds', '75'],
        ...['--rounds', '0', '--out', join(dir, 'reel'), '--voice-model', 'kokoro'],
        ...['--music-source', 'synth', '--until', 'assets'],
      ],
      {
        env: {
          ...process.env,
          CUTROOM_VAR: join(dir, 'var'),
          CUTROOM_ENV_FILE: join(dir, 'empty.env'),
          CUTROOM_MINIMAX_URL: fake.url,
          CUTROOM_LLM_MODEL: '',
          CUTROOM_LLM_PROVIDER: '',
          MINIMAX_API_KEY: 'test-key',
          OPENROUTER_API_KEY: '',
          ELEVENLABS_API_KEY: '',
        },
      },
    );
    let log = '';
    child.stdout.on('data', (d: Buffer) => (log += d.toString()));
    child.stderr.on('data', (d: Buffer) => (log += d.toString()));
    const code = await new Promise<number | null>((resolve) => child.on('close', resolve));
    assert.equal(code, 0, log);
    const work = join(dir, 'reel-work');
    return {
      log,
      asked,
      kit: await readFile(join(work, 'kit.js'), 'utf8'),
      plan: JSON.parse(await readFile(join(work, 'plan.json'), 'utf8')) as Made['plan'],
    };
  } finally {
    await fake.close();
  }
}
const failing = (log: string) => parseLog(log).failingSteps.map((f) => f.step);

// what a saved kit draws at lt 1 in one place, and whether the model's other parts came through
async function drawn(kit: string, name: string): Promise<{ picture: string; mark: string | null }> {
  const stage = await openStage();
  try {
    return (await stage.page.evaluate(`(() => { window.useInk(); const kit = compileKit(${JSON.stringify(kit)})(HK); ctx.reset(); kit.bg(ctx, 1, ${JSON.stringify(name)});
      return { picture: grab(108, 192).toDataURL(), mark: kit.mark ? kit.mark() : null }; })()`)) as { picture: string; mark: string | null }; // prettier-ignore
  } finally {
    await stage.close();
  }
}

await test('a weak place no shot uses costs no retry and changes nothing (the sky Reel of run 20261216-111150)', async () => {
  const dir = await folder([DAY, AIR], [CLOUDS]);
  const kit = kitOf({ sunset_clouds: WEAK });
  const run = await make(dir, [kit, 'never asked']);
  assert.equal(run.asked, 1, run.log);
  assert.equal(run.kit.trim(), kit);
  assert.deepEqual([run.plan.simple_kit, run.plan.simple_places], [undefined, undefined]);
  assert.deepEqual(failing(run.log), []);
});

await test('a place no shot uses that crashes costs no retry, and is made by code, since a shot may still name it', async () => {
  const dir = await folder([DAY, AIR], [CLOUDS]);
  const kit = kitOf({ sunset_clouds: CRASH });
  const run = await make(dir, [kit, 'never asked']);
  assert.equal(run.asked, 1, run.log);
  assert.deepEqual(run.plan.simple_places?.map((p) => p.name), ['sunset_clouds']); // prettier-ignore
  assert.match(run.plan.simple_places[0]?.why ?? '', /crashed/);
  assert.match(
    run.log,
    /kit: place "sunset_clouds" made by code \(background "sunset_clouds" crashed/,
  );
  assert.deepEqual(failing(run.log), []);
  const own = await drawn(kit, 'air_cutaway');
  assert.deepEqual(await drawn(run.kit, 'air_cutaway'), { ...own, mark: 'own' });
  assert.notEqual((await drawn(run.kit, 'sunset_clouds')).picture, own.picture);
});

await test('a weak place a shot uses, refused twice, is drawn once more on its own; the rest of the kit stays the model’s (#201)', async () => {
  const dir = await folder([DAY, AIR], [CLOUDS]);
  const run = await make(dir, [kitOf({ air_cutaway: WEAK, day_and_sunset: WEAK }), kitOf({ air_cutaway: WEAK }), kitOf({})]); // prettier-ignore
  assert.equal(run.asked, 3);
  assert.match(run.log, /kit: air_cutaway drawn again, passes now/);
  assert.deepEqual(await drawn(run.kit, 'air_cutaway'), await drawn(kitOf({}), 'air_cutaway'));
  assert.deepEqual([run.plan.simple_kit, run.plan.simple_places], [undefined, undefined]);
  assert.deepEqual(failing(run.log), []);
});

await test('a crashed place stays made by code when a weak one is drawn once more, as simple_places says (#201)', async () => {
  const dir = await folder([DAY, AIR], [CLOUDS]);
  const bad = kitOf({ air_cutaway: WEAK, day_and_sunset: CRASH });
  const run = await make(dir, [bad, bad, kitOf({})]);
  assert.deepEqual(run.plan.simple_places?.map((p) => p.name), ['day_and_sunset']); // prettier-ignore
  const [made, own] = [await drawn(run.kit, 'day_and_sunset'), await drawn(kitOf({}), 'day_and_sunset')]; // prettier-ignore
  assert.notEqual(made.picture, own.picture);
  assert.deepEqual(failing(run.log), []);
});

await test('a weak place that stays weak when drawn once more is made by code, so it cannot keep every later cut from approval (#201)', async () => {
  const dir = await folder([DAY, AIR], [CLOUDS]);
  const kit = kitOf({ air_cutaway: WEAK });
  const run = await make(dir, [kit, kit, kit]);
  assert.equal(run.asked, 3);
  assert.match(run.log, /kit: air_cutaway drawn again, no better/);
  assert.deepEqual(run.plan.simple_places?.map((p) => p.name), ['air_cutaway']); // prettier-ignore
  assert.equal(run.plan.simple_kit, undefined);
  assert.deepEqual(failing(run.log), []);
  assert.deepEqual(await drawn(run.kit, 'day_and_sunset'), await drawn(kit, 'day_and_sunset'));
});

await test('a used place that crashes or leaves the frame unpainted is the only one made by code; a resume has the same kit', async () => {
  const dir = await folder([DAY, AIR], [CLOUDS]);
  const bad = kitOf({ air_cutaway: CRASH, day_and_sunset: UNPAINTED });
  const run = await make(dir, [bad, bad]);
  assert.equal(run.asked, 2);
  assert.deepEqual(run.plan.simple_places?.map((p) => p.name), ['air_cutaway', 'day_and_sunset']); // prettier-ignore
  assert.equal(run.plan.simple_kit, undefined);
  assert.doesNotMatch(run.kit, /h\.(?:rooms|channel|fibres)\(/, 'no body in a story about the sky');
  assert.deepEqual(failing(run.log), [], 'with the two places made by code every check passes');
  assert.deepEqual(await drawn(run.kit, 'sunset_clouds'), await drawn(bad, 'sunset_clouds'));
  const again = await make(dir, []);
  assert.equal(again.asked, 0);
  assert.match(again.log, /kit: restored from checkpoint/);
  assert.deepEqual([again.kit, again.plan.simple_places], [run.kit, run.plan.simple_places]);
  // the kit made anew (its checkpoint deleted): what was said of the old one goes
  await rm(join(dir, 'reel-work', 'kit.js'));
  const fresh = await make(dir, [kitOf({})]);
  assert.equal(fresh.plan.simple_places, undefined);
});

await test('the try with fewer places lost is the one kept', async () => {
  const dir = await folder([DAY, AIR], [CLOUDS]);
  const run = await make(dir, [kitOf({ air_cutaway: WEAK }), kitOf({ air_cutaway: CRASH }), kitOf({})]); // prettier-ignore
  assert.match(run.log, /kit: the model's try 1 runs and is kept/);
  assert.match(run.log, /kit: air_cutaway drawn again/, 'the weak try is the one that goes on');
});

await test('no try runs: the whole kit is made by code, and it says so', async () => {
  const dir = await folder([DAY, AIR], [CLOUDS]);
  const run = await make(dir, ['function makeKit(h) { return {{ }', 'function makeKit(h) { return {}; }']); // prettier-ignore
  assert.equal(run.asked, 2);
  assert.match(run.plan.simple_kit ?? '', /makeKit must return.*; places made by code: day_and_sunset, air_cutaway, sunset_clouds/); // prettier-ignore
  assert.equal(run.plan.simple_places, undefined);
  assert.doesNotMatch(run.kit, /h\.(?:rooms|channel|fibres|tiles)\(/);
  assert.deepEqual(failing(run.log), []);
});

for (const d of dirs) await rm(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
