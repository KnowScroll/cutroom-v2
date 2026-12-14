// cutroom-v2 #172: a template's own plan example ("## example") and the one-why check with the template's own beats ("steps: ...").
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { beatNames, exampleErrors, promptFor, templateExample } from '../engine/prompt_example.mjs';
import { stepErrors, stepsFor } from '../engine/writer.mjs';
import { PATCHABLE_SECTIONS, sectionsOf } from '../src/templates.ts';

const root = join(import.meta.dirname, '..');
const read = (f: string) => readFileSync(join(root, f), 'utf8').replace(/\r\n/g, '\n');
const STEPS = readdirSync(join(root, 'engine/prompts')).map((f) => f.replace('.txt', ''));
const NAMES = readdirSync(join(root, 'templates'))
  .filter((f) => f.endsWith('.md') && !f.startsWith('_'))
  .map((f) => f.slice(0, -3));
const list = (s?: string) =>
  (s ?? '')
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
// the texts of an example that no other step may hold: each asset's description and the shot's idea (ids are ordinary words)
const leaks = (prompt: string, ex: NonNullable<ReturnType<typeof templateExample>>) =>
  [...[ex.asset].flat().map((a) => a.description), ex.shot.idea].filter((t) => prompt.includes(t));
// the engine's ADDS() (asset_reel.mjs) for a template file
function onOf(name: string) {
  const own = sectionsOf(read(`templates/${name}.md`));
  const ck: Record<string, string> = {};
  for (const l of (own.get('checks') ?? '').split('\n')) {
    const m = /^\s*-?\s*([a-z ]+?)\s*:\s*(.+?)\s*$/i.exec(l);
    if (m?.[1] !== undefined && m[2] !== undefined) ck[m[1].toLowerCase()] = m[2];
  }
  const on = {
    onewhy: (ck['story'] ?? '').toLowerCase() === 'one why',
    journey: ck['journey'] === 'strip',
    charts: ck['charts'] === 'explained',
    view: Boolean(ck['close hero width']),
    ink: ck['drawing'] === 'ink',
    example: templateExample(name, own.get('example') ?? ''),
    names: {
      beats: list(ck['beats']),
      required: list(ck['required beats']),
      steps: list(ck['steps']),
    },
  };
  return { on, ck, own };
}

await test("the example of every template that has one passes the template's own plan checks", () => {
  const have = NAMES.filter((n) => onOf(n).on.example);
  assert.ok(have.includes('kurzgesagt'), 'kurzgesagt is the first template with an example');
  for (const n of have) {
    const { on, ck } = onOf(n);
    assert.ok(on.example);
    assert.deepEqual(exampleErrors(on.example, ck), [], n);
  }
});

await test('a plan example that is invalid or lacks a part throws with the template name', () => {
  const good = JSON.parse(
    sectionsOf(read('templates/kurzgesagt.md')).get('example') ?? '{}',
  ) as Record<string, Record<string, unknown>>;
  assert.throws(() => templateExample('mine', '{not json'), /template "mine".*not valid JSON/);
  assert.throws(() => templateExample('mine', '[]'), /template "mine"/);
  for (const [part, key] of [
    ['style', 'palette'],
    ['asset', 'states'],
    ['shot', 'demo'],
    ['shot', 'idea'],
  ] as const) {
    const bad = structuredClone(good);
    bad[part] = Object.fromEntries(Object.entries(bad[part] ?? {}).filter(([k]) => k !== key));
    assert.throws(
      () => templateExample('mine', JSON.stringify(bad)),
      new RegExp(`template "mine".*"${part}\\.${key}"`),
    );
  }
  assert.equal(templateExample('mine', '  '), null);
});

await test("the plan prompt shows the template's own example, with its short notes; others get the same prompt as before", () => {
  const plan = read('engine/prompts/plan.txt');
  const { on } = onOf('kurzgesagt');
  const text = promptFor('plan', plan, on);
  for (const s of [
    '"violet star field"',
    '"Selawik"',
    '"tag_giraffe": "#eba002"',
    '"id": "giraffe"',
    '"w": 800, "h": 800',
    'VIEW: inside',
    '"sfx": [{"line": 2, "at": "start", "offset": 0.4, "kind": "pop"}]   (one entry is',
  ])
    assert.ok(text.includes(s), s);
  assert.ok(text.includes('(2 to 5)'), 'the note on the backgrounds stays');
  assert.ok(text.includes('(1 to 3 example parameter sets'), 'the note on the states stays');
  assert.ok(!text.includes('"palette": {"bg": "#hex"'));
  const none = { onewhy: false, ink: false, example: null }; // a template with no checks of this kind and no example
  assert.equal(none.example, null);
  assert.equal(promptFor('plan', plan, none), plan);
  for (const s of STEPS)
    assert.equal(
      promptFor(s, read(`engine/prompts/${s}.txt`), {
        ...none,
        example: undefined,
        names: undefined,
      }),
      promptFor(s, read(`engine/prompts/${s}.txt`), none),
      s,
    );
});

await test("every step's request builds for every template, and the example reaches no step as prose", () => {
  for (const n of NAMES) {
    const { on } = onOf(n);
    for (const s of STEPS)
      assert.doesNotThrow(() => promptFor(s, read(`engine/prompts/${s}.txt`), on), `${n} ${s}`);
    if (on.example)
      for (const s of STEPS.filter((x) => x !== 'plan'))
        assert.deepEqual(
          leaks(promptFor(s, read(`engine/prompts/${s}.txt`), on), on.example),
          [],
          `${n} ${s}`,
        );
  }
  // the check can fail: a page that holds an example's text is found
  const ex = onOf('kurzgesagt').on.example;
  assert.ok(ex);
  assert.equal(leaks(`x ${ex.shot.idea} y`, ex).length, 1);
  for (const f of ['engine/asset_reel.mjs', 'engine/writer.mjs'])
    assert.doesNotMatch(read(f), /guide\([^)]*'example'/, f);
  assert.ok(!(PATCHABLE_SECTIONS as readonly string[]).includes('example'));
  assert.ok(sectionsOf(read('templates/kurzgesagt.md')).has('example'));
});

await test("one why with the template's own beats: the pages and the spine example name them", () => {
  const { on } = onOf('kurzgesagt');
  assert.deepEqual(beatNames(on.names), {
    first: 'hook',
    last: 'close',
    steps: ['step'],
    after: [],
    beats: on.names.beats,
  });
  const why = promptFor('spinewhy', read('engine/prompts/spinewhy.txt'), on);
  assert.match(why, /the "step" shots/);
  assert.doesNotMatch(why, /"show"|"so" shot|"picture" is an optional/);
  assert.doesNotMatch(
    promptFor('scriptwhy', read('engine/prompts/scriptwhy.txt'), on),
    /beat "picture"/,
  );
  assert.match(promptFor('spine', read('engine/prompts/spine.txt'), on), /"beat": "step",/);
  // breakdown-explainer's own beats are the default: every request is the same as without the beats
  const b = onOf('breakdown-explainer').on;
  assert.equal(beatNames(b.names), null);
  for (const s of STEPS)
    assert.equal(
      promptFor(s, read(`engine/prompts/${s}.txt`), b),
      promptFor(s, read(`engine/prompts/${s}.txt`), { ...b, names: undefined }),
      s,
    );
});

await test('kurzgesagt: three steps pass, four are refused, and "why" and "so" are not asked for', () => {
  const { on } = onOf('kurzgesagt');
  const own = { steps: on.names.steps, beats: on.names.beats };
  const spine = (beats: string[]) => ({
    why: 'The giraffe is taller than a door.',
    shots: beats.map((beat, i) => ({ beat, link: i ? 'so: next' : 'hook', device: 'compare' })),
  });
  const n = stepsFor(75, 3);
  assert.deepEqual(
    stepErrors(spine(['hook', 'yardstick', 'step', 'step', 'step', 'answer', 'close']), n, 0, own),
    [],
  );
  const four = stepErrors(
    spine(['hook', 'yardstick', 'step', 'step', 'step', 'step', 'answer', 'close']),
    n,
    0,
    own,
  );
  assert.equal(four.length, 1);
  assert.match(String(four[0]), /4 steps \(shots 3, 4, 5, 6 are "step"\), at most 3/);
  // without its own beats the engine still asks for "why" and "so" after a "show"
  assert.ok(stepErrors(spine(['question', 'show', 'answer']), 3).length > 0);
});

await test('a 3D example: two assets with look3d, size and parts, and no carry line', () => {
  const asset = {
    id: 'fox',
    kind: 'character',
    description:
      'A fox in a suit, about one and a third metres tall, with a bushy tail and a red tie.',
    w: 500,
    h: 900,
    animated: false,
    params: [],
    states: [{}],
    look3d: { ears: 'pointy', snout: 'long', tail: 'bushy', fur: 'ground', tie: 'accent' },
  };
  const subject = {
    id: 'speaker',
    kind: 'object',
    description:
      'A speaker box with a round grille, a cone behind it and a coil in the middle; stand-in text for a test only, the checks of the real 3D templates are in asset_reel.mjs and are not importable.',
    animated: false,
    params: [],
    states: [{}],
    size: [0.8, 1.2, 0.6],
    parts: ['cone', 'coil'],
  };
  const base = JSON.parse(
    sectionsOf(read('templates/kurzgesagt.md')).get('example') ?? '{}',
  ) as Record<string, Record<string, unknown>>;
  const shot: Record<string, unknown> = { ...base['shot'], uses: ['fox', 'speaker'] };
  delete shot['carry'];
  const style = { ...base['style'], font: 'Nunito', flags: { fox: 'red' } };
  const text = JSON.stringify({ style, asset: [asset, subject], shot });
  const ex = templateExample('threed', text);
  assert.ok(ex);
  assert.deepEqual(
    exampleErrors(ex, {}).filter((e) => !/words/.test(e)),
    [],
  );
  const out = promptFor('plan', read('engine/prompts/plan.txt'), { example: ex });
  const assets = out.slice(out.indexOf('"assets": ['), out.indexOf('"shots": ['));
  assert.equal(assets.match(/"id": "/g)?.length, 2);
  assert.ok(assets.indexOf('"id": "fox"') < assets.indexOf('"id": "speaker"'));
  assert.match(assets, /"look3d": \{"ears": "pointy"/);
  assert.match(assets, /"size": \[0.8, 1.2, 0.6\],\n\s+"parts": \["cone", "coil"\]\n/);
  assert.doesNotMatch(assets.slice(assets.indexOf('"id": "speaker"')), /"w":/);
  assert.doesNotMatch(
    out.slice(out.indexOf('"shots": ['), out.indexOf('"shots" has exactly')),
    /"carry"/,
  );
  assert.match(out, /"sfx": \[\{"line": 2.*\(one entry is/);
  assert.match(out, /"backgrounds": \[.*\], {3}\(2 to 5\)\n {4}"flags": \{"fox": "red"\}\n/);
  assert.throws(
    () =>
      templateExample(
        'threed',
        JSON.stringify({ style: base['style'], asset: [asset, subject, asset], shot }),
      ),
    /threed/,
  );
});

await test('the pages for a template with its own beats: no viewer-world line, no strip or chart lines without them; notes on carry and sfx', () => {
  const { on } = onOf('kurzgesagt');
  const why = promptFor('spinewhy', read('engine/prompts/spinewhy.txt'), on);
  assert.match(why, /show the same thing in the same place/);
  assert.doesNotMatch(why, /kettle|runner/);
  assert.match(why, /after the steps, in the beat where the template puts it/);
  assert.doesNotMatch(why, /the one before it/);
  const script = promptFor('scriptwhy', read('engine/prompts/scriptwhy.txt'), on);
  assert.match(script, /"inside the fridge"/);
  assert.doesNotMatch(script, /strip along the top/);
  const plan = promptFor('plan', read('engine/prompts/plan.txt'), on);
  assert.match(plan, /the template gives the art style, the palette and the font/);
  assert.match(plan, /"carry": \[.*\],? {3}\(a tag that stays is \{"label"/);
  assert.match(plan, /\(one entry is \{"line": 0, "at": "start", "offset": 0\.2, "kind": "pop"\}/);
  // a "picture" beat is a chart only with "charts: explained"
  const shots = [{ beat: 'picture', link: 'hook', device: 'process' }];
  const some = { why: 'one reason', shots };
  assert.deepEqual(stepErrors(some, 3, 0, { beats: ['picture'], charts: false }), []);
  assert.equal(stepErrors(some, 3, 0, { beats: ['picture'], charts: true }).length, 1);
});
