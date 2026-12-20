// A low-poly reel lists its one host first and the subject's asset right after it (planLpErrors in engine/asset_reel.mjs). The repair that
// puts the subject's asset first moved it in front of the host, so every such plan was refused four times and the job ended "no usable
// plan" (runs 20261220-013030, -021133, -021333, -021933). Other reels keep the subject's asset first.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { repairPlan } from '../engine/plan_repair.mjs';

type Asset = { id: string; kind: string };
const story = [
  { beat: 'setup', lines: [{ who: 'narrator', text: 'A transformer reads a whole sequence.' }] },
  { beat: 'payoff', lines: [{ who: 'narrator', text: 'Every word looks at every other word.' }] },
];
const host: Asset = { id: 'fox', kind: 'character' };
const subject: Asset = { id: 'transformer', kind: 'prop' };
const other: Asset = { id: 'token_strip', kind: 'prop' };
const plan = (assets: Asset[]) => ({
  subject: { asset: 'transformer' },
  assets: assets.map((a) => ({ ...a })),
  shots: story.map((s) => ({ ...s })),
});
const ids = (p: ReturnType<typeof plan>) => p.assets.map((a) => a.id);

await test('a low-poly plan with its host first keeps it so, and nothing is logged', () => {
  const p = plan([host, subject]);
  assert.deepEqual(repairPlan(p, story, { host: true }), []);
  assert.deepEqual(ids(p), ['fox', 'transformer']);
});

await test('a low-poly plan gets its host first and the subject right after it', () => {
  const p = plan([host, other, subject]);
  assert.deepEqual(repairPlan(p, story, { host: true }), [
    'the subject\'s asset "transformer" was number 3 in "assets", now right after the host',
  ]);
  assert.deepEqual(ids(p), ['fox', 'transformer', 'token_strip']);

  const q = plan([other, host, subject]);
  assert.deepEqual(repairPlan(q, story, { host: true }), [
    'the subject\'s asset "transformer" was number 3 in "assets", now right after the host',
    'the host "fox" was number 2 in "assets", now first (a low-poly reel lists its host first)',
  ]);
  assert.deepEqual(ids(q), ['fox', 'transformer', 'token_strip']);
});

await test('a host listed last goes first, and a subject that is the host stays first', () => {
  const p = plan([subject, other, host]);
  assert.deepEqual(repairPlan(p, story, { host: true }), [
    'the subject\'s asset "transformer" was number 1 in "assets", now right after the host',
    'the host "fox" was number 3 in "assets", now first (a low-poly reel lists its host first)',
  ]);
  assert.deepEqual(ids(p), ['fox', 'transformer', 'token_strip']);

  const q = { ...plan([other, host]), subject: { asset: 'fox' } };
  repairPlan(q, story, { host: true });
  assert.deepEqual(ids(q), ['fox', 'token_strip']);
});

await test('two characters are not guessed at: the subject goes first and the check asks the writer', () => {
  const p = plan([host, { id: 'owl', kind: 'character' }, subject]);
  repairPlan(p, story, { host: true });
  assert.deepEqual(ids(p), ['transformer', 'fox', 'owl']);
});

await test('any other reel still lists the subject first', () => {
  const p = plan([host, subject]);
  assert.deepEqual(repairPlan(p, story), [
    'the subject\'s asset "transformer" was number 2 in "assets", now first',
  ]);
  assert.deepEqual(ids(p), ['transformer', 'fox']);
});
