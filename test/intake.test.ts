import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { briefText, listTemplates, runIntake, type IntakeResult } from '../src/intake.ts';
import { createM3 } from '../src/minimax.ts';
import { syncTemplates } from '../src/templates.ts';
import { startFakeMiniMax, type Step } from './fixtures/fake-minimax.ts';

const usage = { input_tokens: 1000, output_tokens: 100 };
const answer = (o: Record<string, unknown>): Step => ({
  kind: 'stream',
  chunks: [JSON.stringify(o)],
  usage,
});
const base = {
  template: 'alpha',
  fit: 'good',
  reason: 'a fits',
  subject: 'the Sun, a star',
  subject_kind: 'data',
  covers: 'Alpha is for sizes',
  excludes: '',
  audience: 'curious teens',
  goal: 'know the size',
  tone: 'wry',
  seconds: 50,
};
const beta = { ...base, template: 'beta-two', covers: 'for history' };

async function setup() {
  const dir = await mkdtemp(path.join(tmpdir(), 'intake-'));
  await writeFile(path.join(dir, '_base.md'), '# base\n\n## about\nNOT A TEMPLATE\n');
  await writeFile(
    path.join(dir, 'alpha.md'),
    '# alpha\n\n## about\nAlpha is for sizes.\n\n## look\nx\n',
  );
  await writeFile(
    path.join(dir, 'beta-two.md'),
    '# beta\n\n## about\nBeta is for history.\nSecond line.\n',
  );
  await writeFile(path.join(dir, 'alpha.log'), 'ignored');
  return dir;
}

async function run(
  script: Step[],
  extra: {
    request?: string;
    template?: string;
    seconds?: number | undefined;
    maxSeconds?: number;
    exclude?: { template: string; why: string };
    originalsDir?: string;
  } = {},
  templatesDir?: string,
) {
  const dir = templatesDir ?? (await setup());
  const fake = await startFakeMiniMax(script);
  try {
    const m3 = createM3({ apiKey: 'k', endpoint: fake.url, retryWaitsMs: [5] });
    const before = await readdir(dir);
    let result: IntakeResult | Error;
    try {
      result = await runIntake({
        request: 'How big is the sun?',
        templatesDir: dir,
        m3,
        ...extra,
      });
    } catch (e) {
      result = e instanceof Error ? e : new Error(String(e));
    }
    assert.deepEqual(await readdir(dir), before, 'template folder untouched');
    return { result, requests: fake.requests };
  } finally {
    await fake.close();
  }
}

await test('lists templates with their about, skipping _base', async () => {
  const list = await listTemplates(await setup());
  assert.deepEqual(list, [
    { name: 'alpha', about: 'Alpha is for sizes.', retired: false },
    { name: 'beta-two', about: 'Beta is for history.\nSecond line.', retired: false },
  ]);
});

await test('the model template is returned; prompt holds every about; usd is summed', async () => {
  const { result, requests } = await run([answer(base)]);
  assert.ok(!(result instanceof Error));
  assert.equal(result.intake.template, 'alpha');
  assert.equal(result.intake.seconds, 50);
  assert.ok(result.usd > 0);
  const body = JSON.stringify(requests[0]?.body);
  for (const t of ['Alpha is for sizes.', 'Beta is for history.', 'How big is the sun?']) {
    assert.ok(body.includes(t), t);
  }
  assert.ok(!body.includes('NOT A TEMPLATE'));
});

await test('a caller template is used and the model is told to judge it', async () => {
  const { result, requests } = await run([answer(beta)], {
    template: 'beta-two',
  });
  assert.ok(!(result instanceof Error));
  assert.equal(result.intake.template, 'beta-two');
  assert.ok(JSON.stringify(requests[0]?.body).includes('The caller chose the template'));
  // only the named template is offered (run 20261214-181058 saw them all and picked another one twice)
  assert.ok(!JSON.stringify(requests[0]?.body).includes('### alpha'));
});

await test('an answer naming another template than the caller is rejected, retried, then errors', async () => {
  const other = answer({ ...base, template: 'alpha', fit: 'good', reason: 'alpha fits' });
  const retried = await run([other, answer({ ...beta, fit: 'none' })], {
    template: 'beta-two',
  });
  assert.ok(!(retried.result instanceof Error));
  assert.equal(retried.result.intake.fit, 'none');
  assert.equal(retried.requests.length, 2);
  const failed = await run([other], { template: 'beta-two' });
  assert.ok(failed.result instanceof Error && /failed twice/.test(failed.result.message));
});

await test('topic words naming a template do not force it', async () => {
  const { result } = await run([answer(base)], { request: 'A story about beta-two the horse' });
  assert.ok(!(result instanceof Error));
  assert.equal(result.intake.template, 'alpha');
});

await test('an unknown caller template is an error without a model call', async () => {
  const { result, requests } = await run([answer(base)], { template: 'nope' });
  assert.ok(result instanceof Error && /unknown template/.test(result.message));
  assert.equal(requests.length, 0);
});

await test('an unknown name is retried once, then errors', async () => {
  const bad = answer({ ...base, template: 'gamma' });
  const retried = await run([bad, answer(beta)]);
  assert.ok(!(retried.result instanceof Error));
  assert.equal(retried.result.intake.template, 'beta-two');
  assert.equal(retried.requests.length, 2);
  assert.ok(JSON.stringify(retried.requests[1]?.body).includes('gamma'));
  assert.deepEqual(
    (retried.requests[1]?.body as { messages: { role: string }[] }).messages.map((m) => m.role),
    ['user', 'assistant', 'user'],
  );

  const failed = await run([bad]);
  assert.ok(failed.result instanceof Error && /failed twice/.test(failed.result.message));
  assert.equal(failed.requests.length, 2);
});

await test('bad JSON is retried', async () => {
  const junk: Step = { kind: 'stream', chunks: ['not json at all'], usage };
  const { result, requests } = await run([junk, answer(base)]);
  assert.ok(!(result instanceof Error));
  assert.equal(requests.length, 2);
  const failed = await run([{ kind: 'stream', chunks: ['{"template": 1}'], usage }]);
  assert.ok(failed.result instanceof Error);
});

await test('JSON inside a code fence is read', async () => {
  const fenced: Step = {
    kind: 'stream',
    chunks: ['```json\n', JSON.stringify(base), '\n```'],
    usage,
  };
  const { result } = await run([fenced]);
  assert.ok(!(result instanceof Error));
  assert.equal(result.intake.template, 'alpha');
});

await test('fit none is kept', async () => {
  const { result } = await run([answer({ ...base, fit: 'none', reason: 'nothing fits' })]);
  assert.ok(!(result instanceof Error));
  assert.equal(result.intake.fit, 'none');
  assert.equal(result.intake.template, 'alpha');
});

await test('seconds are clamped to 30-90; the caller number wins; default 45', async () => {
  const sec = async (script: number | undefined, caller?: number) => {
    const { result } = await run([answer({ ...base, seconds: script })], { seconds: caller });
    assert.ok(!(result instanceof Error));
    return result.intake.seconds;
  };
  assert.equal(await sec(5), 30);
  assert.equal(await sec(500), 90);
  assert.equal(await sec(50, 20), 30);
  assert.equal(await sec(50, 60), 60);
  assert.equal(await sec(undefined), 45);
});

await test("a template's own length holds unless the caller or the request names one; max_seconds still caps it", async () => {
  const dir = await setup();
  await writeFile(
    path.join(dir, 'alpha.md'),
    '# alpha\n\n## about\nAlpha is for sizes.\n\n## checks\nlength: 70 - 80\n',
  );
  const sec = async (seconds: number, extra: Parameters<typeof run>[1] & object = {}) => {
    const { result } = await run([answer({ ...base, seconds })], extra, dir);
    assert.ok(!(result instanceof Error));
    return result.intake.seconds;
  };
  assert.equal(await sec(45), 70);
  assert.equal(await sec(75), 75);
  assert.equal(await sec(90), 80);
  assert.equal(await sec(45, { seconds: 40 }), 40);
  assert.equal(await sec(45, { request: 'How big is the Sun? Make a 45 second reel.' }), 45);
  assert.equal(await sec(60, { request: 'How big is the Sun, in one minute' }), 60);
  // a duration that is part of the question is not the Reel's length
  assert.equal(await sec(45, { request: 'Why does light need 8 minutes to reach us?' }), 70);
  assert.equal(await sec(45, { maxSeconds: 50 }), 50);
});

await test('brief.txt is the request verbatim plus three lines', async () => {
  const { result } = await run([answer(base)], { request: 'How big is\nthe sun?' });
  assert.ok(!(result instanceof Error));
  assert.equal(
    result.brief,
    'How big is\nthe sun?\n\nAudience: curious teens\nGoal: know the size\nTone: wry\n',
  );
  assert.equal(briefText('r', result.intake).startsWith('r\n'), true);
});

await test('the real templates folder lists with an about each', async () => {
  const root = path.join(import.meta.dirname, '..');
  const list = await listTemplates(path.join(root, 'templates'));
  assert.ok(list.length >= 15);
  assert.ok(list.every((t) => t.about.length > 40));
  assert.ok((await readFile(path.join(root, 'src', 'prompts', 'intake.txt'), 'utf8')).length > 0);
});

// The Venus job's shape (findings §A root cause 1): an Earth-only globe template and a space template.
const GLOBE_ABOUT =
  'A dark-globe geography explainer. For anything about places, positions, distances and sizes on Earth: coordinates, extremes, routes. Not for machines, history without a map, biology or character stories.';
const SPACE_ABOUT =
  'A flat-vector science and scale explainer. For sizes, distances, numbers and life stories of things in space, nature, the body and physics. Not for history, people or machines with moving parts.';
async function scopeTemplates(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'intake-scope-'));
  await writeFile(path.join(dir, '_base.md'), '# base\n');
  await writeFile(path.join(dir, 'globe.md'), `# globe\n\n## about\n${GLOBE_ABOUT}\n`);
  await writeFile(path.join(dir, 'space.md'), `# space\n\n## about\n${SPACE_ABOUT}\n`);
  return dir;
}
const VENUS = 'Why a day on Venus is longer than its year';
const venusOnGlobe = {
  ...base,
  template: 'globe',
  fit: 'good',
  reason: 'a place and its sizes',
  subject: 'Venus, a planet',
  // the stretch M3 made: the about says "on Earth"
  covers: 'places, positions, distances and sizes in space',
};
const venusInSpace = {
  ...venusOnGlobe,
  template: 'space',
  covers: 'sizes, distances, numbers and life stories of things in space',
};

await test('a Venus-style request rated "good" on an Earth-only about is sent back, and another template is chosen', async () => {
  const { result, requests } = await run(
    [answer(venusOnGlobe), answer(venusInSpace)],
    { request: VENUS },
    await scopeTemplates(),
  );
  assert.ok(!(result instanceof Error));
  assert.equal(result.intake.template, 'space');
  assert.equal(result.intake.fit, 'good');
  assert.equal(result.intake.subject, 'Venus, a planet');
  assert.equal(result.intake.covers, venusInSpace.covers);
  assert.equal(requests.length, 2);
  const retry = JSON.stringify(requests[1]?.body);
  assert.match(retry, /is not in the description of globe/);
});

await test('a fit the quoted words do not hold twice becomes fit none on the closest template', async () => {
  const { result, requests } = await run(
    [answer(venusOnGlobe), answer(venusOnGlobe)],
    { request: VENUS },
    await scopeTemplates(),
  );
  assert.ok(!(result instanceof Error));
  assert.equal(requests.length, 2);
  assert.equal(result.intake.template, 'globe');
  assert.equal(result.intake.fit, 'none');
  assert.match(result.intake.reason, /^a place and its sizes \(scope check: "covers" .* is not in/);
});

await test('a subject under the "Not for" has no fit; quotes match whatever their case, spacing or quote marks', async () => {
  const excluded = {
    ...venusInSpace,
    reason: 'a history of the probes',
    excludes: 'history',
  };
  const none = await run(
    [answer(excluded), answer(excluded)],
    { request: VENUS },
    await scopeTemplates(),
  );
  assert.ok(!(none.result instanceof Error));
  assert.equal(none.result.intake.fit, 'none');
  assert.match(none.result.intake.reason, /falls under the "Not for" of space \("history"\)/);
  assert.match(JSON.stringify(none.requests[1]?.body), /Not for/);

  const loose = {
    ...venusInSpace,
    covers: '"Sizes,  distances, numbers\nand life stories of things in SPACE."',
  };
  const held = await run([answer(loose)], { request: VENUS }, await scopeTemplates());
  assert.ok(!(held.result instanceof Error));
  assert.equal(held.result.intake.fit, 'good');
  assert.equal(held.requests.length, 1);
});

await test('fit none with nothing quoted is taken as it is', async () => {
  const honest = { ...venusOnGlobe, fit: 'none', reason: 'no template draws planets', covers: '' };
  const { result, requests } = await run(
    [answer(honest)],
    { request: VENUS },
    await scopeTemplates(),
  );
  assert.ok(!(result instanceof Error));
  assert.equal(requests.length, 1);
  assert.equal(result.intake.fit, 'none');
  assert.equal(result.intake.reason, 'no template draws planets');
});

// #152: the recorded breakdown-explainer answer skipped list items of the description
const BREAKDOWN_ABOUT =
  'A cutaway explainer. For organs and body processes, machines, devices, procedures, and any cause-and-effect chain that happens somewhere. Not for people, history or places.';
const haemoglobin = {
  ...base,
  template: 'breakdown',
  reason: 'a body process that fits',
  subject: 'haemoglobin',
  covers:
    'organs and body processes, procedures, and any cause-and-effect chain that happens somewhere',
};
async function breakdownTemplates(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'intake-parts-'));
  await writeFile(path.join(dir, '_base.md'), '# base\n');
  await writeFile(path.join(dir, 'breakdown.md'), `# breakdown\n\n## about\n${BREAKDOWN_ABOUT}\n`);
  return dir;
}
const covered = async (covers: string) => {
  const { result, requests } = await run(
    [answer({ ...haemoglobin, covers }), answer({ ...haemoglobin, covers })],
    { request: 'How haemoglobin catches oxygen and lets it go' },
    await breakdownTemplates(),
  );
  assert.ok(!(result instanceof Error));
  return { fit: result.intake.fit, reason: result.intake.reason, asked: requests.length };
};

await test('a quote that skips items of the description list still holds, in order and as whole phrases', async () => {
  const held = await covered(haemoglobin.covers);
  assert.deepEqual([held.fit, held.asked], ['good', 1]);
  const [machines, ordered] = await Promise.all([
    covered('organs and body processes, machines, devices'),
    covered('body processes,  Procedures'),
  ]);
  assert.deepEqual([machines.fit, machines.asked, ordered.fit], ['good', 1, 'good']);
});

await test('a quote of parts that are invented, out of order, gapped, partial words or from "Not for" is still refused', async () => {
  for (const covers of [
    'organs and body processes, vehicles, procedures', // an invented part
    'procedures, organs and body processes', // out of order
    'organs and processes, procedures', // words skipped inside a part
    'organs, procedure', // "procedure" is only part of the word "procedures"
    'organs and body processes, people', // "people" is in the "Not for" sentence only
    'people, history or places', // all of it is in "Not for"
    ',  ,',
    ',',
    '.',
  ]) {
    const r = await covered(covers);
    assert.deepEqual([r.fit, r.asked], ['none', 2], covers);
    assert.match(r.reason, /\(scope check: "covers"/, covers);
  }
  const missing = await covered('organs and body processes, vehicles, procedures');
  assert.match(missing.reason, /holds "vehicles", which is not in the description of breakdown/);
});

await test('an "excludes" of none, blank or null is no exclusion; a null "covers" is an empty one', async () => {
  for (const excludes of ['none', 'None.', '  ', null]) {
    const { result, requests } = await run(
      [answer({ ...venusInSpace, excludes })],
      { request: VENUS },
      await scopeTemplates(),
    );
    assert.ok(!(result instanceof Error));
    assert.equal(requests.length, 1, String(excludes));
    assert.equal(result.intake.fit, 'good', String(excludes));
  }
  const { result, requests } = await run(
    [answer({ ...venusInSpace, covers: null }), answer({ ...venusInSpace, covers: null })],
    { request: VENUS },
    await scopeTemplates(),
  );
  assert.ok(!(result instanceof Error));
  assert.equal(requests.length, 2);
  assert.equal(result.intake.fit, 'none');
  assert.match(result.intake.reason, /"covers" is empty/);
});

await test('an excluded template is left out of the list, the review says why, and naming it is an unknown template', async () => {
  const { result, requests } = await run(
    [answer(venusOnGlobe), answer(venusInSpace)],
    { request: VENUS, exclude: { template: 'globe', why: 'it draws only the Earth' } },
    await scopeTemplates(),
  );
  assert.ok(!(result instanceof Error));
  assert.equal(result.intake.template, 'space');
  const first = JSON.stringify(requests[0]?.body);
  assert.ok(!first.includes('### globe'), 'the excluded template is not offered');
  assert.match(
    first,
    /review found that template cannot show this request's subject: it draws only the Earth/,
  );
  assert.match(JSON.stringify(requests[1]?.body), /unknown template \\"globe\\"/);
});

// #136: a template marked `retired: yes` under ## checks is never offered or picked by intake
async function withRetired(): Promise<string> {
  const dir = await setup();
  await writeFile(
    path.join(dir, 'old-one.md'),
    '# old\n\n## about\nOld is for sizes and the Sun.\n\n## checks\nretired: yes\nshots: 6-9\n',
  );
  return dir;
}
const oldAnswer = { ...base, template: 'old-one', covers: 'Old is for sizes' };

await test('a retired template is listed with its mark but absent from the intake prompt', async () => {
  const dir = await withRetired();
  assert.equal((await listTemplates(dir)).find((t) => t.name === 'old-one')?.retired, true);
  const { result, requests } = await run([answer(base)], {}, dir);
  assert.ok(!(result instanceof Error));
  const body = JSON.stringify(requests[0]?.body);
  assert.ok(!body.includes('old-one') && !body.includes('Old is for sizes'));
  assert.ok(body.includes('### alpha'));
});

await test('a model answer naming a retired template is refused like an unknown name', async () => {
  const dir = await withRetired();
  const retried = await run([answer(oldAnswer), answer(base)], {}, dir);
  assert.ok(!(retried.result instanceof Error));
  assert.equal(retried.result.intake.template, 'alpha');
  assert.equal(retried.requests.length, 2);
  const failed = await run([answer(oldAnswer)], {}, dir);
  assert.ok(
    failed.result instanceof Error && /unknown template "old-one"/.test(failed.result.message),
  );
});

await test('the intake round leaves a retired template out too', async () => {
  const dir = await withRetired();
  const { result, requests } = await run(
    [answer(beta)],
    { exclude: { template: 'alpha', why: 'shows only sizes' } },
    dir,
  );
  assert.ok(!(result instanceof Error));
  assert.equal(result.intake.template, 'beta-two');
  const body = JSON.stringify(requests[0]?.body);
  assert.ok(!body.includes('old-one') && !body.includes('Alpha is for sizes'));
});

await test('an explicitly named retired template still works', async () => {
  const dir = await withRetired();
  const { result, requests } = await run([answer(oldAnswer)], { template: 'old-one' }, dir);
  assert.ok(!(result instanceof Error));
  assert.equal(result.intake.template, 'old-one');
  assert.ok(JSON.stringify(requests[0]?.body).includes('The caller chose the template'));
});

await test('when every template is retired intake says so, without a model call', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'intake-retired-'));
  await writeFile(
    path.join(dir, 'only.md'),
    '# only\n\n## about\nOnly is for sizes.\n\n## checks\nretired: yes\n',
  );
  const { result, requests } = await run([answer(base)], {}, dir);
  assert.ok(result instanceof Error && /every template is retired/.test(result.message));
  assert.equal(requests.length, 0);
});

await test('the real mirror-parable and lowpoly-chain-explainer are retired', async () => {
  const list = await listTemplates(path.join(import.meta.dirname, '..', 'templates'));
  const retired = list.filter((t) => t.retired).map((t) => t.name);
  assert.deepEqual(retired, ['lowpoly-chain-explainer', 'mirror-parable']);
});

// #136: the sync keeps a patched or unrecorded working copy, so the original's mark counts too
async function keptCopy(
  how: 'patched' | 'no-manifest',
): Promise<{ originals: string; working: string }> {
  const root = await mkdtemp(path.join(tmpdir(), 'intake-sync-'));
  const originals = path.join(root, 'templates');
  const working = path.join(root, 'var', 'templates');
  await mkdir(originals);
  const old = '# old\n\n## about\nOld is for sizes and the Sun.\n\n## look\nL\n';
  await writeFile(path.join(originals, 'alpha.md'), '# alpha\n\n## about\nAlpha is for sizes.\n');
  await writeFile(path.join(originals, 'old-one.md'), old);
  await syncTemplates(originals, working);
  if (how === 'patched') {
    // a patch the harness accepted: the copy now differs from what the manifest recorded
    await writeFile(path.join(working, 'old-one.md'), old.replace('\nL\n', '\nPATCHED LOOK\n'));
  } else {
    await rm(path.join(working, 'manifest.json'));
  }
  await writeFile(path.join(originals, 'old-one.md'), `${old}\n## checks\nretired: yes\n`);
  const sync = await syncTemplates(originals, working);
  assert.ok(sync.conflicts.length > 0 || how === 'no-manifest');
  assert.ok(!(await readFile(path.join(working, 'old-one.md'), 'utf8')).includes('retired'));
  return { originals, working };
}

for (const how of ['patched', 'no-manifest'] as const) {
  await test(`a kept ${how} copy is retired by the original's mark: first intake and the intake round`, async () => {
    const { originals, working } = await keptCopy(how);
    const first = await run(
      [answer(oldAnswer), answer(base)],
      { originalsDir: originals },
      working,
    );
    assert.ok(!(first.result instanceof Error));
    assert.equal(first.result.intake.template, 'alpha');
    assert.ok(!JSON.stringify(first.requests[0]?.body).includes('Old is for sizes'));
    const again = await run(
      [answer(beta)],
      { originalsDir: originals, exclude: { template: 'alpha', why: 'x' } },
      working,
    );
    assert.ok(
      again.result instanceof Error && /every template is retired/.test(again.result.message),
    );
    assert.equal(again.requests.length, 0);
  });

  await test(`naming a kept ${how} retired copy still works`, async () => {
    const { originals, working } = await keptCopy(how);
    const { result } = await run(
      [answer(oldAnswer)],
      { originalsDir: originals, template: 'old-one' },
      working,
    );
    assert.ok(!(result instanceof Error));
    assert.equal(result.intake.template, 'old-one');
  });
}
