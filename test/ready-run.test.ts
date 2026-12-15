// cutroom-v2 #183: the ready drawings through the real engine (engine/asset_reel.mjs), the model a stand-in that answers by what is asked.
// A plan with a matching thing (haemoglobin, red_cell) and a matching place (lungs): no asset call for them, the shot request names the
// library's params and not the plan's, a review note on them is refused and the notes round finishes, a resume from the work folder still
// uses the ready drawing, and a kit that draws its own version of the place passes with the library place on screen.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { startFakeMiniMax, type Step } from './fixtures/fake-minimax.ts';
import { body, openStage } from './fixtures/stage.ts';

const repo = join(import.meta.dirname, '..');
const read = async (u: string) => readFile(new URL(u, import.meta.url), 'utf8');
const RECORDED = JSON.parse(await read('./fixtures/chart-run/script.json')) as {
  shots: { lines: { text: string }[] }[];
};
const SCRIPT = JSON.stringify({ ...RECORDED, wps: 2.05, voice_model: 'hexgrad/kokoro-82m' });
const clipName = (text: string) =>
  `${createHash('sha1').update(`kokoro-82m|mp3|bm_george|${text}`).digest('hex')}.mp3`;
const PLAN = JSON.parse(await read('./fixtures/chart-run/plan.json')) as {
  shots: { chart?: unknown }[];
};
const usage = { input_tokens: 1, output_tokens: 1 };
const reply = (text: string): Step => ({ kind: 'stream', chunks: [text], usage });
const json = (o: object) => reply(JSON.stringify(o));

const PAL = { hero: '#3f46c8', hero2: '#5b7cf0', follow: '#ffc61a', other: '#158a78', strong: '#c8321f', ink: '#1d1a4a', paper: '#fffaf0' }; // prettier-ignore
// the model's own kit: for "lungs" it draws a brick wall (what run 20261215 showed); the library place must take its place
const BRICK = '#ffb7a8';
export const MODEL_KIT = `function makeKit(h) {
  const look = h.look(${JSON.stringify(PAL)});
  const bg = (ctx, lt, name) => {
    if (name === 'lungs') h.tiles(0, 1920, lt, { colours: ['${BRICK}', '${BRICK}'], w: 200, h: 150, speed: 60 });
    else { h.rooms(0, 640, lt); h.channel(640, 1440, lt, { fill: '#fbc5ba' }); h.fibres(1440, 1920, lt); }
  };
  return { ...look, bg };
}`;
const SHOT =
  "function draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt, 'leg_muscle'); h.chart(60, 330, 960, 560, lt - 0.1); h.asset('haemoglobin', 540, 1150, 0.7, { seats: 4, loose: 1 }); }"; // prettier-ignore
const OLD_SHOT = 'function draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt, "lungs"); }';

interface Run {
  code: number | null;
  log: string;
  requests: string[];
}
const askedFor = (raw: string, marker: string) => raw.includes(marker);
async function engine(dir: string, args: string[], until: string, refuse = ''): Promise<Run> {
  const fake = await startFakeMiniMax((raw) => {
    if (refuse && raw.includes(refuse)) return { kind: 'http', status: 500, body: '{}' }; // a call that must not happen
    if (askedFor(raw, 'Write makeKit')) return reply('```js\n' + MODEL_KIT + '\n```');
    if (askedFor(raw, 'Sprite sheet of every asset')) return json({ fixes: { haemoglobin: 'make it bigger', red_cell: 'redraw it' }, summary: 'x' }); // prettier-ignore
    if (askedFor(raw, 'SENTENCES ABOUT THE CHART')) return json({ checks: [] });
    if (askedFor(raw, 'Write draw.')) return reply('```js\n' + SHOT + '\n```');
    return json({
      ...PLAN,
      shots: PLAN.shots.map((s, i) => ({ ...s, chart: i === 8 ? s.chart : undefined })),
    });
  });
  try {
    const child = spawn(
      process.execPath,
      [
        join(repo, 'engine', 'asset_reel.mjs'),
        ...['Where does haemoglobin drop oxygen', '--template', 'breakdown-explainer'],
        ...['--seconds', '75', '--rounds', '0', '--out', join(dir, 'reel')],
        ...['--voice-model', 'kokoro', '--music-source', 'synth', '--until', until],
        ...args,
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
    return { code, log, requests: fake.requests.map((r) => r.raw) };
  } finally {
    await fake.close();
  }
}

const dir = await mkdtemp(join(tmpdir(), 'cutroom-ready-'));
const work = join(dir, 'reel-work');
await mkdir(work);
// the plan step is the stand-in's; the places the plan names that are not matched keep their saved drawings, and every line has a voice
for (const id of ['lungs_place', 'leg_muscle_place']) await writeFile(join(work, `asset_${id}.js`), body(id, '#c8321f').code); // prettier-ignore
await writeFile(join(work, 'script.json'), SCRIPT);
await writeFile(join(work, 'reference.txt'), 'Haemoglobin carries oxygen.');
await writeFile(join(dir, 'empty.env'), '');
const voice = join(dir, 'var', 'cache', 'voice');
await mkdir(voice, { recursive: true });
const tone = join(dir, 'tone.mp3');
const ff = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=2.2', '-ac', '1', '-ar', '48000', tone]); // prettier-ignore
assert.equal(ff.status, 0, String(ff.stderr));
for (const t of RECORDED.shots.flatMap((x) => x.lines.map((l) => l.text))) await copyFile(tone, join(voice, clipName(t))); // prettier-ignore

const drawn = (r: Run, id: string) => r.requests.filter((q) => q.includes('The asset to draw') && q.includes(`\\"id\\": \\"${id}\\"`)); // prettier-ignore
let first: Run;
await test('a matching thing and place: no asset call for them, the sheet review cannot redraw them, a kit that draws its own place is accepted', async () => {
  first = await engine(dir, [], 'assets');
  assert.equal(first.code, 0, first.log);
  for (const id of ['haemoglobin', 'red_cell']) {
    assert.equal(drawn(first, id).length, 0, `${id} was drawn by the model`);
    assert.match(first.log, new RegExp(`asset ${id}: ready drawing`));
    assert.match(first.log, new RegExp(`asset ${id}: ready drawing "[a-z_]+", the sheet review note is not applied`)); // prettier-ignore
  }
  assert.match(first.log, /background lungs: ready place "lungs"/);
  // the sheet reviewer is told which assets are ready-made, so it spends no note on them
  const sheet = first.requests.find((q) => q.includes('Sprite sheet of every asset')) ?? '';
  assert.match(sheet, /haemoglobin[^\n]*READY-MADE/);
  assert.match(sheet, /red_cell[^\n]*READY-MADE/);
  assert.doesNotMatch(sheet, /lungs_place[^\n]*READY-MADE/);
  assert.match(first.log, /kit attempt 1: valid/);
  await assert.rejects(
    readFile(join(work, 'asset_haemoglobin.js')),
    'no drawing is saved for a ready one',
  );
  await readFile(join(work, 'kit.js'), 'utf8');
});

await test("a shot request lists the library params, never the plan's own, and a director note on a ready asset is refused with its log line", async () => {
  for (let i = 1; i <= 10; i++) await writeFile(join(work, `shot_${String(i)}.js`), OLD_SHOT);
  await writeFile(join(work, 'shot_9.js'), SHOT);
  await writeFile(join(dir, 'notes-2.json'), JSON.stringify({ assets: { haemoglobin: 'make the lobes bigger' }, shots: { '2': 'move the tag' } })); // prettier-ignore
  const run = await engine(
    dir,
    ['--apply-notes', join(dir, 'notes-2.json'), '--cut', '2'],
    'notes',
    'The asset to draw',
  );
  assert.equal(run.code, 0, run.log);
  assert.match(
    run.log,
    /asset haemoglobin: ready drawing "haemoglobin", the director note is not applied/,
  );
  assert.match(run.log, /stopped after the notes were applied/);
  const shot = run.requests.find((q) => q.includes('Write draw.')) ?? '';
  assert.match(shot, /\\"name\\":\\"seats\\"/);
  assert.doesNotMatch(shot, /\\"name\\":\\"loose\\"/);
  assert.doesNotMatch(shot, /slots_filled/);
  assert.doesNotMatch(shot, /\\"name\\":\\"open\\"/);
});

await test('a resume from the work folder uses the ready drawing, not a saved model drawing', async () => {
  await writeFile(join(work, 'asset_haemoglobin.js'), body('haemoglobin', '#3f46c8').code);
  const run = await engine(dir, [], 'stills', 'The asset to draw');
  assert.equal(run.code, 0, run.log);
  await readFile(join(dir, 'reel-stills', 'shot-09.jpg')); // the render path drew it
  assert.match(run.log, /asset haemoglobin: a saved drawing is not used, the ready drawing is/);
  assert.equal(drawn(run, 'haemoglobin').length, 0);
});

await test('the match is saved as ready.json; a folder that has shots uses only what it lists, or nothing when it is missing', async () => {
  const saved = JSON.parse(await readFile(join(work, 'ready.json'), 'utf8')) as {
    things: Record<string, string>;
    places: Record<string, string>;
  };
  assert.deepEqual(saved.things, { haemoglobin: 'haemoglobin', red_cell: 'red_blood_cell' });
  assert.equal(saved.places['lungs'], 'lungs');
  await writeFile(join(work, 'asset_red_cell.js'), body('red_cell', '#c8321f').code);
  // the shots were written when only haemoglobin was ready: the red cell and the lungs place stay the model's
  await writeFile(join(work, 'ready.json'), JSON.stringify({ things: { haemoglobin: 'haemoglobin' }, places: {} })); // prettier-ignore
  const part = await engine(dir, [], 'assets', 'The asset to draw');
  assert.equal(part.code, 0, part.log);
  assert.match(part.log, /only the ready drawings saved in ready\.json are used/);
  assert.match(part.log, /asset haemoglobin: ready drawing "haemoglobin"/);
  assert.doesNotMatch(part.log, /asset red_cell: ready drawing/);
  assert.doesNotMatch(part.log, /background lungs: ready place/);
  // a folder from before ready.json existed: nothing is ready in it
  await rm(join(work, 'ready.json'));
  const none = await engine(dir, [], 'assets', 'The asset to draw');
  assert.equal(none.code, 0, none.log);
  assert.match(none.log, /before ready\.json was saved, so no ready drawing is used/);
  assert.doesNotMatch(none.log, /ready drawing "|ready place "/);
  await assert.rejects(readFile(join(work, 'ready.json')), 'an old folder is not given a match');
});

await test('the kit that drew its own lungs: the library place is on screen and the kit still passes', async () => {
  const stage = await openStage();
  try {
    await stage.page.evaluate('window.useInk()');
    await stage.page.evaluate(`window.useReady({ places: { lungs: 'lungs' } })`);
    const verdict = (await stage.page.evaluate(
      `window.validateKit(${JSON.stringify(MODEL_KIT)}, { palette: ${JSON.stringify(PAL)}, backgrounds: [{ name: 'lungs' }] }, { bgDetail: 4 })`,
    )) as { ok: boolean; errors: string[] };
    assert.deepEqual(verdict.errors, []);
    const rgb = await stage.page.evaluate(`(() => { ctx.reset(); KIT.bg(ctx, 1, 'lungs'); const d = ctx.getImageData(40, 40, 1, 1).data; return [d[0], d[1], d[2]]; })()`); // prettier-ignore
    assert.notDeepEqual(rgb, [0xff, 0xb7, 0xa8], 'the brick wall of the model is still on screen');
  } finally {
    await stage.close();
  }
});

await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
