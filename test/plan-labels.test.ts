import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { z } from 'zod';
import {
  carryLabelErrors,
  dropLabelCarries,
  labelNamed,
  overrideCarries,
  settleCarries,
  notesChangeLabels,
  unsaidCarryLabels,
} from '../engine/plan_checks.mjs';
import { body, openStage, validateShot, type Asset } from './fixtures/stage.ts';

// Job 5 (KnowScroll#906, issue #124): the plan carried "SMALL CASE" out of shot 3 although no line says it, so every attempt at
// shot 3 failed, and shot 7's CLOSEST carry failed a correct redraw. Replayed on the recorded plan (lines and carries of its nine
// shots, test/fixtures/job5/plan-carries.json), the recorded fix notes and the recorded cut-4 code of shot 7.

const L8 = (text: string) => [{ text }];
const read = (f: string): string =>
  readFileSync(new URL(`./fixtures/job5/${f}`, import.meta.url), 'utf8');
const Carry = z.object({ label: z.string().optional(), thing: z.string().optional() }).loose();
const Plan = z.object({
  shots: z.array(
    z.object({ lines: z.array(z.object({ text: z.string() })), carry: z.array(Carry).optional() }),
  ),
  thing: z.object({ w: z.number(), h: z.number() }),
  notes: z.record(z.string(), z.string()),
});
const fresh = () => Plan.parse(JSON.parse(read('plan-carries.json')));

await test('a carried-out label the shot never says is rejected, the plan of job 5 flags exactly shot 3 SMALL CASE', () => {
  const E = carryLabelErrors(fresh().shots);
  assert.equal(E.length, 1, E.join(' | '));
  assert.match(
    E[0] ?? '',
    /^shot 3 carries the label "SMALL CASE" across the cut, but its lines never say "small", "case"/,
  );
  assert.match(E[0] ?? '', /take it out of "carry"/);
});

await test('words the lines say, step words, numbers and the labels carried in all pass; the last shot is not checked', () => {
  const lines = (text: string) => [{ text }];
  const shots = [
    {
      lines: lines('Tilted flashlight: one side brighter.'),
      carry: [{ label: 'TILTED FLASHLIGHT' }, { label: '1' }],
    },
    // "TILTED FLASHLIGHT" was carried in, so it counts as said here; "SECOND" is a step word; "AXES" is not said
    {
      lines: lines('The axis points the light.'),
      carry: [{ label: 'TILTED FLASHLIGHT' }, { label: 'THE SECOND' }, { label: 'AXES' }],
    },
    { lines: lines('Nothing here.'), carry: [{ label: 'INVENTED' }] },
  ];
  const E = carryLabelErrors(shots);
  assert.equal(E.length, 1, E.join(' | '));
  assert.match(E[0] ?? '', /^shot 2 carries the label "AXES"/);
});

await test('a note about labels or numbers is told from one about timing', () => {
  const { notes } = fresh();
  assert.ok(notesChangeLabels(notes['7']));
  assert.ok(notesChangeLabels(notes['8']));
  assert.ok(notesChangeLabels('Make 94,500,000 the taller column'));
  assert.ok(!notesChangeLabels('0.0-4.3 s: move the globe left and slow the spin.'));
  assert.ok(!notesChangeLabels(undefined));
});

await test("dropping a shot's label carries clears both its cuts, keeps thing carries and names the shot to redraw", () => {
  const { shots } = fresh();
  const six = shots[5]?.carry?.length;
  const { dropped, redraw } = dropLabelCarries(shots, 6); // shot 7, every label
  assert.deepEqual(dropped, [
    'SOUTH SUMMER', // the label entries of shot 6's carry (what shot 7 started with)
    'NORTH WINTER',
    '94,500,000 miles',
    '91,400,000 miles',
    'CLOSEST',
    'FARTHEST',
  ]);
  assert.deepEqual(redraw, [8]);
  assert.deepEqual(shots[6]?.carry, []);
  assert.deepEqual(shots[5]?.carry, [
    { thing: 'thing', x: 540, y: 1000, scale: 1, look: { colour: 0 }, alpha: 1 },
  ]);
  assert.equal(six, 3);
  assert.equal(dropLabelCarries(shots, 6).dropped.length, 0);
  assert.deepEqual(dropLabelCarries(shots, 8).redraw, []); // the last shot has no shot after it
});

await test('a note drops only the carried labels it names: job 5 notes 2 to 4', () => {
  const Notes = z.record(z.string(), z.record(z.string(), z.string()));
  const notes = Notes.parse(JSON.parse(read('notes.json')));
  const dropsOf = (round: string, shot: string): string[] => {
    const note = notes[round]?.[shot] ?? '';
    if (!notesChangeLabels(note)) return [];
    return dropLabelCarries(fresh().shots, Number(shot) - 1, (label) => labelNamed(label, note))
      .dropped;
  };
  for (const round of ['2', '3', '4']) {
    for (const shot of Object.keys(notes[round] ?? {})) {
      for (const label of dropsOf(round, shot)) {
        const text = notes[round]?.[shot] ?? '';
        assert.ok(
          text.toLowerCase().includes(label.toLowerCase()) || /\d/.test(label),
          `note ${round} shot ${shot} dropped "${label}" without naming it`,
        );
      }
    }
  }
  for (const round of ['2', '4']) {
    assert.ok(dropsOf(round, '3').includes('SMALL CASE'), `note ${round} shot 3`);
  }
  for (const round of ['2', '3', '4']) {
    for (const label of ['CLOSEST', 'FARTHEST', '94,500,000 miles', '91,400,000 miles']) {
      assert.ok(dropsOf(round, '7').includes(label), `note ${round} shot 7 drops "${label}"`);
    }
  }
  // notes that name no carried label, or speak of none, drop nothing
  assert.deepEqual(dropsOf('2', '9'), []);
  assert.deepEqual(dropsOf('4', '4'), []);
  assert.deepEqual(dropsOf('4', '5'), []);
  assert.ok(labelNamed('94,500,000 miles', 'show the 94,500,000-mile column'));
});

await test('a lines change drops only the carried labels the new lines no longer say', () => {
  const { shots } = fresh();
  const shot3 = shots[2];
  assert.ok(shot3);
  shot3.lines = [{ text: 'Earth’s same tilted axis stays fixed.' }];
  assert.deepEqual(unsaidCarryLabels(shots, 2), ['SMALL CASE']);
  const { dropped, redraw } = dropLabelCarries(shots, 2, (l) => l === 'SMALL CASE', ['out']);
  assert.deepEqual(dropped, ['SMALL CASE']);
  assert.deepEqual(redraw, [4]);
  assert.deepEqual(unsaidCarryLabels(shots, 2), []);
  assert.deepEqual(
    shots[2]?.carry?.map((c) => (c as { label?: string }).label ?? 'thing'),
    ['thing', 'thing', 'EARTH'],
  );
});

await test('a label carried across two cuts and dropped from the first goes from the second too, down the chain', () => {
  const L = (text: string) => [{ text }];
  const shots = [
    { lines: L('The left column is column alpha.'), carry: [{ label: 'ALPHA' }] },
    { lines: L('Now look right.'), carry: [{ label: 'ALPHA' }, { label: 'RIGHT' }] },
    { lines: L('Still on the right.'), carry: [{ label: 'ALPHA' }] },
    { lines: L('End.') },
    { lines: L('x') },
  ];
  assert.deepEqual(carryLabelErrors(shots), [], 'legal as planned: carried in counts as said');
  shots.splice(0, 1, { lines: L('The left column grows.'), carry: [{ label: 'ALPHA' }] });
  const bad = new Set(unsaidCarryLabels(shots, 0));
  const first = dropLabelCarries(shots, 0, (l) => bad.has(l), ['out']);
  assert.deepEqual(first, { dropped: ['ALPHA'], redraw: [2], settle: [2] });
  assert.equal(carryLabelErrors(shots).length, 1, 'shot 2 would now fail every redraw');
  const seen: [number, string[]][] = [];
  settleCarries(shots, first.redraw, (j, r) => seen.push([j, r.dropped]));
  assert.deepEqual(seen, [
    [2, ['ALPHA']],
    [3, ['ALPHA']],
  ]);
  assert.deepEqual(carryLabelErrors(shots), []);
  assert.deepEqual(shots[1]?.carry, [{ label: 'RIGHT' }]);
});

await test('a note that drops the label shot k-1 carries in also settles shot k itself', () => {
  const L = (text: string) => [{ text }];
  const shots = [
    { lines: L('In June the north has summer.'), carry: [{ label: 'NORTH SUMMER' }] },
    { lines: L('In December it is winter there.'), carry: [{ label: 'NORTH WINTER' }] },
    { lines: L('x'), code: 'c3' },
    { lines: L('y') },
  ];
  assert.deepEqual(carryLabelErrors(shots), [], 'legal as planned: north was carried in');
  const notes: Record<string, string> = {
    '2': 'Remove the carried NORTH SUMMER chip at the start.',
  };
  const recheck = new Set<number>();
  const { recarried } = overrideCarries(shots, notes, [], recheck);
  assert.deepEqual(carryLabelErrors(shots), []);
  assert.deepEqual(shots[0]?.carry, []);
  assert.deepEqual(shots[1]?.carry, []);
  assert.deepEqual([...recarried].sort(), [0, 1]);
  assert.deepEqual([...recheck], [3], 'the neighbour whose carried-in label went is rechecked');
  assert.match(notes['3'] ?? '', /no longer carries "NORTH WINTER"/);
});

await test('a neighbour redrawn only because a carry was dropped is rechecked, one the review noted is redrawn', () => {
  const make = () => [
    { lines: L8('Closest: ninety-one million miles.'), carry: [{ label: 'CLOSEST' }], code: 'a' },
    { lines: L8('Closest again.'), carry: [], code: 'b' },
    { lines: L8('End.') },
  ];
  const quiet = make();
  const notesQuiet: Record<string, string> = { '1': 'The CLOSEST chip is wrong: swap the tags.' };
  const rQuiet = new Set<number>();
  overrideCarries(quiet, notesQuiet, [], rQuiet);
  assert.deepEqual([...rQuiet], [2]);
  assert.match(notesQuiet['2'] ?? '', /^The shot before was redrawn/);
  const noted = make();
  const notesNoted: Record<string, string> = {
    '1': 'The CLOSEST chip is wrong.',
    '2': 'Move the globe left.',
  };
  const rNoted = new Set<number>();
  overrideCarries(noted, notesNoted, [], rNoted);
  assert.deepEqual([...rNoted], [], 'the review noted it: a forced redraw, not a recheck');
  assert.match(notesNoted['2'] ?? '', /^Move the globe left\.\nThe shot before was redrawn/);
});

await test('a label is named in any case as whole words, and a digit of a time or decimal does not name a number label', () => {
  assert.ok(labelNamed('CLOSEST', 'the closest chip is wrong'));
  assert.ok(labelNamed('SMALL CASE', 'Replace the small  case tag'));
  assert.ok(!labelNamed('CLOSE', 'the closest chip'));
  assert.ok(!labelNamed('1', 'tag: 1.2-4.1 s timing'));
  assert.ok(!labelNamed('4', 'tag: 1.2-4.1 s timing'));
  assert.ok(labelNamed('1', 'tag 1 is wrong'));
  assert.ok(labelNamed('94,500,000 miles', 'show the 94,500,000-mile column'));
  assert.ok(!labelNamed('EARTH', 'Redraw the chip so the planet is whole'));
});

await test("a carry that is not a list is the carry check's message, not a throw", () => {
  const shots = [
    { lines: [{ text: 'One.' }], carry: 'the Moon' },
    { lines: [{ text: 'Two.' }] },
    { lines: [{ text: 'Three.' }] },
  ];
  assert.deepEqual(carryLabelErrors(shots), []);
  assert.deepEqual(unsaidCarryLabels(shots, 0), []);
  assert.deepEqual(dropLabelCarries(shots, 0).dropped, []);
});

// job 5 cut 4, shot 7, as the stage sees it: the code the coder wrote last, whose only failures were the CLOSEST and FARTHEST carry
const stage = await openStage();
const thingAsset = (w: number, h: number): Asset => ({
  id: 'thing',
  w,
  h,
  code: read('asset_thing.js.txt'),
});
const nine = (text: string, start: number, end: number) => ({ who: 'narrator', text, start, end });

await test("job 5 cut 4 shot 7 fails the plan's CLOSEST/FARTHEST carry and passes once the label carries are dropped", async () => {
  const plan = fresh();
  const run = async (carryIn: unknown[], carryOut: unknown[]) =>
    validateShot(stage, {
      code: read('shot_7.js.txt'),
      kit: read('kit.js.txt'),
      dur: 9.1,
      lines: (plan.shots[6]?.lines ?? []).map((l, i) => nine(l.text, i ? 4.8 : 0.3, i ? 8.6 : 4.4)),
      assets: [thingAsset(plan.thing.w, plan.thing.h)],
      ck: { labels: 'from narration', carryIn, carryOut },
    });
  const before = await run(plan.shots[5]?.carry ?? [], plan.shots[6]?.carry ?? []);
  const carryErrors = before.errors.filter((e) => /is carried across the cut/.test(e));
  assert.ok(
    carryErrors.some((e) => /the label "CLOSEST" is carried across the cut .*last frame/.test(e)),
    before.errors.join(' | '),
  );
  const { shots } = plan;
  dropLabelCarries(shots, 6, (l) => labelNamed(l, plan.notes['7'] ?? ''));
  const after = await run(shots[5]?.carry ?? [], shots[6]?.carry ?? []);
  assert.deepEqual(
    after.errors.filter((e) => /is carried across the cut/.test(e) && /label/.test(e)),
    [],
    after.errors.join(' | '),
  );
});

await test('an overlap with a thing or label carried in and still drawn says to fade it out after the cut', async () => {
  const earth = body('earth', '#3a7bd5');
  const moon = body('moon', '#c9c9c9');
  const lines = [nine('Earth is almost four times as wide as the Moon.', 0.3, 3.6)];
  const run = (code: string, carryIn: unknown[]) =>
    validateShot(stage, { code, lines, dur: 4.4, assets: [earth, moon], ck: { carryIn } });
  const fade =
    /is carried in from the shot before and is still drawn where the cut left it: fade it out/;
  const things = `function draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt); h.asset('moon', 560, 1000, 1, {}); h.asset('earth', 540, 1000, 1, {}); }`;
  const kept = await run(things, [{ thing: 'earth', x: 540, y: 1000, scale: 1 }]);
  assert.ok(
    kept.errors.some((e) => /covers \d+% of "moon"/.test(e) && fade.test(e)),
    kept.errors.join(' | '),
  );
  const plain = await run(things, []);
  assert.ok(
    plain.errors.some((e) => /covers \d+% of "moon"/.test(e)),
    plain.errors.join(' | '),
  );
  assert.ok(!plain.errors.some((e) => fade.test(e)), plain.errors.join(' | '));
  const words = `function draw(ctx, lt, sh, h, kit) { kit.bg(ctx, lt); kit.tag(ctx, 'NORTH WINTER', 540, 1000); kit.tag(ctx, '94,500,000', 540, 1010); }`;
  const label = await run(words, [{ label: 'NORTH WINTER', x: 540, y: 1000 }]);
  assert.ok(
    label.errors.some(
      (e) =>
        /text "NORTH WINTER" overlaps text "94,500,000"/.test(e) &&
        fade.test(e) &&
        /the label "NORTH WINTER"/.test(e),
    ),
    label.errors.join(' | '),
  );
});

await stage.close();
