import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { z } from 'zod';
import {
  carriedHeroErrors,
  chartErrors,
  journeyErrors,
  roleErrors,
  viewErrors,
} from '../engine/plan_checks.mjs';
import { planStart, repairPlan, ROLE_COLOURS, settlePlan } from '../engine/plan_repair.mjs';
import { roomErrors, stepErrors, textbookErrors } from '../engine/writer.mjs';

// cutroom-v2 #141: the first paid run on the new breakdown-explainer (20261213-180619, MiniMax-M3, $0.093) died with "no usable plan":
// four storyboards were refused, the last two for one shot on the wrong background. Its spine and script are recorded here. Its
// storyboards were not kept, so they are built again below from the errors its log names.

const read = (f: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/textbook-run/${f}`, import.meta.url), 'utf8'));
const Line = z.object({ who: z.string(), text: z.string() });
const Script = z.object({
  facts: z.array(z.object({ id: z.string(), text: z.string() })),
  shots: z.array(z.object({ beat: z.string(), lines: z.array(Line) })),
});
const script = Script.parse(read('script.json'));
const said = script.shots.flatMap((s) => s.lines.map((l) => l.text));

interface Shot {
  background: string;
  stop: unknown;
  view: string;
  uses: string[];
  carry: { thing?: string; label?: string; scale?: number; x?: number; y?: number }[];
  chart?: object | undefined;
  idea: string;
  moved?: string;
}
const CHART = {
  x: { name: 'OXYGEN PRESSURE', low: 'LOW', high: 'HIGH' },
  y: { name: 'OXYGEN BOUND', low: 'NONE', high: 'ALL' },
  lines: [{ shape: 's-curve' }],
};
const HERO = [{ thing: 'hero', x: 540, y: 980, scale: 0.9 }];
// a storyboard for the recorded script; change: [shot, what differs]
function storyboard(...change: [number, Partial<Shot>][]) {
  const place = ['lung_capillary', 'active_tissue'];
  const at = [0, 0, 1, 1, 1, 2, 2, 2, 2, 0];
  const views = ['wide', 'middle', 'middle', 'close', 'middle', 'wide', 'close', 'middle', 'wide', 'wide']; // prettier-ignore
  const shots: Shot[] = at.map((stop, i) => ({
    background: place[stop === 2 ? 1 : 0] ?? '',
    stop,
    view: views[i] ?? 'wide',
    uses: ['hero'],
    carry: [],
    idea: 'the hero changes',
    ...(i === 8 ? { chart: CHART } : {}),
  }));
  for (const [n, more] of change) Object.assign(shots[n - 1] ?? {}, more);
  return {
    style: {
      palette: { ...ROLE_COLOURS } as Record<string, string>,
      backgrounds: place.map((name) => ({ name, description: name.replace('_', ' ') })),
    },
    assets: [{ id: 'hero', w: 720, h: 700 }],
    journey: ['LUNGS', 'TISSUE'],
    shots,
  };
}
const checks = {
  'hero width': '0.5 - 0.85',
  'puzzle hero width': '0.33 - 0.42',
  'chart hero width': '0.35 - 0.6',
  'close hero width': '0.9 - 1.9',
};
const ON = { journey: true, charts: true, view: true, labels: true, checks };
type Plan = ReturnType<typeof storyboard>;
const repair = (p: Plan) => repairPlan(p, script.shots, ON);
const problems = (p: Plan) => [
  ...journeyErrors(p, said),
  ...viewErrors(p),
  ...roleErrors(p.style.palette),
  ...chartErrors(p.shots, { lines: said, facts: script.facts.map((f) => f.text), max: 1 }),
];

await test('every storyboard the run was refused for is repaired in code and then passes', () => {
  const good = storyboard();
  assert.deepEqual(repair(good), []);
  assert.deepEqual(problems(good), []);
  const tries: Record<string, [[number, Partial<Shot>][], RegExp[]]> = {
    'try 1: the chart at stop 0, a tissue shot in the lungs, two carries over a change of view': [
      [
        [8, { background: 'lung_capillary' }],
        [7, { stop: 0 }],
        [1, { carry: HERO }],
        [3, { carry: HERO }],
      ],
      [
        /shot 7's stop was 0 in the middle of the way, now 2 \("TISSUE"\)/,
        /shot 8 is at stop 2 \("TISSUE"\) but was on "lung_capillary", now on "active_tissue"/,
        /shot 1 carried "hero" into shot 2, now nothing \(its view is "wide", the next one's "middle"\)/,
        /shot 3 carried "hero" into shot 4, now nothing/,
      ],
    ],
    'try 2: the chart between two stops, and the last shot away from the first': [
      [
        [9, { stop: 0, background: 'lung_capillary' }],
        [10, { background: 'active_tissue', stop: 2 }],
      ],
      [/shot 10 \(the last\) was on "active_tissue", now on "lung_capillary"/],
    ],
    'tries 3 and 4: the chart at the tissue but on the lungs': [
      [[9, { background: 'lung_capillary' }]],
      [/shot 9 is at stop 2 \("TISSUE"\) but was on "lung_capillary", now on "active_tissue"/],
    ],
  };
  for (const [name, [change, logs]] of Object.entries(tries)) {
    const p = storyboard(...change);
    assert.notDeepEqual(problems(p), [], name);
    const log = repair(p).join('\n');
    for (const re of logs) assert.match(log, re, name);
    assert.deepEqual(problems(p), [], `${name}\n${log}`);
    assert.deepEqual(p.journey, ['LUNGS', 'TISSUE'], name);
    assert.deepEqual(repair(p), [], `${name}: nothing is left to repair`);
  }
});

await test('a stop between two others joins the step it belongs to; stops given as names, twice or for nothing are put right', () => {
  // shot 6 opens the second step, so it goes forward; shot 5 closes the first one, so it stays
  const gaps = storyboard([5, { stop: 0 }], [6, { stop: undefined }]);
  repair(gaps);
  assert.deepEqual(
    gaps.shots.map((s) => s.stop),
    [0, 0, 1, 1, 1, 2, 2, 2, 2, 0],
  );
  assert.deepEqual(problems(gaps), []);
  const named = storyboard([3, { stop: 'lungs' }], [6, { stop: 'Tissue' }], [7, { stop: '2' }]);
  repair(named);
  assert.deepEqual(problems(named), []);
  const extra = { ...storyboard(), journey: ['LUNGS', 'TISSUE', 'Lungs', 'BLOOD'] };
  const log = repair(extra).join('\n');
  assert.match(log, /"Lungs" named twice, now one stop/);
  assert.match(log, /no shot happens at "BLOOD", taken out/);
  assert.deepEqual(extra.journey, ['LUNGS', 'TISSUE']);
  assert.deepEqual(problems(extra), []);
});

await test('a stop that loses a shared background takes the one that names it; a chart on its own ground leaves the way', () => {
  const same = storyboard(...[6, 7, 8, 9].map((n): [number, Partial<Shot>] => [n, { background: 'lung_capillary' }])); // prettier-ignore
  repair(same);
  assert.deepEqual(
    same.shots.slice(5, 9).map((s) => s.background),
    Array(4).fill('active_tissue'),
  );
  assert.deepEqual(problems(same), []);
  const plain = storyboard([9, { background: 'plain' }]);
  plain.style.backgrounds.push({ name: 'plain', description: 'no place' });
  assert.match(repair(plain).join('\n'), /on a ground of its own \("plain"\), so its stop is 0/);
  assert.equal(plain.shots[8]?.background, 'plain');
  assert.deepEqual(problems(plain), []);
});

await test('views, carries, colours and small chart slips are repaired', () => {
  const p = storyboard(
    [3, { view: 'middle' }],
    [4, { view: 'middle' }],
    [7, { view: 'far away' }],
    [9, { view: 'close' }],
  );
  assert.match(viewErrors(p).join('\n'), /shot 7 needs "view"/);
  repair(p);
  assert.deepEqual(viewErrors(p), []);
  assert.equal(p.shots[6]?.view, 'close', 'the "why" shot');
  // a carry no drawing can keep: a small hero, a size that changes at the cut, a label nobody says
  const c = storyboard(
    [5, { view: 'wide' }],
    [6, { view: 'middle', carry: [{ ...HERO[0], scale: 0.28 }] }],
    [7, { view: 'middle' }],
    [2, { carry: HERO }],
    [8, { view: 'wide', carry: [{ label: 'PLATEAU', x: 540, y: 600 }] }],
  );
  const log = repair(c).join('\n');
  assert.match(log, /only 202 px wide \(at least 540\): dropped/);
  assert.match(log, /at another size \(0.33 - 0.42 and 0.5 - 0.85 of the frame\): dropped/);
  assert.match(log, /the label "PLATEAU", which its lines never say: dropped/);
  assert.deepEqual(problems(c), []);
  const kept = storyboard([8, { view: 'middle' }], [7, { view: 'middle', carry: HERO }]);
  repair(kept);
  assert.deepEqual(kept.shots[6]?.carry, HERO, 'a carry both shots can show stays');
  const dull = storyboard();
  Object.assign(dull.style.palette, { hero: 'orange', hero2: undefined });
  assert.match(
    repair(dull).join('\n'),
    /not all there \(hero orange, follow #ffc61a\), now the template.s first palette: hero #3f46c8, hero2 #5b7cf0/,
  );
  const alike = storyboard();
  Object.assign(alike.style.palette, { hero: '#ffb020' });
  assert.match(repair(alike).join('\n'), /too alike, so every job takes the template's own colour/);
  for (const q of [dull, alike]) assert.deepEqual(roleErrors(q.style.palette), []);
  const places = [{ name: 'TISSUE', at: 0.05 }, { name: 'LUNGS', at: 0.2 }]; // prettier-ignore
  const half = { x: { name: 'OXYGEN PRESSURE', places }, y: CHART.y, lines: CHART.lines };
  const chart = storyboard([9, { chart: half }]);
  assert.match(repair(chart).join('\n'), /no "low" end on "x", now "LOW"/);
  assert.deepEqual(problems(chart), []);
});

// re-review of 1c24b6d: spinewhy.txt allows a step without a "why", the settled block then had no "close" view, and a model that copied it
// was refused four times. Every story the spine step may hand over is tried here with a model that copies the block word for word
await test('a model that copies the settled fields always passes, whatever beats the story has', () => {
  const STEPS = [
    ['show', 'why', 'so'],
    ['show', 'why'],
    ['show', 'so'],
  ];
  const ways = [0, 1, 2].flatMap((a) => [[a], ...[0, 1, 2].flatMap((b) => [[a, b], ...[0, 1, 2].map((c) => [a, b, c])])]); // prettier-ignore
  let n = 0;
  for (const way of ways)
    for (const open of [['question'], ['question', 'puzzle'], ['question', 'meet', 'puzzle']])
      for (const end of [['answer'], ['picture', 'answer']])
        for (const places of [true, false]) {
          const names = places ? ['OVEN', 'SHELF', 'TABLE'] : ['', '', ''];
          const step = way.flatMap((k, i) => (STEPS[k] ?? []).map((beat) => ({ beat, place: names[i] ?? '' }))); // prettier-ignore
          const story = [...open.map((beat) => ({ beat })), ...step, ...end.map((beat) => ({ beat }))]; // prettier-ignore
          const block = planStart(story, { journey: true, view: true, charts: true });
          const journey = JSON.parse(/"journey": (\[.*\])/.exec(block)?.[1] ?? '[]') as string[];
          const shots = block
            .split('\n')
            .filter((l) => l.startsWith('shot '))
            .map((l) => {
              const stop = Number(/"stop": (\d)/.exec(l)?.[1] ?? 0);
              const view = /"view": "(\w+)"/.exec(l)?.[1] ?? '';
              const pic = l.includes('"chart": {');
              return { stop, view, background: pic ? 'plain' : stop ? `bg${String(stop)}` : 'room', uses: ['hero'], chart: pic ? CHART : null }; // prettier-ignore
            });
          const p = { journey, shots, assets: [{ id: 'hero', w: 720, h: 700 }] };
          const at = JSON.stringify(story.map((s) => s.beat));
          assert.equal(shots.length, story.length);
          assert.deepEqual(viewErrors(p), [], at);
          if (places) assert.deepEqual(journeyErrors(p, ['oven, shelf, table']), [], at);
          assert.equal(repairPlan({ ...p, style: {} }, story, { view: true }).length, 0, at);
          n++;
        }
  assert.equal(n, 39 * 12);
});

await test('the close view falls back from "why" to "so" and "show", and no views can end a run', () => {
  const views = (p: Plan) => p.shots.map((s) => s.view);
  const far = (more: [number, Partial<Shot>][]) =>
    storyboard([4, { view: 'middle' }], [7, { view: 'middle' }], [3, { view: 'wide' }], ...more);
  // the beats of the recorded script: question, puzzle, show, why, so, show, why, so, picture, answer
  const beats = script.shots.map((s) => s.beat);
  assert.deepEqual([beats[3], beats[6], beats[4]], ['why', 'why', 'so']);
  const charts = far([[4, { chart: CHART }], [7, { chart: CHART }]]); // prettier-ignore
  repair(charts);
  assert.equal(views(charts).indexOf('close'), 4, 'both "why" shots are charts: the first "so"');
  const away = far([[4, { uses: ['runner'] }], [7, { uses: [] }], [5, { uses: [] }], [8, { uses: [] }]]); // prettier-ignore
  repair(away);
  assert.equal(views(away).indexOf('close'), 2, 'the hero is only in the "show" shots');
  for (const p of [charts, away]) assert.deepEqual(viewErrors(p), []);
  // settlePlan has the last word: any views become ones that hold, and nothing is carried between two sizes
  const on = { view: true, checks, story: script.shots };
  for (const view of ['close', 'wide', 'middle', '', 'far']) {
    const p = storyboard(...script.shots.map((_, i): [number, Partial<Shot>] => [i + 1, { view, carry: HERO }])); // prettier-ignore
    settlePlan(p, on);
    assert.deepEqual(viewErrors(p), [], view);
  }
});

await test('small slips of the form are put right: states, the hero first, names, the last shot', () => {
  const p = storyboard(
    [4, { background: 'Lung Capillary' }],
    [10, { carry: [{ ...HERO[0], scale: 0.1 }] }],
  );
  const asset = (id: string, kind: string, description: string, states: object[] = []) => ({ id, kind, description, states, params: [{ name: 'state' }], w: 720, h: 700 }); // prettier-ignore
  const more = {
    ...p,
    subject: { name: 'hero', asset: 'hero' },
    assets: [
      asset('cell', 'prop', 'a cell', [{ param: 'state', value: 'open', filled: 2 }, { filled: 3 }]), // prettier-ignore
      ...p.assets,
    ],
  };
  const small = () => carriedHeroErrors({ assets: p.assets, shots: p.shots.map((q) => ({ carry: q.carry })) }, [0.5, 0.85]); // prettier-ignore
  assert.notDeepEqual(small(), []);
  const log = repairPlan(more, script.shots, ON).join('\n');
  assert.deepEqual(more.assets[1], asset('cell', 'prop', 'a cell', [{ state: 'open', filled: 2 }, { filled: 3 }])); // prettier-ignore
  assert.match(log, /its states were written as "param" and "value", now/);
  assert.match(log, /"hero" was number 2 in "assets", now first/);
  assert.equal(p.shots[3]?.background, 'lung_capillary');
  assert.equal(p.shots[9]?.carry, undefined, 'nothing is carried out of the last shot');
  assert.deepEqual(small(), []);
  // what nobody can place is not carried, and that is no reason to ask again
  for (const c of [
    { thing: 'moon', x: 1, y: 1, scale: 1 },
    { thing: 'hero', scale: 1 },
    { label: '', x: 1, y: 1 },
  ]) {
    // prettier-ignore
    const q = storyboard([7, { view: 'middle', carry: [c] }]);
    repair(q);
    assert.deepEqual(q.shots[6]?.carry, [], JSON.stringify(c));
  }
});

await test('a "character" becomes a "prop" only when its own name says it is a thing', () => {
  const kinds = (id: string, description: string) => {
    const p = { ...storyboard(), assets: [{ id, kind: 'character', description, w: 1, h: 1 }] };
    repairPlan(p, script.shots, { ink: true });
    return p.assets[0]?.kind;
  };
  for (const [id, about] of [
    ['haemoglobin', 'Four lobes around a pocket.'],
    ['red_blood_cell', 'A wide disc without making it resemble an eye.'],
    ['carrier', 'A single large haemoglobin molecule built from four lobes.'],
    ['kettle', 'A round kettle, no drawn face.'],
  ])
    assert.equal(kinds(id ?? '', about ?? ''), 'prop', id);
  for (const [id, about] of [
    ['spider', 'A garden spider on its web.'],
    ['mosquito', 'A mosquito from the side.'],
    ['octopus', 'An octopus.'],
    ['gecko', 'A gecko on a pipe.'],
    ['snake', 'A long snake.'],
    ['whale', 'A blue whale.'],
    ['surgeon', 'A surgeon holding a pipe.'],
    ['runners', 'Two runners on a track.'],
    ['pump_attendant', 'Someone at a pump.'],
    ['white_cell', 'A round cell with a face and two arms.'],
  ])
    assert.equal(kinds(id ?? '', about ?? ''), 'character', id);
});

await test('a shot put on another background remembers the old one, for the shot request', () => {
  const p = storyboard([9, { background: 'lung_capillary' }]);
  repair(p);
  assert.deepEqual(
    p.shots.map((s) => s.moved),
    [...Array<undefined>(8), 'lung_capillary', undefined],
  );
});

await test('a way that cannot be repaired goes without its strip, and a bad chart without its chart', () => {
  // only one background for both stops: code has nothing to put the second one on
  const one = storyboard(...[6, 7, 8, 9].map((n): [number, Partial<Shot>] => [n, { background: 'lung_capillary' }])); // prettier-ignore
  one.style.backgrounds.pop();
  repair(one);
  assert.match(
    journeyErrors(one, said).join('\n'),
    /"LUNGS" and "TISSUE" are both on the background "lung_capillary" \(shots 3, 4, 5 and shots 6, 7, 8, 9\).*change "background" in shots 6, 7, 8, 9 to one that shows "TISSUE"/,
  );
  const settle = { journey: true, charts: true, said, facts: [], max: 1 };
  assert.match(
    settlePlan(one, settle).join('\n'),
    /the way does not hold.*so this Reel has no strip/,
  );
  assert.deepEqual(problems(one), []);
  // #176: a bad "means" or "marks" costs only that text, and a place that only repeats an axis end costs the places and the dot, not the chart
  const wordy = storyboard([9, { chart: { ...CHART, means: 'one two three four five six seven eight nine ten eleven twelve thirteen', marks: ['A B C D E F', 'GOOD'] } }]); // prettier-ignore
  assert.match(
    settlePlan(wordy, settle).join('\n'),
    /"means" was not one sentence.*"marks" were not two labels/s,
  );
  const kept = wordy.shots[8]?.chart as { means?: string; marks?: string[] } | undefined;
  assert.ok(kept && kept.means === undefined && kept.marks === undefined);
  const repeats = storyboard([9, { chart: { ...CHART, dot: 'HERO', x: { ...CHART.x, places: [{ name: CHART.x.high, at: 0.8 }, { name: 'ELSEWHERE', at: 0.2 }] } } }]); // prettier-ignore
  assert.match(settlePlan(repeats, settle).join('\n'), /only repeated an end of the bottom axis/);
  const left = repeats.shots[8]?.chart as { dot?: string; x?: { places?: unknown } } | undefined;
  assert.ok(left && left.dot === undefined && left.x?.places === undefined);
  // a name the Reel does not say stays on the chart; a chart without a curve goes, and the shot shows the thing itself
  const unsaid = storyboard([9, { chart: { ...CHART, y: { ...CHART.y, name: 'SATURNS' } } }]);
  assert.deepEqual(settlePlan(unsaid, settle), []);
  assert.ok(unsaid.shots[8]?.chart);
  for (const more of [
    { chart: { ...CHART, lines: [{}] } },
    { chart: undefined, idea: 'a line graph of it' },
  ]) {
    // prettier-ignore
    const p = storyboard([9, more]);
    assert.match(settlePlan(p, settle).join('\n'), /shot 9: its chart cannot be drawn/);
    assert.equal(p.shots[8]?.chart, undefined);
    assert.deepEqual(problems(p), []);
  }
  const two = storyboard([6, { chart: CHART }]);
  assert.match(settlePlan(two, settle).join('\n'), /shot 9: one chart too many/);
});

await test('the colours a repair falls back on are the template’s own', () => {
  const md = readFileSync(new URL('../templates/breakdown-explainer.md', import.meta.url), 'utf8');
  for (const [job, colour] of Object.entries(ROLE_COLOURS))
    assert.match(md, new RegExp(`\\b${job} ${colour}\\b`));
});

await test('the recorded textbook story is sent back softly; the approved one is not', () => {
  const brief = 'How haemoglobin catches oxygen and lets it go. How blood loads oxygen in the lungs, unloads it in active tissue, and changes its behaviour when conditions shift.'; // prettier-ignore
  const sheet = { facts: script.facts };
  const spine = stepErrors(read('spine.json'), 3, 6);
  assert.match(spine.map(String).join('\n'), /"why" holds two reasons joined by "while"/);
  assert.doesNotMatch(spine.map(String).join('\n'), /facts, at most/, 'seven facts for six pass');
  const words = textbookErrors(script.shots, sheet, brief);
  assert.match(words.map(String).join('\n'), /"releases", "pressure", "affinity"/);
  const room = roomErrors(script.shots, 14);
  assert.match(room.map(String).join('\n'), /shot 1 and shot 10 never say "you" or "your"/);
  for (const e of [...spine, ...words, ...room])
    assert.equal((e as { soft?: boolean }).soft, true, String(e));
  // the two scripts the template holds up as its reference pass every one of them, and neither is this run's topic to copy from
  const md = readFileSync(
    new URL('../templates/breakdown-explainer.md', import.meta.url),
    'utf8',
  ).split(/\r?\n/);
  for (const name of ['Reference: copy', 'The same shape for a machine']) {
    const text = md[md.findIndex((l) => l.startsWith(name)) + 1] ?? '';
    const shots = [...text.matchAll(/"([^"]+)"/g)].map((m) => ({
      lines: [{ who: 'narrator', text: m[1] ?? '' }],
    }));
    assert.ok(shots.length >= 6, name);
    assert.doesNotMatch(text, /oxygen|blood/i, name);
    assert.deepEqual(textbookErrors(shots, sheet, brief).map(String), [], name);
    assert.deepEqual(roomErrors(shots, 14).map(String), [], name);
  }
});

await test('#166: a plain template (no switches) gets the form repairs and no colours', () => {
  const p = {
    ...storyboard(),
    style: { palette: { hero: '#123456' }, backgrounds: [{ name: 'room' }] },
  };
  p.shots.forEach((s) => {
    s.background = ' Room ';
  });
  const log = repairPlan(p, script.shots, {}).join('\n');
  assert.match(log, /background/);
  assert.equal(p.style.palette.hero, '#123456');
});
