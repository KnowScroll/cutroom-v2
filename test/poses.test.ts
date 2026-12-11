import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { z } from 'zod';
import {
  carriedFirst,
  droppedPoseErrors,
  keepRequiredPoses,
  poseValues,
  requiredPoses,
  type PlanAsset,
  type PoseEntry,
  type PosePlan,
} from '../engine/plan_checks.mjs';
import { openStage, validateShot, type Asset } from './fixtures/stage.ts';

// The poses step (engine/asset_reel.mjs planPoses) must keep every pose the plan promised (#110). Recorded: the haemoglobin
// reel (mirror-parable, job 20261210-195029): the plan gave the figure stand, reach, look and step and carried reach (shot 1 to
// 2) and look (2 to 3); the poses reply listed one pose, upright_facing_right, and replaced them, so shots 1-3 shipped failing.

const Recorded = z.object({
  figure: z.object({
    id: z.string(),
    description: z.string(),
    params: z.array(z.object({ name: z.string(), allowedValues: z.string() })),
  }),
  shots: z.array(
    z.object({
      carry: z.array(
        z.object({
          thing: z.string().optional(),
          look: z.object({ pose: z.string().optional() }).optional(),
        }),
      ),
    }),
  ),
  poses: z.record(
    z.string(),
    z.object({
      poses: z.array(z.object({ name: z.string(), look: z.string(), shots: z.array(z.number()) })),
    }),
  ),
});
const rec = Recorded.parse(
  JSON.parse(readFileSync(new URL('./fixtures/haemoglobin-poses.json', import.meta.url), 'utf8')),
);
const plan: PosePlan = { shots: rec.shots };
const figure: PlanAsset = rec.figure;
const reply: PoseEntry[] = rec.poses['figure']?.poses ?? [];
const names = (ps: PoseEntry[]): string[] => ps.map((p) => p.name);

await test('the plan promises stand, reach, look and step, and the recorded reply drops all four', () => {
  const required = requiredPoses(plan, figure);
  assert.deepEqual(required, ['reach', 'look', 'stand', 'step']); // carried poses first
  assert.deepEqual(names(reply), ['upright_facing_right']);
  const errors = droppedPoseErrors('figure', required, reply);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? '', /"figure" drops the poses "reach", "look", "stand", "step"/);
});

await test('a reply that drops reach and look is rejected, one that keeps them is accepted', () => {
  const required = requiredPoses(plan, figure);
  const entry = (name: string): PoseEntry => ({ name, look: `the figure, ${name}`, shots: [1] });
  const noReachLook = [entry('stand'), entry('step'), entry('upright_facing_right')];
  assert.match(droppedPoseErrors('figure', required, noReachLook).join(), /"reach", "look"/);
  const all = [...required.map(entry), entry('extra_pose')];
  assert.deepEqual(droppedPoseErrors('figure', required, all), []);
});

await test('a pose only a carry names is required too, and other characters are not affected', () => {
  const carried: PosePlan = {
    shots: [
      {
        carry: [
          { thing: 'figure', look: { pose: 'wave' } },
          { thing: 'other', look: { pose: 'sit' } },
        ],
      },
    ],
  };
  assert.deepEqual(requiredPoses(carried, { id: 'figure', params: [] }), ['wave']);
  assert.deepEqual(requiredPoses(carried, { id: 'nobody' }), []);
});

await test('when the retries fail the kept list holds every carried pose and never fewer than the plan', () => {
  const required = requiredPoses(plan, figure);
  const kept = keepRequiredPoses(plan, figure, required, reply);
  assert.deepEqual(names(kept), ['reach', 'look', 'stand', 'step', 'upright_facing_right']);
  assert.deepEqual(kept.find((p) => p.name === 'reach')?.shots, [1]);
  assert.deepEqual(kept.find((p) => p.name === 'look')?.shots, [2]);
  assert.match(kept[2]?.look ?? '', /featureless glowing figure/);
  // the reply's own entry wins for a pose it did keep, and an empty reply still yields the plan's whole list
  const own: PoseEntry = { name: 'reach', look: 'its own look', shots: [1, 2] };
  assert.equal(
    keepRequiredPoses(plan, figure, required, [own]).find((p) => p.name === 'reach')?.look,
    'its own look',
  );
  assert.deepEqual(names(keepRequiredPoses(plan, figure, required, [])), required);
  // more than 6 extras: the plan's poses (carried first) stay first and the list is cut to 6
  const many = Array.from({ length: 8 }, (_, i): PoseEntry => ({
    name: `p${String(i)}`,
    look: 'x',
    shots: [],
  }));
  assert.deepEqual(names(keepRequiredPoses(plan, figure, required, many)), [
    'reach',
    'look',
    'stand',
    'step',
    'p0',
    'p1',
  ]);
});

// the stage side: with the kept poses the carried shots can use reach and look; with the replaced list they cannot (the recorded
// errors of job 4's shots 1-3: "no pose reach" at runtime, or a carry that shows the wrong pose)
const stage = await openStage();
const drawFigure = (poses: string[]): Asset => ({
  id: 'figure',
  w: 100,
  h: 160,
  poses,
  code: `function drawAsset(ctx, p, h, kit) { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, -49 + (p.pose === 'look' ? -4 : 0), 22, 0, 2 * Math.PI); ctx.fill(); ctx.fillRect(-26, -22, 52, 97); }`,
});
const shotWith = (pose: string): string => `function draw(ctx, lt, sh, h, kit) {
  kit.bg(ctx, lt);
  h.asset('figure', 330, 1165, 1, { pose: '${pose}', flip: false, alpha: 1 });
}`;
const carryReach = {
  hero: null,
  carryOut: [
    { thing: 'figure', x: 330, y: 1165, scale: 1, look: { pose: 'reach', flip: false, alpha: 1 } },
  ],
};
const lines = [{ who: 'narrator', text: 'Haemoglobin grabs one oxygen.', start: 0.3, end: 3.6 }];
const run = (code: string, poses: string[]) =>
  validateShot(stage, { code, lines, dur: 4.4, assets: [drawFigure(poses)], ck: carryReach });

await run(shotWith('stand'), ['stand']); // first run of a fresh page is slow

await test('the shot validator passes a carried reach when reach is a kept pose', async () => {
  const kept = names(keepRequiredPoses(plan, figure, requiredPoses(plan, figure), reply));
  const r = await run(shotWith('reach'), kept);
  assert.ok(r.ok, r.errors.join(' | '));
});

await test('the replaced list fails the same shot as job 4 did', async () => {
  const one = ['upright_facing_right'];
  const crash = await run(shotWith('reach'), one);
  assert.match(crash.errors.join(' | '), /asset "figure" has no pose "reach"/);
  const wrong = await run(shotWith('upright_facing_right'), one);
  assert.match(
    wrong.errors.join(' | '),
    /draws it with pose: "upright_facing_right" instead of "reach"/,
  );
});

await stage.close();

await test('pose names are read from the formats planners write', () => {
  assert.deepEqual(poseValues('Allowed poses: stand, reach, look, step.'), [
    'stand',
    'reach',
    'look',
    'step',
  ]);
  assert.deepEqual(poseValues('One of stand, reach, look, or step.'), [
    'stand',
    'reach',
    'look',
    'step',
  ]);
  assert.deepEqual(poseValues('Pose: stand, reach, look, or step'), [
    'stand',
    'reach',
    'look',
    'step',
  ]);
  assert.deepEqual(poseValues('arms_down, point, give, receive, turn_away or arms_up.'), [
    'arms_down',
    'point',
    'give',
    'receive',
    'turn_away',
    'arms_up',
  ]);
  assert.deepEqual(poseValues('hold_and_point | stand'), ['hold_and_point', 'stand']);
});

await test('an accepted reply puts the carried poses first, keeping the rest in order', () => {
  const entry = (name: string): PoseEntry => ({ name, look: `the figure, ${name}`, shots: [1] });
  const ordered = carriedFirst(
    plan,
    figure,
    ['stand', 'step', 'extra', 'look', 'reach'].map(entry),
  );
  assert.deepEqual(names(ordered), ['reach', 'look', 'stand', 'step', 'extra']);
});
