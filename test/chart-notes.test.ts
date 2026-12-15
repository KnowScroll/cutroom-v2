import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { startFakeMiniMax, type Step } from './fixtures/fake-minimax.ts';
import { body, KIT } from './fixtures/stage.ts';
import type { Chart } from '../engine/plan_checks.mjs';

// cutroom-v2 #155: a director's correction of a chart (notes.charts) through the real engine path (--apply-notes), the model a stand-in.
// First the plan step makes plan.json with the chart a test wants (the recorded DeepSeek script and plan); then the notes are applied with
// --until notes: the chart, the shot's redraw and the checkpoints are all that is looked at, nothing is mixed or rendered.

const repo = join(import.meta.dirname, '..');
const read = async (u: string) => readFile(new URL(u, import.meta.url), 'utf8');
// the recorded script, written again for the voice of this test: kokoro's saved clips (no speech is made, on any machine)
const RECORDED = JSON.parse(await read('./fixtures/chart-run/script.json')) as {
  shots: { lines: { text: string }[] }[];
};
const SCRIPT = JSON.stringify({ ...RECORDED, wps: 2.05, voice_model: 'hexgrad/kokoro-82m' });
// engine/audio.mjs voiceCacheKey for kokoro: the clip of a line is var/cache/voice/<sha1 of this key>.mp3
const clipName = (text: string) =>
  `${createHash('sha1').update(`kokoro-82m|mp3|bm_george|${text}`).digest('hex')}.mp3`;
const PLAN = JSON.parse(await read('./fixtures/chart-run/plan.json')) as {
  shots: { chart?: Chart }[];
};
const ASSETS = ['haemoglobin', 'red_cell', 'lungs_place', 'leg_muscle_place'];
const usage = { input_tokens: 1, output_tokens: 1 };
const reply = (text: string): Step => ({ kind: 'stream', chunks: [text], usage });
const json = (o: object) => reply(JSON.stringify(o));

const places = (a: number, b: number): Chart => {
  const c = structuredClone(PLAN.shots[8]?.chart as Chart); // cut 4: LUNGS 0.25, LEGS 0.75
  c.x = { ...c.x, places: [{ name: 'LUNGS', at: a }, { name: 'LEGS', at: b }] }; // prettier-ignore
  return c;
};
const WRONG = places(0.25, 0.75);
const RIGHT = places(0.75, 0.25);
const planWith = (chart: Chart | undefined) => ({
  ...PLAN,
  shots: PLAN.shots.map((s, i) => ({ ...s, chart: i === 8 ? chart : undefined })),
});
const QUOTE =
  'In the lungs, at the alveolar–capillary interface , the partial pressure of oxygen is typically high';
const judged = (...verdict: ('true' | 'false')[]) =>
  json({
    checks: verdict.map((v, i) => ({
      n: i + 1,
      verdict: v,
      quote: QUOTE,
      say: 'the lungs have the high pressure',
    })),
  });
const SHOT =
  "```js\nfunction draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt); h.chart(60, 330, 960, 560, lt - 0.1); h.asset('haemoglobin', 540, 1150, 0.7); }\n```";
const OLD_SHOT = 'function draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt); }';

interface Run {
  code: number | null;
  log: string;
  requests: string[];
}
async function engine(dir: string, replies: Step[], args: string[], until: string): Promise<Run> {
  const fake = await startFakeMiniMax(replies);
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

// a work folder whose plan step ran with `chart` in shot 9, shot code for every shot, and then the notes round with `notes`
async function scene(chart: Chart | undefined, check: (w: Scene) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'cutroom-chartnotes-'));
  try {
    const work = join(dir, 'reel-work');
    await mkdir(work);
    const seed: Record<string, string> = {
      'script.json': SCRIPT,
      'reference.txt': 'Haemoglobin carries oxygen.',
      'kit.js': KIT,
      'sheet-review.json': '{"rounds":0}',
      ...Object.fromEntries(
        ASSETS.map((id, i) => [`asset_${id}.js`, body(id, i ? '#c8321f' : '#3f46c8').code]),
      ),
    };
    for (const [name, text] of Object.entries(seed)) await writeFile(join(work, name), text);
    await writeFile(join(dir, 'empty.env'), '');
    // every line the run may voice, as a 2.2 s tone
    const voice = join(dir, 'var', 'cache', 'voice');
    await mkdir(voice, { recursive: true });
    const tone = join(dir, 'tone.mp3');
    const ff = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=2.2', '-ac', '1', '-ar', '48000', tone]); // prettier-ignore
    assert.equal(ff.status, 0, String(ff.stderr));
    for (const t of RECORDED.shots.flatMap((x) => x.lines.map((l) => l.text))) await copyFile(tone, join(voice, clipName(t))); // prettier-ignore
    const first = await engine(dir, [json(planWith(chart)), json({ checks: [] })], [], 'assets');
    assert.equal(first.code, 0, first.log);
    for (let i = 1; i <= 10; i++) await writeFile(join(work, `shot_${String(i)}.js`), OLD_SHOT);
    await check({
      dir,
      work,
      notes: async (notes: object, replies: Step[]) => {
        await writeFile(join(dir, 'notes-2.json'), JSON.stringify(notes));
        return engine(
          dir,
          replies,
          ['--apply-notes', join(dir, 'notes-2.json'), '--cut', '2'],
          'notes',
        );
      },
      saved: async () => {
        const p = JSON.parse(await readFile(join(work, 'plan.json'), 'utf8')) as {
          shots: { chart?: Chart }[];
        };
        return {
          chart: p.shots[8]?.chart,
          shot9: await readFile(join(work, 'shot_9.js'), 'utf8'),
          ok: await readFile(join(work, 'chart-ok.json'), 'utf8').then(
            (t) => (JSON.parse(t) as { chart: Chart }).chart,
            () => null,
          ),
        };
      },
    });
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
interface Scene {
  dir: string;
  work: string;
  notes: (notes: object, replies: Step[]) => Promise<Run>;
  saved: () => Promise<{ chart: Chart | undefined; shot9: string; ok: Chart | null }>;
}
const fixPlaces = { charts: { '9': { x: { places: [{ name: 'LUNGS', at: 0.75 }, { name: 'LEGS', at: 0.25 }] } } } }; // prettier-ignore

await test('a review note that corrects the places of a wrong chart updates the plan, redraws the shot and is remembered; the same notes again do nothing', async () => {
  await scene(WRONG, async (s) => {
    const was = await s.saved();
    assert.deepEqual(was.chart?.x?.places, WRONG.x?.places);
    assert.equal(was.ok, null);
    const run = await s.notes(fixPlaces, [judged('true', 'true', 'true'), reply(SHOT)]);
    assert.equal(run.code, 0, run.log);
    assert.match(
      run.log,
      /director corrected the chart of shot 9: On the chart, LUNGS is nearer HIGH than LEGS is/,
    );
    assert.ok(run.requests.length >= 2, run.log);
    assert.match(run.requests[0] ?? '', /SENTENCES ABOUT THE CHART/); // the judge
    assert.match(run.requests[0] ?? '', /THIS SHOT'S OWN LINES \(in the order/); // with the shot's own lines (the dot's end is judged against them)
    assert.match(run.requests[1] ?? '', /The chart's declaration was corrected by the director/); // the redraw
    const now = await s.saved();
    assert.deepEqual(now.chart?.x?.places, RIGHT.x?.places);
    assert.deepEqual(now.ok?.x?.places, RIGHT.x?.places);
    assert.match(now.shot9, /h\.chart\(60, 330, 960, 560, lt - 0\.1\)/);
    // the run stopped and continued with the same notes: the chart is already so, nothing is judged or redrawn
    const again = await s.notes(fixPlaces, [json({ checks: [] })]);
    assert.equal(again.code, 0, again.log);
    assert.equal(again.requests.length, 0, again.log);
    assert.match(again.log, /the chart is already so/);
    assert.equal((await s.saved()).shot9, now.shot9);
  });
});

await test('a note that would make a right chart wrong is refused and the old chart stays', async () => {
  await scene(RIGHT, async (s) => {
    const before = await s.saved();
    const swap = { charts: { '9': { x: { places: [{ name: 'LUNGS', at: 0.25 }, { name: 'LEGS', at: 0.75 }] } } } }; // prettier-ignore
    const run = await s.notes(swap, [judged('false', 'false', 'true'), reply(SHOT)]);
    assert.equal(run.code, 0, run.log);
    assert.match(
      run.log,
      /director chart note for shot 9 ignored: the facts contradict it .*the old chart stays/,
    );
    assert.equal(run.requests.length, 1, run.log); // the judge, no redraw
    assert.deepEqual(await s.saved(), before);
  });
});

await test('a note for a shot without a chart, or a malformed one, changes nothing and the run goes on', async () => {
  await scene(RIGHT, async (s) => {
    const before = await s.saved();
    const bad = {
      charts: {
        '2': { dot: 'haemoglobin' },
        '9': { x: { places: [{ name: 5, at: 'left' }] } },
        '3': 'nonsense',
      },
    };
    const run = await s.notes(bad, [judged('true'), reply(SHOT)]);
    assert.equal(run.code, 0, run.log);
    assert.match(run.log, /director chart note for shot 2 ignored: the shot has no chart/);
    assert.match(run.log, /director chart note for shot 9 ignored: not a chart/);
    assert.match(run.log, /director chart note for shot 3 ignored: the shot has no chart/);
    assert.equal(run.requests.length, 0, run.log);
    assert.deepEqual(await s.saved(), before);
    // charts that are no object at all
    const odd = await s.notes({ charts: 'nonsense' }, [judged('true')]);
    assert.equal(odd.code, 0, odd.log);
    assert.equal(odd.requests.length, 0, odd.log);
  });
});

await test('a corrected chart the judge does not call true (false, or no real quote) is not taken: the old chart and the shot stay', async () => {
  await scene(WRONG, async (s) => {
    const before = await s.saved();
    // false about the correction: refused
    const no = await s.notes(fixPlaces, [judged('false', 'true', 'true'), reply(SHOT)]);
    assert.equal(no.code, 0, no.log);
    assert.match(no.log, /director chart note for shot 9 ignored: the facts contradict it/);
    assert.deepEqual(await s.saved(), before);
    // an answer that quotes nothing real is no verdict: unknown is not true either
    const nothing = {
      checks: [{ n: 1, verdict: 'true', quote: 'a line nobody wrote anywhere', say: 'x' }],
    };
    const un = await s.notes(fixPlaces, [json(nothing), reply(SHOT)]);
    assert.equal(un.code, 0, un.log);
    assert.match(un.log, /director chart note for shot 9 ignored: no judge said it is right/);
    assert.equal(un.requests.length, 1, un.log); // the judge only: no redraw
    assert.deepEqual(await s.saved(), before);
  });
});

await test('#176: a shot whose attempts all fail a chart check is drawn again with the simple chart, and told so (the shot step, stand-in model)', async () => {
  await scene(RIGHT, async (s) => {
    await rm(join(s.work, 'shot_9.js'));
    const noChart = reply('```js\nfunction draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt); }\n```'); // the plan has a chart, this never draws it
    const run = await engine(
      s.dir,
      [noChart, noChart, noChart, noChart, noChart, noChart, reply(SHOT)],
      [],
      'stills',
    );
    assert.equal(run.code, 0, run.log);
    assert.match(run.log, /shot9: no attempt passed the chart checks .*replaced by its simple form/); // prettier-ignore
    assert.ok(run.requests.length >= 5, run.log); // four tries, then the redraw (and its craft look)
    const redraw = run.requests[4] ?? '';
    assert.doesNotMatch(run.requests[3] ?? '', /A simple still chart/);
    // the request is made again for the simple chart: its storyboard replaces the moving-dot one, and the hero band is the lower one
    assert.match(redraw, /A simple still chart, and below it the thing itself/);
    assert.doesNotMatch(redraw, /the S-curve draws itself|as the dot travels/);
    // the second try of the redraw is the "simpler" one: it is built for the simple chart too (its hero band is the lower one, nothing moves)
    const simpler = run.requests[6] ?? '';
    assert.match(simpler, /1200 - 1310/);
    assert.match(simpler, /the simple chart, a still picture/);
    assert.doesNotMatch(simpler, /the dot moves once/);
    assert.match(redraw, /up to 748 at most.*1078/);
    assert.match((await s.saved()).shot9, /h\.chart\(60, 330, 960, 560, lt - 0\.1\)/);
    // plan.json keeps the chart the shot was drawn with (the animated one is gone), so later rounds start from the simple one
    const kept = (await s.saved()).chart as unknown as {
      simple?: { marks: unknown[] };
      dot?: string;
    };
    assert.ok(kept.simple && kept.dot === undefined, JSON.stringify(kept));
    // a notes round after it: the redraw is asked for the simple chart too, and plan.json keeps it
    const round = await s.notes({ shots: { '9': 'make the haemoglobin a little bigger' } }, [
      reply(SHOT),
    ]);
    assert.equal(round.code, 0, round.log);
    const asked = round.requests.find((q) => /make the haemoglobin a little bigger/.test(q)) ?? '';
    assert.match(asked, /A simple still chart/);
    assert.doesNotMatch(asked, /the S-curve draws itself/);
    assert.ok(((await s.saved()).chart as unknown as { simple?: object }).simple, 'still simple');
  });
});

await test('#176: a shot that fails only where the hero stands next to the chart is not given the simple chart', async () => {
  await scene(RIGHT, async (s) => {
    await rm(join(s.work, 'shot_9.js'));
    const over = reply(
      "```js\nfunction draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt); h.chart(60, 330, 960, 560, lt - 0.1); h.asset('haemoglobin', 540, 700, 0.9); }\n```",
    );
    const run = await engine(s.dir, [over, over, over, over], [], 'stills');
    assert.doesNotMatch(run.log, /replaced by its simple form/);
    assert.match(run.log, /overlap/);
  });
});

await test('#176: the simple chart is in plan.json even when the redraw that follows it fails (the model answers 400)', async () => {
  await scene(RIGHT, async (s) => {
    await rm(join(s.work, 'shot_9.js'));
    const noChart = reply('```js\nfunction draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt); }\n```');
    const bad: Step = { kind: 'http', status: 400, body: '{"error":{"message":"bad request"}}' };
    const run = await engine(s.dir, [noChart, noChart, noChart, noChart, bad, bad, bad, bad, bad, bad], [], 'stills'); // prettier-ignore
    assert.match(run.log, /replaced by its simple form/, run.log);
    const saved = JSON.parse(await readFile(join(s.work, 'plan.json'), 'utf8')) as { shots: { chart?: { simple?: object; dot?: string } }[] }; // prettier-ignore
    const kept = saved.shots[8]?.chart;
    assert.ok(kept?.simple && kept.dot === undefined, JSON.stringify(kept));
  });
});

await test('#176: in a notes round, a redraw whose attempts all fail a chart check (the old code fails too) is also drawn again with the simple chart', async () => {
  await scene(RIGHT, async (s) => {
    const noChart = reply('```js\nfunction draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt); }\n```');
    const run = await s.notes({ shots: { '9': 'make the haemoglobin a little bigger' } }, [noChart, noChart, noChart, noChart, reply(SHOT)]); // prettier-ignore
    assert.equal(run.code, 0, run.log);
    assert.match(run.log, /the previous code fails too/);
    assert.match(run.log, /replaced by its simple form/, run.log);
    assert.match(run.requests.at(-2) ?? run.requests[4] ?? '', /A simple still chart/);
  });
});
