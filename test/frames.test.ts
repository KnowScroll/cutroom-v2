import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import {
  captionBand,
  frameGates,
  frameSetup,
  gateSettings,
  measureFrames,
  type CaptionBand,
} from '../src/gates/frames.ts';
import type { Gate } from '../src/record.ts';

const CUTROOM_BAND: CaptionBand = { top: 1090, bottom: 1340 };

async function scratch(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'cutroom-frames-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

// A small lavfi video (270x480, 10 fps, lossless) so the frames are exactly what the graph draws.
async function video(t: TestContext, graph: string): Promise<string> {
  const out = join(await scratch(t), 'video.mkv');
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', graph, '-c:v', 'ffv1', out], {
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  return out;
}

const grid = (seconds: number, size = '270x480'): string =>
  `color=c=gray:s=${size}:r=10:d=${String(seconds)},drawgrid=w=8:h=8:t=2:c=white`;

function gate(gates: readonly Gate[], name: string): Gate {
  const g = gates.find((x) => x.name === name);
  assert.ok(g, `no ${name} gate`);
  return g;
}

await test('a solid colour fails blank, flat and frame0; with no gate lines every gate is block', async (t) => {
  const path = await video(t, 'color=c=0x2a6f97:s=270x480:r=10:d=3');
  const m = await measureFrames(path, CUTROOM_BAND);
  const gates = frameGates(m);
  assert.deepEqual(
    gates.map((g) => g.name),
    ['same_view', 'frame0', 'blank', 'balance', 'flat', 'static_band', 'alive', 'black_area'],
  );
  // black_area blocks only for a light look: information for a template without a light field
  assert.ok(gates.every((g) => g.mode === (g.name === 'black_area' ? 'info' : 'block')));
  assert.deepEqual(
    gates.map((g) => g.threshold),
    [
      '<= 14 s',
      '>= 0.05',
      'none',
      'lower half >= 0.33, centre 0.42-0.62',
      '<= 0.60',
      '<= 14 s',
      'gap <= 3 s, still <= 0.20',
      'pure black over 0.05 of the frame in <= 2 samples',
    ],
  );
  assert.deepEqual(m.blankAt, [0, 1, 2]);
  assert.equal(gate(gates, 'blank').pass, false);
  assert.equal(gate(gates, 'flat').pass, false);
  assert.equal(gate(gates, 'flat').value, 1);
  assert.equal(gate(gates, 'frame0').pass, false);
  assert.equal(gate(gates, 'frame0').value, 0);
});

await test('a moving test pattern passes alive', async (t) => {
  const m = await measureFrames(await video(t, 'testsrc=s=270x480:r=10:d=5'), CUTROOM_BAND);
  const gates = frameGates(m);
  assert.equal(gate(gates, 'alive').pass, true);
  assert.deepEqual(m.alive.stillStretches, []);
  assert.equal(gate(gates, 'frame0').pass, true);
  assert.equal(gate(gates, 'blank').pass, true);
});

await test('a static top band over moving content fails static_band', async (t) => {
  const graph = `testsrc=s=270x480:r=10:d=16[bg];${grid(16, '270x140')}[top];[bg][top]overlay=0:0`;
  const m = await measureFrames(await video(t, graph), CUTROOM_BAND);
  assert.deepEqual(m.staticBand.top, { seconds: 16, fromS: 0 });
  assert.ok(m.staticBand.bottom.seconds <= 14);
  const band = gate(frameGates(m), 'static_band');
  assert.equal(band.pass, false);
  assert.equal(band.value, 16);
  assert.equal(gate(frameGates(m), 'alive').pass, true);
});

await test('a 20 s still fails same_view', async (t) => {
  const m = await measureFrames(await video(t, grid(20)), CUTROOM_BAND);
  assert.deepEqual(m.sameViewRuns, [[0, 20]]);
  const same = gate(frameGates(m), 'same_view');
  assert.equal(same.pass, false);
  assert.equal(same.value, 20);
});

await test('the caption band is left out of the picture', async (t) => {
  // A still grid whose only motion is a box flashing inside cutroom's caption band (y 1104-1328).
  const path = await video(
    t,
    `${grid(5)},drawbox=x=0:y=276:w=270:h=56:c=black:t=fill:enable='mod(n,2)'`,
  );
  const inBand = frameGates(await measureFrames(path, CUTROOM_BAND));
  assert.equal(gate(inBand, 'alive').pass, false);
  const elsewhere = frameGates(await measureFrames(path, { top: 300, bottom: 420 }));
  assert.equal(gate(elsewhere, 'alive').pass, true);
});

// testsrc with frames `from`-`to` painted over in one flat colour. At 10 fps the 1 s sample i is
// source frame 10i + 4 (t = i + 0.4 s).
const blankFrames = (from: number, to: number): string =>
  `testsrc=s=270x480:r=10:d=4,drawbox=x=0:y=0:w=iw:h=ih:c=black:t=fill:enable='between(n,${String(from)},${String(to)})'`;

await test("a blank sample in the engine's cut transition at a shot start is not blank", async (t) => {
  const path = await video(t, blankFrames(14, 15));
  const shots = {
    fps: 10,
    shots: [
      { start: 0, dur: 1.35 },
      { start: 1.35, dur: 2.65 },
    ],
  };
  const m = await measureFrames(path, CUTROOM_BAND, shots);
  assert.deepEqual(m.blankAt, []);
  assert.deepEqual(m.blankInTransition, [1]);
  assert.equal(gate(frameGates(m), 'blank').pass, true);
  // without the shots, frame_audit.py's measure counts it
  const plain = await measureFrames(path, CUTROOM_BAND);
  assert.deepEqual(plain.blankAt, [1]);
  assert.equal(gate(frameGates(plain), 'blank').pass, false);
});

await test('a blank lasting a whole shot fails blank', async (t) => {
  const path = await video(t, blankFrames(14, 25));
  const shots = {
    fps: 10,
    shots: [
      { start: 0, dur: 1.35 },
      { start: 1.35, dur: 1.25 },
      { start: 2.6, dur: 1.4 },
    ],
  };
  const m = await measureFrames(path, CUTROOM_BAND, shots);
  assert.deepEqual(m.blankInTransition, [1]);
  assert.deepEqual(m.blankAt, [2]);
  assert.equal(gate(frameGates(m), 'blank').pass, false);
});

await test('gate lines set a frame gate off, info or to another threshold', async (t) => {
  const m = await measureFrames(
    await video(t, 'color=c=0x2a6f97:s=270x480:r=10:d=3'),
    CUTROOM_BAND,
  );
  const settings = gateSettings(
    [
      'captions: words',
      'gate blank: off',
      '- gate flat: INFO',
      'gate frame0: 0',
      'gate alive: gap <= 5 s, still <= 1',
      'gate balance: 0, 0-1',
    ].join('\n'),
  );
  const gates = frameGates(m, settings);
  assert.equal(
    gates.find((g) => g.name === 'blank'),
    undefined,
  );
  const by = (n: string) => gate(gates, n);
  assert.deepEqual(
    [by('flat').mode, by('flat').pass, by('flat').threshold],
    ['info', false, '<= 0.60'],
  );
  assert.deepEqual(
    [by('frame0').mode, by('frame0').pass, by('frame0').threshold],
    ['block', true, '>= 0'],
  );
  assert.deepEqual(
    [by('alive').mode, by('alive').pass, by('alive').threshold],
    ['block', true, 'gap <= 5 s, still <= 1.00'],
  );
  assert.equal(by('balance').pass, true);
  assert.deepEqual([by('same_view').mode, by('same_view').threshold], ['block', '<= 14 s']);
});

await test('a malformed, unknown or repeated gate line is an error', () => {
  assert.throws(() => gateSettings('gate format: info'), /no frame gate "format"/);
  assert.throws(() => gateSettings('gate alive: 5'), /gate alive takes off, info or 2 number/);
  assert.throws(() => gateSettings('gate flat'), /not "gate <name>: off \| info \| <threshold>"/);
  assert.throws(
    () => gateSettings('gate flat: info\ngate flat: off'),
    /a second line for gate flat/,
  );
  assert.deepEqual(gateSettings('captions: words\nshots: 6-8'), {});
});

await test("a template's captions check gives its caption band", () => {
  const tpl = (checks: string) =>
    `# t\n\n## about\nA.\n\n## checks\n${checks}\n\n## director\n- x\n`;
  assert.deepEqual(frameSetup(tpl('captions: select\ngate alive: info')), {
    captions: 'select',
    band: { top: 300, bottom: 430 },
    settings: { alive: { mode: 'info' } },
    light: false,
  });
  assert.deepEqual(frameSetup(tpl('shots: 7-8')).band, captionBand(''));
  assert.deepEqual(captionBand(''), { top: 1460, bottom: 1770 });
  // an unknown style draws the engine's default panel too
  assert.deepEqual(captionBand('Select'), captionBand(''));
  assert.deepEqual(frameSetup('# t\n\n## about\nA.\n'), {
    captions: '',
    band: captionBand(''),
    settings: {},
    light: false,
  });
});

await test("every original template's checks give a frame setup", async () => {
  const dir = join(import.meta.dirname, '..', 'templates');
  const names = (await readdir(dir)).filter((f) => f.endsWith('.md') && f !== '_base.md');
  assert.ok(names.length > 0);
  for (const name of names) {
    const setup = frameSetup(await readFile(join(dir, name), 'utf8'));
    assert.ok(setup.band.top < setup.band.bottom, name);
  }
});

await test('a bad caption band or an unreadable video is an error', async (t) => {
  const missing = join(await scratch(t), 'none.mkv');
  await assert.rejects(measureFrames(missing, { top: 1340, bottom: 1090 }), RangeError);
  await assert.rejects(measureFrames(missing, CUTROOM_BAND), /ffmpeg exited/);
});

// #156: a place nothing painted showed the stage's black over a quarter of the frame in four cuts, and no gate said so
const LIGHT = 'color=c=0xf3ead6:s=270x480:r=10:d=6';
const BLACK_QUARTER = `${LIGHT},drawbox=x=0:y=360:w=270:h=120:color=black:t=fill`;

await test('a large black area fails black_area for a light look and is information for the others', async (t) => {
  const m = await measureFrames(await video(t, BLACK_QUARTER), CUTROOM_BAND);
  assert.equal(m.blackShare.length, 6);
  const light = gate(frameGates(m, {}, true), 'black_area');
  assert.deepEqual(
    [light.mode, light.pass, light.value],
    ['block', false, { samples: 6, largest: 0.25 }],
  );
  assert.equal(light.threshold, 'pure black over 0.05 of the frame in <= 2 samples');
  const other = gate(frameGates(m, {}, false), 'black_area');
  assert.deepEqual([other.mode, other.pass], ['info', false]);
});

await test('dark fields, night scenes, small black things and a black seam do not trip black_area', async (t) => {
  for (const graph of [
    'color=c=0x0b1030:s=270x480:r=10:d=6', // a dark navy field
    `color=c=0x05080f:s=270x480:r=10:d=6,drawgrid=w=30:h=30:t=1:c=0x20304a`, // a night scene
    `${LIGHT},drawbox=x=100:y=100:w=30:h=30:color=black:t=fill`, // one small black thing (1%)
    `${LIGHT},drawbox=x=0:y=200:w=270:h=3:color=black:t=fill`, // a hairline seam
  ]) {
    const m = await measureFrames(await video(t, graph), CUTROOM_BAND);
    const g = gate(frameGates(m, {}, true), 'black_area');
    assert.deepEqual([g.mode, g.pass], ['block', true], graph);
  }
});

await test("a template's light field makes black_area block, and its gate line still wins", async (t) => {
  const tpl = (checks: string) =>
    `# t\n\n## about\nA.\n\n## checks\n${checks}\n\n## director\n- x\n`;
  assert.equal(frameSetup(tpl('field: #f3ead6')).light, true);
  assert.equal(frameSetup(tpl('field: #fff')).light, true);
  assert.equal(frameSetup(tpl('field: #0b1030')).light, false);
  assert.equal(frameSetup(tpl('captions: words')).light, false);
  const m = await measureFrames(await video(t, BLACK_QUARTER), CUTROOM_BAND);
  const names = (s: string) => frameGates(m, gateSettings(s), true).map((g) => g.name);
  assert.ok(!names('gate black_area: off').includes('black_area'));
  assert.equal(
    gate(frameGates(m, gateSettings('gate black_area: info'), true), 'black_area').mode,
    'info',
  );
  const loose = gate(frameGates(m, gateSettings('gate black_area: 0.3, 0'), true), 'black_area');
  assert.deepEqual([loose.mode, loose.pass], ['block', true]);
  assert.throws(
    () => gateSettings('gate black_area: 0.3'),
    /gate black_area takes off, info or 2 number/,
  );
});

await test('the black limit is luma 3: 2 of 255 is black, 3 is not', async (t) => {
  const share = async (c: string) =>
    (await measureFrames(await video(t, `color=c=${c}:s=270x480:r=10:d=6`), CUTROOM_BAND))
      .blackShare;
  assert.ok((await share('0x000000')).every((x) => x === 1));
  assert.ok((await share('0x020202')).every((x) => x === 1));
  assert.ok((await share('0x030303')).every((x) => x === 0));
  assert.ok((await share('0x0b1030')).every((x) => x === 0));
});
