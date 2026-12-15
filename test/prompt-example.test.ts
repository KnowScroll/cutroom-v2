// cutroom-v2 #141: every field a template needs stands in the example JSON the model copies, and no line of a prompt says the opposite
// of the template (engine/prompt_example.mjs). The fixture is run 20261213-183155: a storyboard that filled in the old example
// and left out "stop" and "view" everywhere and half of the palette.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { roleErrors, withoutGraph } from '../engine/plan_checks.mjs';
import { missingFields, planStart, repairPlan, storyWay } from '../engine/plan_repair.mjs';
import { baseFor, promptFor, swapText } from '../engine/prompt_example.mjs';
import { focusErrors, stepErrors, wantsPicture } from '../engine/writer.mjs';

const root = join(import.meta.dirname, '..');
const read = (f: string) => readFileSync(join(root, f), 'utf8').replace(/\r\n/g, '\n');
const prompt = (step: string) => read(`engine/prompts/${step}.txt`);
const ON = { onewhy: true, journey: true, charts: true, view: true, ink: true };
const STEPS = readdirSync(join(root, 'engine/prompts')).map((f) => f.replace('.txt', ''));
const BASE = Object.fromEntries(
  read('templates/_base.md')
    .split(/^## /m)
    .slice(1)
    .map((s) => [s.split('\n')[0] ?? '', s]),
);

await test('a template without these checks gets every prompt and base section unchanged', () => {
  for (const step of STEPS)
    for (const on of [undefined, null, {}, { onewhy: false, ink: false }])
      assert.equal(promptFor(step, prompt(step), on), prompt(step), step);
  for (const [k, text] of Object.entries(BASE)) assert.equal(baseFor(k, text, {}), text, k);
});

await test('every line the swaps name is still in the prompts, and a lost one throws', () => {
  for (const step of STEPS) assert.doesNotThrow(() => promptFor(step, prompt(step), ON), step);
  for (const [k, text] of Object.entries(BASE)) assert.doesNotThrow(() => baseFor(k, text, ON), k);
  for (const step of [
    'plan',
    'spine',
    'script',
    'facts',
    'viewer',
    'factcheck',
    'kit',
    'draw',
    'shot',
    'sheet',
  ])
    assert.notEqual(promptFor(step, prompt(step), ON), prompt(step), step);
  assert.throws(() => promptFor('plan', 'another text', ON), /no longer/);
  assert.throws(() => swapText('x', 'a a', [['a', 'b']]), /2 times/);
});

await test('the plan example holds every field of the template, with a value and at its place', () => {
  const text = promptFor('plan', prompt('plan'), ON);
  const shot = text.slice(text.indexOf('"shots": ['), text.indexOf('"shots" has exactly'));
  for (const f of [/"stop": 1,/, /"view": "middle",/, /"chart": null,/, /"low": "NONE"/])
    assert.match(shot, f);
  assert.match(text.slice(0, text.indexOf('"assets"')), /"journey": \["DISC", "SWITCH"\]/);
  // #155: the example's first stop stands on the RIGHT of the bottom axis, and "at" is explained as an amount, not the visiting order
  const chart = JSON.parse(
    /instead: (\{.*?\}\)?); "at" says/.exec(text)?.[1]?.replace(/\)$/, '') ?? 'null',
  ) as {
    x: { places: { name: string; at: number }[] };
  };
  assert.deepEqual(
    chart.x.places.map((q) => q.name),
    ['DISC', 'SWITCH'],
  );
  assert.ok((chart.x.places[0]?.at ?? 0) > (chart.x.places[1]?.at ?? 1));
  assert.match(
    text,
    /"at" says how much of the bottom axis is in that place, never the order of the visit/,
  );
  const palette = /"palette": (\{[^}]*\})/.exec(text)?.[1] ?? '';
  assert.deepEqual(roleErrors(JSON.parse(palette) as Record<string, string>), []);
  assert.match(text, /"states": \[ \{"seats": 0\}, \{"seats": 4\} \]/);
  assert.doesNotMatch(text, /"param": value|"name": "param"/);
  assert.match(text, /"font": "Nunito"/);
  assert.doesNotMatch(text, /"accent"|pick ONE distinctive art style/);
});

await test('the spine, facts and script examples ask one question about the viewer', () => {
  const spine = promptFor('spine', prompt('spine'), ON);
  assert.match(spine, /"place": "HANDLE"/);
  const why = /"why": "([^"]+)"/.exec(spine)?.[1] ?? '';
  const question = /"question": "([^"]+)"/.exec(spine)?.[1] ?? '';
  assert.deepEqual(
    focusErrors({ question, why, shots: [] }),
    [],
    'the example passes its own check',
  );
  assert.doesNotMatch(stepErrors({ why, shots: [] }, 3).join('\n'), /two reasons/);
  for (const step of ['spine', 'facts', 'script'])
    assert.doesNotMatch(
      promptFor(step, prompt(step), ON),
      /the request's own question when it asks one|answers the request as asked/,
    );
  assert.match(promptFor('viewer', prompt('viewer'), ON), /parts the reel leaves out are no fault/);
  assert.match(promptFor('factcheck', prompt('factcheck'), ON), /QUOTED: the line's own words/);
  assert.match(prompt('factcheck'), /QUOTED: the line's own words/); // every template, no switch
});

await test('nothing the kit, asset and shot steps read asks for what the look forbids', () => {
  for (const step of ['kit', 'draw', 'shot']) {
    const text = promptFor(step, prompt(step), ON);
    assert.doesNotMatch(
      text,
      /with a contact shadow|a contact shadow when|grain, vignette, scanlines|Stick people/,
      step,
    );
  }
  for (const k of ['look', 'motion', 'assets', 'shots'])
    assert.doesNotMatch(
      baseFor(k, BASE[k] ?? '', ON),
      /drifting particles|vignette|contact shadow|blur trails|3 values/,
      k,
    );
});

await test('no shot is told to draw a route, and no example answers the topic this template is tried on', () => {
  const shots = withoutGraph(baseFor('shots', BASE.shots ?? '', ON));
  assert.match(shots, /A journey from one place to another is the strip along the top/);
  assert.doesNotMatch(shots + promptFor('shot', prompt('shot'), ON), /h\.route/);
  for (const f of ['scriptwhy', 'spinewhy', 'factswhy'])
    assert.doesNotMatch(prompt(f), /oxygen|haemoglobin|blood|lung/i, f);
  const story = read('templates/breakdown-explainer.md').split('## story')[1]?.split('\n## ')[0];
  assert.doesNotMatch(story ?? '', /"[^"]*(drops? (its|their) oxygen|shape changes)/i);
  // the chart stands on a quiet ground
  assert.match(read('templates/breakdown-explainer.md'), /behind a chart: .*one flat field/);
});

const run = (f: string): unknown => JSON.parse(read(`test/fixtures/empty-fields-run/${f}.json`));
interface Shot {
  beat: string;
  place?: string;
  lines: { text: string }[];
}
interface Plan {
  journey?: string[];
  style: { palette: Record<string, string> };
  assets: { id: string; kind: string }[];
  shots: { stop?: number; view?: string; background: string }[];
}
const on = { journey: true, charts: true, view: true, ink: true };

await test('replay: fields left out of every shot are asked for once with the JSON to add, then filled from the backgrounds', () => {
  const story = (run('script') as { shots: Shot[] }).shots;
  const p = run('plan') as Plan;
  const asked = missingFields(p, story, on).join('\n');
  assert.match(
    asked,
    /no shot has a "stop".*shot 3: "stop": 1;.*shot 6: "stop": 2;.*shot 9: "stop": 0/,
  );
  assert.match(asked, /no shot has a "view".*shot 4: "view": "close"/);
  assert.match(asked, /style\.palette has no "hero".*"hero":"#8c2f93"/);
  repairPlan(p, story, on);
  assert.deepEqual(p.journey, ['LUNGS', 'MUSCLE'], 'the strip stays, with names that fit it');
  assert.deepEqual(
    p.shots.map((s) => s.stop),
    [0, 0, 1, 1, 1, 2, 2, 2, 0],
  );
  const { hero, hero2, follow } = p.style.palette;
  assert.deepEqual([hero, hero2, follow], ['#8c2f93', '#b667c4', '#35b6e8'], 'one whole palette');
  assert.ok(
    p.assets.every((a) => a.kind === 'prop'),
    'a molecule is no character',
  );
  assert.deepEqual(missingFields(p, story, on), []);
});

await test('one shot without its field is a slip to repair, not a question', () => {
  const story = (run('script') as { shots: Shot[] }).shots;
  const p = run('plan') as Plan;
  repairPlan(p, story, on);
  delete p.shots[3]?.stop;
  delete p.shots[4]?.view;
  assert.deepEqual(missingFields(p, story, on), []);
  repairPlan(p, story, on);
  assert.equal(p.shots[3]?.stop, 1);
});

await test('the places of the spine settle the way before the plan is asked for', () => {
  const beats = ['question', 'puzzle', 'show', 'why', 'show', 'so', 'answer'];
  const story = (...places: string[]) =>
    beats.map((beat, i) => ({ beat, place: places[i] ?? '', lines: [{ text: 'x' }] }));
  const two = story('', '', 'lungs', '', 'muscle');
  assert.deepEqual(storyWay(two), { journey: ['LUNGS', 'MUSCLE'], stops: [0, 0, 1, 1, 2, 2, 0] });
  assert.match(
    planStart(two, on),
    /"journey": \["LUNGS","MUSCLE"\]\nshot 1: "stop": 0, "view": "wide"/,
  );
  assert.equal(storyWay(story()), null, 'nothing known, nothing claimed');
  assert.deepEqual(storyWay(story('', '', 'handle', '', 'handle'))?.journey, [], 'one place');
  assert.equal(planStart(two, {}), '');
});

await test('the spine is asked about the viewer, and a second topic in three shots is named', () => {
  const sp = run('spine') as { question: string; why: string; shots: { point: string }[] };
  const errs = focusErrors(sp, 'How haemoglobin catches oxygen and lets it go').join('\n');
  assert.match(errs, /asks about the subject, not the viewer/);
  assert.match(errs, /"carbon dioxide" is in the points of \d shots/);
  assert.ok(focusErrors(sp).every((e) => (e as unknown as { soft?: boolean }).soft));
  const curve = {
    facts: [{ text: 'The curve is S-shaped' }, { text: 'It levels off near the top' }],
  };
  assert.equal(wantsPicture(curve, 75), true);
  assert.equal(wantsPicture(curve, 45), false, 'no room');
  assert.equal(wantsPicture({ facts: [{ text: 'A disc bends' }] }, 75), false);
});

await test('#176: a plan whose chart is the simple one is not asked for "means" and "marks"', () => {
  const story = (run('script') as { shots: Shot[] }).shots;
  const p = run('plan') as Plan & { shots: { chart?: object }[] };
  repairPlan(p, story, on);
  const chart: { simple?: object; x: { name: string } } = { x: { name: 'A' } };
  (p.shots[8] as { chart?: object }).chart = chart;
  assert.match(missingFields(p, story, on).join('\n'), /has no "means" or no two "marks"/);
  chart.simple = { marks: [], says: '' };
  assert.doesNotMatch(missingFields(p, story, on).join('\n'), /"means"/);
});
