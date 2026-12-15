// cutroom-v2 #191 (D31): the simple version of a scene made by code (engine/simple.mjs). Its words are the line's own and its picture does what the
// line says; the real engine runs it in test/repair.test.ts and test/chart-notes.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  actionOf,
  labelOf,
  mainSubject,
  plainAsset,
  plainKit,
  simplifyPlan,
  type SimplePlan,
  type SimpleShot,
} from '../engine/simple.mjs';
import { shotChecks } from '../engine/plan_checks.mjs';
import { openStage } from './fixtures/stage.ts';

const say = (text: string, cue = ''): SimpleShot => ({
  lines: [{ who: 'narrator', text }],
  ...(cue ? { cue: { word: cue, show: 'x' } } : {}),
});
const label = (text: string, cue = ''): string | undefined => labelOf(say(text, cue))[0]?.[0]?.text;

await test('the label is the words around the cue word, with its whole number and its "not"', () => {
  assert.equal(
    label('For ten thousand Bitcoin, he bought two pizzas.', 'thousand'),
    'TEN THOUSAND BITCOIN',
  );
  assert.equal(
    label('Why does Iceland have thirty active volcanic systems?', 'thirty'),
    'THIRTY ACTIVE VOLCANIC SYSTEMS',
  );
  assert.match(label('The shell does not open at all.', 'open') ?? '', /NOT OPEN/);
  assert.match(label('Iceland sits on the Mid-Atlantic Ridge.', 'on') ?? '', /RIDGE|ICELAND/);
});

const haemoglobin: SimplePlan['assets'][number] = { id: 'haemoglobin', ready: 'haemoglobin' };
const seats = (text: string): unknown[] => {
  const shot = say(text);
  const a = actionOf(haemoglobin, shot, 0, { assets: [haemoglobin], shots: [shot] });
  return [a.from['seats'], ...a.moves.map((m) => m.to['seats'])];
};

await test('haemoglobin does what the line says: oxygen leaves in shots 7 and 8 of run 20261215-155748, and no other gas loads it', () => {
  assert.deepEqual(
    seats(
      'But in your active tissue, carbon dioxide binds to haemoglobin and changes its shape again. Now oxygen leaves for nearby cells.',
    ),
    [4, 1],
  );
  assert.deepEqual(
    seats('Carbon dioxide lowers your blood’s pH, and haemoglobin grips oxygen less tightly.'),
    [4, 1],
  );
  assert.deepEqual(
    seats('How does your blood grab oxygen in your lungs and let it go?'),
    [0, 4, 1],
  );
  assert.deepEqual(seats('The first oxygen molecule reaches haemoglobin and binds.'), [0, 1]);
  assert.deepEqual(
    seats('So haemoglobin fills all four places. It leaves with a full load of oxygen.'),
    [0, 4],
    'the blood leaves, not the oxygen',
  );
  assert.deepEqual(seats('Haemoglobin does not release oxygen here.'), [0], 'a "not" is no change');
});

await test('each change has its own words, in turn', () => {
  const shot = say('How does your blood grab oxygen in your lungs and let it go?', 'grab');
  const { moves } = actionOf(haemoglobin, shot, 0, { assets: [haemoglobin], shots: [shot] });
  assert.deepEqual(
    labelOf(shot, moves)[0]?.map((p) => p.text),
    ['GRAB OXYGEN', 'LET IT GO'],
  );
});

await test('a figure that plays several is the one the line names, in the pose planned for the shot', () => {
  const ball = {
    id: 'ball',
    kind: 'character',
    poses: [{ name: 'stand' }, { name: 'turn_away', shots: [1] }],
    looks: [
      { who: 'panama', pose: 'stand' },
      { who: 'colombia', pose: 'stand' },
    ],
  };
  const shot = say('Colombia rejected the canal treaty.');
  assert.deepEqual(actionOf(ball, shot, 0, { assets: [ball], shots: [shot] }).from, {
    who: 'colombia',
    pose: 'turn_away',
  });
});

await test('the plan of a simple shot keeps only its main subject and nothing carried over its cuts', () => {
  const plan: SimplePlan = {
    assets: [
      { id: 'pump', kind: 'prop' },
      { id: 'old_well', kind: 'prop' },
    ],
    shots: [
      { ...say('A pump.'), carry: [{ thing: 'pump' }] },
      {
        ...say('The well goes deep.', 'deep'),
        uses: ['pump', 'old_well'],
        view: 'close',
        beat: 'puzzle',
        carry: [{ thing: 'old_well' }],
        demo: { start: 'a', end: 'b' },
      },
    ],
  };
  const s = plan.shots[1];
  assert.ok(s);
  assert.equal(mainSubject(plan, s).id, 'old_well', 'the line names the well');
  simplifyPlan(plan, 1, 'refused twice');
  assert.deepEqual(s.uses, ['old_well']);
  assert.deepEqual(s.simple, { why: 'refused twice' });
  assert.equal(s.carry ?? s.demo ?? s.view ?? plan.shots[0]?.carry, undefined);
  const ck = { 'hero width': '0.5 - 0.8', 'puzzle hero width': '0.2 - 0.4' };
  assert.equal(shotChecks(ck, s)['hero width'], '0.5 - 0.8', 'one whole picture, not a half');
});

await test('a plain drawing and a plain kit pass the checks of a drawn one', async () => {
  const palette = { bg: '#12183a', text: '#ffffff', accent: '#ffb000' };
  const style = { palette, font: 'Nunito', backgrounds: [{ name: 'space' }, { name: 'shore' }] };
  for (const ink of [false, true]) {
    const stage = await openStage();
    try {
      const run = (js: string) => stage.page.evaluate(js) as Promise<{ ok: boolean; errors: string[] }>; // prettier-ignore
      await stage.page.evaluate(ink ? 'window.useInk()' : 'window.useWatch()');
      const kit = plainKit(style, ink);
      const k = await run(
        `window.validateKit(${JSON.stringify(kit)}, ${JSON.stringify(style)}, {})`,
      );
      assert.deepEqual(k.errors, []);
      for (const a of [
        { id: 'bay_of_fundy', kind: 'prop' },
        { id: 'old_fisher', kind: 'character' },
      ]) {
        const made = plainAsset(a, palette);
        const v = await run(
          `window.validateAsset(${JSON.stringify(made.code)}, ${JSON.stringify({ ...a, w: made.w, h: made.h, states: [{}] })}, ${JSON.stringify(kit)}, {})`,
        );
        assert.deepEqual(v.errors, [], a.id);
      }
    } finally {
      await stage.close();
    }
  }
});
