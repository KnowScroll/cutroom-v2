import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { body, KIT } from './fixtures/stage.ts';

// The replay tool (engine/replay.mjs, #157): a recorded run goes through the engine's own checks with no model call, two checkouts
// compare, and the prompt snapshot builds every template's requests. The run here is small and made in a temp folder, so CI needs none.
const repo = path.join(import.meta.dirname, '..');
const tool = path.join(repo, 'engine', 'replay.mjs');
const work = mkdtempSync(path.join(tmpdir(), 'cutroom-replay-'));

interface Done {
  status: number | null;
  out: string;
}
const node = (args: string[], env: Record<string, string> = {}): Done => {
  const r = spawnSync(process.execPath, [tool, ...args], {
    encoding: 'utf8',
    env: { ...process.env, CUTROOM_REPLAY_RUNS: '', ...env },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};

const sun = body('sun', '#ffcf4d');
const earth = body('earth', '#3a7bd5');
const GOOD = `function draw(ctx, lt, sh, h, kit) {
  kit.bg(ctx, lt);
  h.asset('sun', 540, 1790 - 60 * lt / sh.dur, 763 / 272);
  h.asset('earth', 473, 840, 7 / 272);
}`;
// a solid rectangle over the whole frame: the stage's cover check refuses it
const BROKEN = `function draw(ctx, lt, sh, h, kit) {
  kit.bg(ctx, lt);
  ctx.fillStyle = '#334455'; ctx.fillRect(0, 0, h.W, h.H);
  h.asset('sun', 540, 900, 300 / 272);
}`;

const shot = (text: string, start: number) => ({
  beat: 'hook',
  idea: 'the Sun fills the bottom, Earth a dot above it',
  uses: ['sun', 'earth'],
  background: 'space',
  lines: [{ who: 'narrator', text }],
  carry: [],
  start,
});
const line = (text: string, start: number, end: number) => ({ who: 'narrator', text, start, end });

// a harness-style run folder: reel-work/ and reel-v1/ with the plan as rendered and its timeline
function makeRun(name: string, shots: string[]): string {
  const dir = path.join(work, name);
  mkdirSync(path.join(dir, 'reel-work'), { recursive: true });
  mkdirSync(path.join(dir, 'reel-v1'), { recursive: true });
  const texts = ['The Sun is huge.', 'Earth is a dot beside it.'];
  const plan = {
    brief: 'How big is the Sun?',
    seconds: 8,
    title: 'Sun',
    template: 'kurzgesagt',
    music: {},
    story: { facts: [] },
    subject: { name: 'Sun', asset: 'sun' },
    style: {
      name: 'x',
      description: 'x',
      palette: { bg: '#141a3a' },
      backgrounds: [{ name: 'space' }],
    },
    cast: { narrator: { voice: 'x' } },
    kit: KIT,
    assets: [sun, earth].map((a) => ({
      ...a,
      kind: 'prop',
      description: `the ${a.id}`,
      params: [],
    })),
    shots: shots.map((code, i) => ({ ...shot(texts[i] ?? '', i * 4), code })),
  };
  const timeline = {
    total: 8,
    shots: shots.map((_, i) => ({
      start: i * 4,
      dur: 4,
      background: 'space',
      lines: [line(texts[i] ?? '', 0.3, 3.4)],
    })),
  };
  writeFileSync(path.join(dir, 'reel-v1', 'plan.json'), JSON.stringify(plan));
  writeFileSync(path.join(dir, 'reel-v1', 'timeline.json'), JSON.stringify(timeline));
  writeFileSync(
    path.join(dir, 'reel-work', 'plan.json'),
    JSON.stringify({ ...plan, kit: undefined }),
  );
  return dir;
}

function hashes(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else
        out[path.relative(dir, f)] =
          `${String(statSync(f).size)}:${createHash('sha256').update(readFileSync(f)).digest('hex')}`;
    }
  };
  walk(dir);
  return out;
}

const at = <T>(rec: Record<string, T>, key: string): T | undefined =>
  key in rec ? rec[key] : undefined;

interface Verdict {
  runs: {
    run: string;
    status: string;
    kit: { ok: boolean };
    shots: Record<string, { ok: boolean; errors: string[] }>;
  }[];
}
const verdict = (file: string): Verdict => JSON.parse(readFileSync(file, 'utf8')) as Verdict;
const fileOf = (out: string): string => {
  const m = /wrote (.+)$/m.exec(out);
  assert.ok(m?.[1], out);
  return m[1].trim();
};

const good = makeRun('good', [GOOD, GOOD]);
const broken = makeRun('broken', [GOOD, BROKEN]);

await test('a recorded run is replayed through the stage checks, and a run folder is only read', () => {
  const before = hashes(good);
  const r = node(['run', '--out', path.join(work, 'out-good'), good]);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(hashes(good), before);
  const v = verdict(fileOf(r.out));
  const run = v.runs.at(0);
  assert.equal(run?.status, 'replayed');
  assert.equal(run.kit.ok, true);
  assert.deepEqual(
    Object.values(run.shots).map((s) => s.ok),
    [true, true],
    r.out,
  );
});

await test('a deliberately broken shot is caught, and the comparison names it', () => {
  const a = fileOf(node(['run', '--out', path.join(work, 'out-a'), good]).out);
  const r = node(['run', '--out', path.join(work, 'out-b'), broken]);
  const v = verdict(fileOf(r.out));
  const second = at(v.runs.at(0)?.shots ?? {}, '2');
  assert.equal(second?.ok, false);
  assert.match(second.errors.join('\n'), /solid rectangle/);
  // the two runs have different names, so give the broken one the good one's name in a copy: same run, two checkouts
  const copy = path.join(work, 'copy');
  mkdirSync(copy);
  cpSync(broken, path.join(copy, 'good'), { recursive: true });
  const b = fileOf(node(['run', '--out', path.join(work, 'out-c'), path.join(copy, 'good')]).out);
  const c = node(['compare', a, b]);
  assert.equal(c.status, 1, c.out);
  assert.match(c.out, /REGRESSION kurzgesagt \/ good \/ shot 2: passed, now fails/);
  assert.match(c.out, /solid rectangle/);
});

await test('the same replay twice compares clean, and a run that is not there is skipped with a line', () => {
  const missing = path.join(work, 'no-such-run');
  const x = node(['run', '--out', path.join(work, 'out-x'), good, missing]);
  const y = node(['run', '--out', path.join(work, 'out-y')], {
    CUTROOM_REPLAY_RUNS: `${good}${path.delimiter}${missing}`,
  });
  assert.equal(x.status, 0, x.out);
  assert.match(x.out, /skipped .*no-such-run: no such run folder/);
  assert.match(y.out, /skipped .*no-such-run: no such run folder/);
  const c = node(['compare', fileOf(x.out), fileOf(y.out)]);
  assert.equal(c.status, 0, c.out);
  assert.match(c.out, /no verdict changed/);
});

await test('with no run at all the replay passes and writes an empty verdict', () => {
  const r = node(['run', '--out', path.join(work, 'out-none')]);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(verdict(fileOf(r.out)).runs, []);
});

await test('a fastreel run (<name>-work beside <name>-v1, also inside one folder) is found, and a template can be named after @', () => {
  const flat = path.join(work, 'flat');
  mkdirSync(flat);
  cpSync(path.join(good, 'reel-work'), path.join(flat, 'sun-e1-work'), { recursive: true });
  cpSync(path.join(good, 'reel-v1'), path.join(flat, 'sun-e1-v1'), { recursive: true });
  const nested = path.join(work, 'nested', 'holder');
  mkdirSync(nested, { recursive: true });
  cpSync(path.join(good, 'reel-work'), path.join(nested, 'sun-e2-work'), { recursive: true });
  cpSync(path.join(good, 'reel-v1'), path.join(nested, 'sun-e2-v1'), { recursive: true });
  const r = node([
    'run',
    '--out',
    path.join(work, 'out-flat'),
    path.join(flat, 'sun-e1'),
    nested,
    `${good}@no-such-template`,
  ]);
  assert.equal(r.status, 0, r.out);
  const names = verdict(fileOf(r.out)).runs.map((x) => `${x.run}:${x.status}`);
  assert.deepEqual(names, ['sun-e1:replayed', 'sun-e2:replayed', 'good:skipped']);
  assert.match(r.out, /good: cannot be replayed: template "no-such-template" is not in/);
});

await test('the replay refuses an output folder inside a run', () => {
  const r = node(['run', '--out', path.join(good, 'reel-work', 'out'), good]);
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /only read/);
});

await test('the prompt snapshot builds every step of every template without throwing, and an unchanged checkout compares clean', () => {
  const a = node(['prompts', '--out', path.join(work, 'p-a')]);
  assert.equal(a.status, 0, a.out);
  assert.match(a.out, /17 templates, 0 steps that throw/);
  const b = node(['prompts', '--out', path.join(work, 'p-b')]);
  const c = node(['compare', fileOf(a.out), fileOf(b.out), '--strict']);
  assert.equal(c.status, 0, c.out);
  assert.match(c.out, /all 17 templates byte-identical/);
});

await test('a changed prompt is reported by template and step; a step that now throws fails the comparison', () => {
  // a second checkout: the engine, templates and prompts copied, with the engine's own modules found through a link to node_modules
  const root = path.join(work, 'checkout');
  mkdirSync(path.join(root, 'src'), { recursive: true });
  for (const d of ['engine', 'templates'])
    cpSync(path.join(repo, d), path.join(root, d), { recursive: true });
  cpSync(path.join(repo, 'src', 'prompts'), path.join(root, 'src', 'prompts'), { recursive: true });
  symlinkSync(path.join(repo, 'node_modules'), path.join(root, 'node_modules'), 'junction');
  const before = fileOf(node(['prompts', '--root', root, '--out', path.join(work, 'q-a')]).out);
  const md = path.join(root, 'templates', 'kurzgesagt.md');
  writeFileSync(md, `${readFileSync(md, 'utf8')}\n- A new rule that was not there.\n`);
  const afterRun = node(['prompts', '--root', root, '--out', path.join(work, 'q-b')]);
  assert.equal(afterRun.status, 0, afterRun.out);
  const c = node(['compare', before, fileOf(afterRun.out)]);
  assert.equal(c.status, 0, c.out);
  assert.match(c.out, /template kurzgesagt: \d+ steps? changed/);
  assert.match(c.out, /1 of 17 templates changed/);
  assert.equal(node(['compare', before, fileOf(afterRun.out), '--strict']).status, 1);
  // a prompt line that the example swaps look for is gone: the steps throw, which is a regression
  const plan = path.join(root, 'engine', 'prompts', 'plan.txt');
  writeFileSync(plan, readFileSync(plan, 'utf8').replace(/"font": "Barlow"[^\n]*\n/, ''));
  const thrown = node(['prompts', '--root', root, '--out', path.join(work, 'q-c')]);
  assert.equal(thrown.status, 1, thrown.out);
  assert.equal(node(['compare', before, fileOf(thrown.out)]).status, 1);
});

await test('the template reading the tool mirrors is still the same in asset_reel.mjs', () => {
  // asset_reel.mjs cannot be imported (it starts a run), so engine/replay_context.mjs repeats these lines. If one changes, change it there too.
  const src = readFileSync(path.join(repo, 'engine', 'asset_reel.mjs'), 'utf8');
  const ctx = readFileSync(path.join(repo, 'engine', 'replay_context.mjs'), 'utf8');
  const mirrored = [
    "const parseMd = f => { const o = {}; let cur = null; for (const ln of fs.readFileSync(f, 'utf8').split(/\\r?\\n/)) { const m = ln.match(/^##\\s+(\\w+)\\s*$/); if (m) cur = o[m[1].toLowerCase()] = []; else if (cur) cur.push(ln); } return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.join('\\n').trim()])); };",
    'const range = s => (s ? s.split(/\\s*(?:-|to)\\s*/).map(Number) : null);',
    "const list = s => (s ? s.split(',').map(x => x.trim().toLowerCase()).filter(Boolean) : []);",
    "const EXPLAIN = k => ({ journey: 'strip', charts: 'explained' })[k] === String(checks()[k] || '').toLowerCase();",
    "const ADDS = () => ({ onewhy: String(checks().story || '').toLowerCase() === 'one why', journey: EXPLAIN('journey'), charts: EXPLAIN('charts'), view: !!checks()['close hero width'], ink: INK() });",
    "const checks = () => Object.fromEntries((TPL.own.checks || '').split(/\\r?\\n/).map(l => l.match(/^\\s*-?\\s*([a-z ]+?)\\s*:\\s*(.+?)\\s*$/i)).filter(Boolean).map(m => [m[1].toLowerCase(), m[2]]));",
  ];
  for (const m of mirrored)
    assert.ok(
      src.includes(m),
      `asset_reel.mjs changed: ${m.slice(0, 60)}...; update engine/replay_context.mjs and this test`,
    );
  for (const m of mirrored.slice(0, 3))
    assert.ok(
      ctx.includes(m.replace(/^const /, 'export const ')),
      `engine/replay_context.mjs no longer holds ${m.slice(0, 40)}`,
    );
});

rmSync(work, { recursive: true, force: true });
