import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { promptFor } from '../engine/prompt_example.mjs';
import {
  createWriter,
  factErrors,
  keepSupplied,
  lineNoteErrors,
  numbersNotInSource,
  padding,
  pinSupplied,
  aliasable,
  aliasText,
  unaliasSheet,
  rateMoved,
  repeatErrors,
  spokenErrors,
  shotTimes,
  silenceOf,
  roomErrors,
  stepErrors,
  wordCap,
  type Fact,
  type FactSheet,
  type Message,
  type Story,
  type WriterEnv,
} from '../engine/writer.mjs';

// The engine's writer checks on real fact sheets and scripts; the model is faked at the network edge (E.m3).

const BRIEF = 'How small is an atom compared to a grain of sand?';
const env = { brief: BRIEF, hasRef: () => false, numbersNotIn: () => [] };

const BASE: Fact[] = [
  { id: 'f1', text: 'A grain of sand is about 1 mm across', source: 'general' },
  { id: 'f2', text: 'An atom is about 100 pm across', source: 'reference' },
  { id: 'f5', text: 'An atom is smaller than the wavelength of visible light', source: 'general' },
];
const F4: Fact = {
  id: 'f4',
  text: 'An atom is about 10 million times smaller than a grain of sand',
  source: 'derived',
  calc: '1 mm / 100 pm',
};
const MOON: Fact[] = [
  { id: 'm1', text: 'The Moon is about 378,000 km from Earth', source: 'general' },
  { id: 'm2', text: 'A person walks about 5 km/h', source: 'general' },
  { id: 'm3', text: 'A lunar month lasts 29.5 days', source: 'general' },
  { id: 'm5', text: 'Earth is about 12,742 km wide', source: 'general' },
];
const ANSWER = 'An atom is about 10 million times smaller than a grain of sand.';

function sheet(extra: Fact[], more: Partial<FactSheet> = {}): FactSheet {
  return {
    facts: [...BASE, ...MOON, F4, ...extra],
    question: 'How much smaller than a grain of sand is an atom?',
    answer: ANSWER,
    payoff: 'f4',
    ...more,
  };
}
const errorsOf = (f: FactSheet): string[] => factErrors(f, env).map((e) => e.toString());
const errorsFor = (f: FactSheet, id: string): string[] =>
  errorsOf(f).filter((e) => e.startsWith(`fact ${id}`));
const derived = (id: string, text: string, calc: string): Fact => ({
  id,
  text,
  source: 'derived',
  calc,
});

await test('the atom sheet: a hand-made conversion factor is rejected, a calc with units computes the ratio', () => {
  const wrong = sheet([derived('f3', '1 mm = 1,000,000 pm', '1 * 1000000')]);
  const [f3] = errorsFor(wrong, 'f3');
  assert.match(f3 ?? '', /1000000, which no other fact on the sheet states/);
  assert.deepEqual(errorsFor(wrong, 'f4'), [], '1 mm / 100 pm computes 1e7, which f4 states');

  const unitsWrongText = errorsFor(
    sheet([derived('f3', '1 mm = 1,000,000 pm', '1 mm / 1 pm')]),
    'f3',
  );
  assert.equal(unitsWrongText.length, 1);
  // past the operand check the calc is exact, so the message trusts its value
  assert.match(
    unitsWrongText[0] ?? '',
    /the engine computed 1 mm \/ 1 pm = 1 billion, but its text says/,
  );
  assert.match(
    unitsWrongText[0] ?? '',
    /exact on the sheet's quantities: if the calc is the right formula for the claim, write that value \(fairly rounded\) in the text; if the formula is not what the text claims, fix the calc/,
  );
  assert.doesNotMatch(unitsWrongText[0] ?? '', /never change a true claim/);

  assert.deepEqual(errorsOf(sheet([derived('f3', '1 mm = 1,000,000,000 pm', '1 mm / 1 pm')])), []);
});

await test("the Moon's mixed-units calc is rejected; the same walk with units computes", () => {
  const mixed = errorsFor(
    sheet([derived('m4', 'Walking to the Moon takes 2,442 days', '378000/5/24 - 29.5*24')]),
    'm4',
  );
  assert.equal(mixed.length, 1);
  assert.match(mixed[0] ?? '', /uses 24, which no other fact on the sheet states/);
  assert.match(
    mixed[0] ?? '',
    /Check the calc's factors and units: write each quantity with its unit/,
  );

  for (const [text, calc] of [
    ['Walking to the Moon non-stop takes about 75,600 hours', '378000 km / (5 km/h)'],
    ['Walking to the Moon non-stop takes about 8.6 years', '378000 km / (5 km/h)'],
    ['The Moon is about 30 Earths away', '378000 / 12742'],
  ] as const)
    assert.deepEqual(errorsOf(sheet([derived('m4', text, calc)])), [], `${text} = ${calc}`);

  const lessAMonth = errorsFor(
    sheet([
      derived('m4', 'It takes 2,442 days more than a month', '378000 km / (5 km/h) - 29.5 d'),
    ]),
    'm4',
  );
  assert.match(
    lessAMonth[0] ?? '',
    /computed .* = 3120\.5 days \(74892 h, 8\.54 yr\), but its text says/,
  );
  const lengthPlusTime = errorsFor(sheet([derived('m4', 'It is 5', '378000 km + 29.5 d')]), 'm4');
  assert.match(lengthPlusTime[0] ?? '', /adds or subtracts a length and a time/);

  // the same hours-and-days mix when every input is a time
  const hours: Fact = {
    id: 'm6',
    text: 'Walking non-stop to the Moon takes about 75,600 hours',
    source: 'reference',
  };
  const timeOnly = (text: string, calc: string) =>
    errorsFor(sheet([hours, derived('m7', text, calc)]), 'm7');
  for (const [text, calc] of [
    ['It takes 2,442 days longer than a lunar month', '75600/24 - 29.5*24'],
    ['It takes 1.8 million days', '75600 * 24'],
  ] as const)
    assert.match(
      timeOnly(text, calc)[0] ?? '',
      /uses 24, which no other fact/,
      `${text} = ${calc}`,
    );
  assert.deepEqual(timeOnly('A lunar month is about 708 hours', '29.5 d / 1 h'), []);
});

await test('scientific notation is read in calc and text', () => {
  for (const [text, calc] of [
    ['About 1 × 10^7 atoms fit across a grain of sand', '1e-3 m / 1e-10 m'],
    ['About 1e7 atoms fit across a grain of sand', '0.001 m / 100e-12 m'],
    ['About 10⁷ atoms fit across a grain of sand', '1 mm / 100 pm'],
  ] as const)
    assert.deepEqual(errorsOf(sheet([derived('f6', text, calc)])), [], `${text} = ${calc}`);
});

await test('bare numbers are literal: rates, magnitudes and counts compute; a chain of 100s does not', () => {
  const facts: Fact[] = [
    'A gold bar costs $750,000',
    'A gold bar weighs 12.4 kg',
    'The country has 5.5 million people',
    'The country covers 385,207 km2',
    'The project cost $690 million over 13 years',
    'About 4.4 billion people use the internet',
    'The world has about 8 billion people',
    'Since 1905 the country has been independent',
    'In 2024 it held an election',
    'The band has 4 members and released 12 albums',
    'Monaco has about 26,000 people per square kilometre',
    'Monaco covers 2.08 km2',
    'The contract pays $53 million a year for 13 years',
    'A year has 365 days and a day has 24 hours',
    'The world has about 7 billion phones',
    'The club has 70 members',
  ].map((text, i) => ({ id: `p${String(i + 1)}`, text, source: 'general' }));
  const rates = (calc: string, text: string): FactSheet => ({
    ...sheet([]),
    facts: [...BASE, F4, ...facts, derived('d1', text, calc)],
  });
  for (const [calc, text] of [
    ['750000 / 12.4', 'At that price gold costs $60,500 per kg'],
    ['750000 / 12.4 kg', 'At that price gold costs $60,500 per kg'],
    ['5500000 / 385207 km2', 'The country has about 14 people per km2'],
    ['690000000 / (13 yr)', 'That is about $53 million a year'],
    ['690000000 / (13 yr)', 'That is about $145,000 daily'],
    ['4.4 billion / 8 billion * 100', 'About 55% of people use the internet'],
    ['4.4 / 8 * 100', 'About 55% of people use the internet'],
    ['2024 - 1905', 'The country has been independent for 119 years'],
    ['12 / 4', 'That is 3 albums per member'],
    ['26000 * 2.08', 'Monaco has about 54,000 people'],
    ['53000000 * 13', 'The contract is worth about $690 million'],
    ['365 * 24', 'A year has 8,760 hours'],
    ['70 / 7', 'That is 10 members for each phone'],
  ] as const)
    assert.deepEqual(errorsOf(rates(calc, text)), [], `${text} = ${calc}`);

  assert.deepEqual(
    errorsOf(
      sheet([], { answer: 'By the twenty-first century an atom is 10 million times smaller.' }),
    ),
    [],
    'an ordinal is not a count',
  );
  const chained = errorsFor(sheet([derived('f3', '1 mm = 1,000,000 pm', '100 * 100 * 100')]), 'f3');
  assert.match(chained[0] ?? '', /uses 100 more than once/);
});

await test('a calendar number is literal; AU is a unit; number words stop at punctuation, not inside a number', () => {
  const walk = (text: string, calc: string, more: string[]) =>
    errorsOf({
      ...sheet([]),
      facts: [
        ...BASE,
        F4,
        ...more.map((t, i): Fact => ({ id: `w${String(i)}`, text: t, source: 'general' })),
        derived('d1', text, calc),
      ],
    });
  const moon = [
    'The Moon is about 384,400 km from Earth',
    'A person walks about 5 km/h',
    'A hiker walks 12 hours a day',
  ];
  assert.deepEqual(walk('Walking to the Moon takes about 6,407 days', '384400 / 5 / 12', moon), []);
  assert.equal(
    walk('Walking to the Moon takes about 8.8 years', '384400 / 5 / 12', moon).length,
    1,
  );
  // beside units, a bare number the sheet only states with a unit must carry it
  for (const [hours, wrong] of [
    [12, 267],
    [8, 400],
  ] as const) {
    const day = [...moon.slice(0, 2), `A hiker walks ${String(hours)} hours a day`];
    const e = walk(
      `Walking takes about ${String(wrong)} days`,
      `384400 km / (5 km/h) / ${String(hours)}`,
      day,
    );
    assert.match(e[0] ?? '', new RegExp(`uses ${String(hours)} without its unit`));
  }
  assert.deepEqual(
    walk('Walking to the Moon takes about 6,407 days', '384400 km / (5 km/h) / (12 h/d)', moon),
    [],
  );
  for (const [text, calc, more] of [
    ['A shift pays $180', '15 * 12', ['A worker earns $15 an hour', 'A shift lasts 12 hours']],
    [
      'The train gets there in 30 minutes',
      '60 km / (120 km/h)',
      ['The town is 60 km away', 'The train runs at 120 km/h'],
    ],
    [
      'The equator moves at about 1,670 km/h',
      '40075 / 24',
      ['Earth is about 40,075 km around', 'Earth turns once every 24 hours'],
    ],
    [
      'Neptune is about 30 AU from the Sun',
      '4.5 billion km',
      ['Neptune is about 4.5 billion km from the Sun'],
    ],
    [
      'Sunlight takes about 4 hours to reach Neptune',
      '30 AU / (300000 km/s)',
      ['Neptune is about 30 AU from the Sun', 'Light travels 300,000 km/s'],
    ],
  ] as const)
    assert.deepEqual(walk(text, calc, [...more]), [], `${text} = ${calc}`);

  const said = (answer: string, fact: string) =>
    errorsOf({ ...sheet([{ id: 'w9', text: fact, source: 'general' }]), answer });
  assert.deepEqual(
    said(
      'In nineteen sixty-nine, six hundred million people watched.',
      'In 1969 about 600 million people watched the landing',
    ),
    [],
  );
  assert.deepEqual(
    said('It takes two thousand, four hundred and forty-two days.', 'The walk takes 2,442 days'),
    [],
  );
});

await test('derived facts build on each other in any order; a failing one feeds none; a unit alone is 1 of it', () => {
  const base = [
    ...sheet([]).facts,
    { id: 'c0', text: 'A hiker walks 12 hours a day', source: 'general' } satisfies Fact,
  ];
  const hours = derived('c1', 'Walking non-stop takes about 75,600 hours', '378000 km / (5 km/h)');
  const days = derived('c2', 'At 12 hours a day it takes about 6,300 days', '75600 h / (12 h/d)');
  assert.deepEqual(errorsOf({ ...sheet([]), facts: [...base, days, hours] }), []);

  const badHours = derived('c1', hours.text, '378000 km / (5 km/h) * 1000');
  const fed = errorsOf({ ...sheet([]), facts: [...base, days, badHours] });
  assert.ok(
    fed.some((e) => e.startsWith('fact c2') && /uses 75600 h, which no other fact/.test(e)),
    fed.join('\n'),
  );

  const years = derived('c3', 'That is about 8.6 years', '75600 h / (24 h / d) / (365 d / yr)');
  const lone = (more: Fact[]) =>
    errorsFor({ ...sheet([]), facts: [...base, hours, ...more, years] }, 'c3');
  assert.deepEqual(
    lone([
      { id: 'c4', text: 'A day has 24 hours', source: 'general' },
      { id: 'c5', text: 'A year has 365 days', source: 'general' },
    ]),
    [],
  );
  const unstated = lone([]);
  assert.match(unstated[0] ?? '', /uses 24 h, which no other fact on the sheet states/);
  assert.match(
    unstated[0] ?? '',
    /to state hours as years, write the hours quantity and put years in the text/,
  );
});

await test('a conversion is one quantity; a unit ratio must be true; a rate can be written; a pointless 1 is no factor', () => {
  const hours = derived('c1', 'Walking non-stop takes about 75,600 hours', '378000 km / (5 km/h)');
  const on = (text: string, calc: string) =>
    errorsFor(
      { ...sheet([]), facts: [...sheet([]).facts, hours, derived('c9', text, calc)] },
      'c9',
    );
  assert.deepEqual(on('That is about 8.6 years', '75600 h'), []);
  assert.deepEqual(on('That is about 8.6 years', '75600 h / (8760 h/yr)'), []);
  assert.equal(
    on('1 mm = 1,000,000 pm', '1 mm').length,
    1,
    'every quantity of the kind must agree',
  );
  assert.match(
    on('1 mm = 1,000,000 pm', '1 mm * (1000000 pm/mm)')[0] ?? '',
    /not the true conversion \(that is 1 billion pm\/mm\)/,
  );
  assert.match(
    on('A grain of sand is about 1 million atoms wide', '1 million / 1')[0] ?? '',
    /"\* 1" or "\/ 1", which changes nothing/,
  );

  // a rate after a bare number is its unit; a reciprocal 1 and a percent 100 are plain factors
  const daily: Fact[] = [
    { id: 'r1', text: 'A family spends $41 a day', source: 'general' },
    { id: 'r2', text: 'People blink about 100,000 times a day', source: 'general' },
    { id: 'r3', text: 'A machine fails once in 0.0008 of its runs', source: 'general' },
    { id: 'r4', text: 'The Moon has 1.2% of the mass of Earth', source: 'general' },
    { id: 'r5', text: 'Earth has a mass of 5.97e24 kg', source: 'general' },
  ];
  const at = (text: string, calc: string) =>
    errorsFor(
      { ...sheet([]), facts: [...sheet([]).facts, ...daily, derived('c9', text, calc)] },
      'c9',
    );
  for (const calc of ['41 /d', '41/d', '41 per d', '41 * 1 yr / 1 d', '41 d^-1 * 1 yr'])
    assert.deepEqual(at('That is about $15,000 a year', calc), [], calc);
  assert.deepEqual(at('That is about 36.5 million blinks a year', '100000 /d'), []);
  assert.deepEqual(at('That is 1 failure in 1,250 runs', '1 / 0.0008'), []);
  assert.deepEqual(at('The Moon has a mass of about 7.2e22 kg', '1.2 / 100 * 5.97e24 kg'), []);
});

await test('a reference fact quotes its sentence in the reference with its numbers; a payoff quote never fails the sheet', () => {
  const ref =
    'A human hair is about a million carbon atoms wide. An atom is about 100 picometers across.';
  const withRef = {
    brief: BRIEF,
    hasRef: () => true,
    numbersNotIn: (texts: string[]) => numbersNotInSource(ref, texts),
    refBlock: () => `\n\nREFERENCE\n${ref}`,
  };
  const fact = (id: string, text: string, quote?: string): Fact => ({
    id,
    text,
    source: 'reference',
    ...(quote === undefined ? {} : { quote }),
  });
  const quoteOf = (x: Fact) =>
    factErrors(
      {
        ...sheet([]),
        facts: [
          ...sheet([]).facts.filter((y) => y.id !== 'f2'),
          fact('f2', 'An atom is about 100 pm across', 'An atom is about 100 picometers across.'),
          x,
        ],
      },
      withRef,
    )
      .map((e) => e.toString())
      .filter((e) => e.startsWith(`fact ${x.id}`));
  assert.deepEqual(
    quoteOf(
      fact(
        'q1',
        'A human hair is about 1 million carbon atoms wide',
        'A human hair is about a million carbon atoms wide.',
      ),
    ),
    [],
  );
  // whether the quote says the same thing is the fact checker's call: it sees the fact with its quote
  assert.deepEqual(
    quoteOf(
      fact(
        'q1',
        'A grain of sand is about 1 million carbon atoms wide',
        'A human hair is about a million carbon atoms wide.',
      ),
    ),
    [],
  );
  assert.match(
    quoteOf(
      fact('q1', 'An atom is about 200 pm across', 'An atom is about 100 picometers across.'),
    ).join(' '),
    /says "200", which its quote .* does not state/,
  );
  assert.match(quoteOf(fact('q1', 'An atom is about 100 pm across'))[0] ?? '', /give "quote"/);
  assert.match(
    quoteOf(fact('q1', 'An atom is about 100 pm across', 'An atom is 100 pm wide.'))[0] ?? '',
    /not in the REFERENCE word for word/,
  );
  const payoff = factErrors(
    {
      ...sheet([]),
      payoff: 'q1',
      facts: [
        ...sheet([]).facts,
        fact('q1', 'An atom is about 100 pm across', 'An atom is 100 pm wide.'),
      ],
    },
    withRef,
  ).filter((e) => e.toString().startsWith('fact q1'));
  assert.ok(
    payoff.length > 0 && payoff.every((e) => e.soft === true && e.drop === undefined),
    'kept, not failed or dropped',
  );
});

await test('the answer and the yardstick may say only numbers the sheet states', () => {
  const scaled = derived(
    'f6',
    'If an atom were 1 m wide, a grain of sand would be 10,000 km wide',
    '1 m * (1 mm / 100 pm)',
  );
  assert.deepEqual(
    errorsOf(sheet([scaled], { yardstick: 'an atom at 1 m makes the sand 10,000 km wide' })),
    [],
  );
  assert.deepEqual(
    errorsOf(sheet([], { answer: 'An atom is about ten million times smaller.' })),
    [],
  );
  assert.deepEqual(
    errorsOf(sheet([], { yardstick: 'an atom is one ten-millionth of a grain of sand' })),
    [],
    'a fraction is not a count',
  );

  const yardstick = factErrors(
    sheet([], { yardstick: 'atom 1 m -> sand ~10 km, wider than Earth' }),
    env,
  );
  assert.equal(yardstick.length, 1);
  assert.match(
    yardstick[0]?.toString() ?? '',
    /the yardstick .* says "10", which no fact on the sheet states/,
  );
  assert.equal(yardstick[0]?.drop, 'yardstick', 'a bad yardstick is dropped, not the sheet');

  const answer = factErrors(sheet([], { answer: 'An atom is 10,000 times smaller.' }), env);
  assert.equal(answer.length, 1);
  assert.match(answer[0]?.toString() ?? '', /the answer .* which no fact on the sheet states/);
  assert.equal(answer[0]?.soft, undefined, 'a wrong answer number sends the sheet back');
});

await test('reference numbers: a magnitude matches in words or digits; a full date must appear as one unit', () => {
  const src =
    'A human hair is about a million carbon atoms wide. The union began in 1814. On 7 June 1905 the Storting dissolved it.';
  assert.deepEqual(numbersNotInSource(src, ['A hair is 1 million carbon atoms wide']), []);
  assert.deepEqual(numbersNotInSource(src, ['A hair is 1,000,000 atoms wide']), []);
  assert.deepEqual(numbersNotInSource(src, ['A hair is 2 million atoms wide']), ['2 million']);
  assert.deepEqual(numbersNotInSource(src, ['On June 7, 1905 the union ended']), []);
  assert.deepEqual(numbersNotInSource(src, ['On 6 June 1905 the vote passed']), ['6 June 1905']);
  assert.deepEqual(numbersNotInSource(src, ['On 7 June 1814 the union began']), ['7 June 1814']);
  const cost = 'It cost 1,500 million dollars. Up to 30 people died.';
  assert.deepEqual(numbersNotInSource(cost, ['$1,500 million', 'Up to 30 may have died']), []);
});

// ---------- the writer with a fake model ----------
const SHEET = {
  subject: BRIEF,
  question: 'How much smaller than a grain of sand is an atom?',
  answer: ANSWER,
  payoff: 'f4',
  yardstick: 'an atom at 1 m makes the sand 10,000 km wide',
  need: [],
  facts: [
    ...BASE.map((x) =>
      x.id === 'f2' ? { ...x, quote: 'An atom is typically about 100 picometers across.' } : x,
    ),
    derived('f3', '1 mm is 1,000,000,000 pm', '1 mm / 1 pm'),
    F4,
    derived(
      'f6',
      'If an atom were 1 m wide, a grain of sand would be 10,000 km wide',
      '1 m * (1 mm / 100 pm)',
    ),
  ],
};
const spineShot = (facts: string[], device: string, link?: string) => ({
  point: `the point of ${facts.join(', ')}`,
  facts,
  device,
  hold: 0,
  ...(link ? { link } : {}),
});
const SPINE = {
  idea: 'How much smaller than a grain of sand an atom is',
  takeaway: 'An atom is about ten million times smaller than a grain of sand',
  payoff_shot: 4,
  shots: [
    spineShot(['f1'], 'statement'),
    spineShot(['f2'], 'compare', 'but'),
    spineShot(['f3'], 'zoom', 'so'),
    spineShot(['f4'], 'reveal', 'which means'),
    spineShot(['f6'], 'yardstick', 'so'),
  ],
};
const LINES: [string, string][] = [
  ['How much smaller than a grain of sand is an atom?', 'sand'],
  ['But an atom is only one hundred picometres across.', 'picometres'],
  ['So one millimetre holds a billion picometres.', 'billion'],
  ['Which means an atom is ten million times smaller than the sand.', 'million'],
  [
    'So if an atom were one metre wide, the sand would be ten thousand kilometres wide.',
    'kilometres',
  ],
];
const script = (lines: [string, string][]) => ({
  title: 'Atom and sand',
  cast: { narrator: { voice: 'narrator' } },
  music: {},
  shots: lines.map(([text, word]) => ({
    lines: [{ who: 'narrator', text }],
    cue: { word, show: word },
  })),
});
const VIEWER = {
  scores: { hook: 5, clarity: 5, flow: 5, payoff: 5 },
  lost: [],
  flat: [],
  question: 'q',
  answer: 'a',
};
const checked = <T extends object>(o: T) => ({
  facts: SHEET.facts.map((x) => ({ id: x.id, verdict: 'ok' })),
  lines: LINES.map((_, i) => ({ shot: i + 1, verdict: 'ok' })),
  ...o,
});
const PROBLEMS = checked({
  problems: [
    {
      shot: 5,
      kind: 'wrong',
      claim: 'ten thousand kilometres',
      problem: 'too big',
      fix: 'ten kilometres',
    },
    {
      shot: 2,
      kind: 'wrong',
      claim: 'one hundred picometres across',
      problem: 'say wide',
      fix: 'about one hundred picometres wide',
    },
    {
      shot: 1,
      kind: 'conflict',
      claim: 'grain of sand',
      problem: 'the brief and the reference disagree',
      fix: '',
    },
  ],
});
const fixOf = (shot: number, text: string) => ({ shot, lines: [{ who: 'narrator', text }] });

interface Call {
  step: string;
  system: string;
  messages: Message[];
  efforts?: string[] | undefined;
}
async function runWriter(
  answers: Record<string, unknown>,
  brief = BRIEF,
  checks: Record<string, string> = {},
  more: Partial<WriterEnv> = {},
): Promise<{ story: Story; calls: Call[]; logs: string[] }> {
  const calls: Call[] = [];
  const logs: string[] = [];
  const E: WriterEnv = {
    brief,
    seconds: 24,
    budget: 60,
    m3: (step, system, messages, _max, efforts) => {
      calls.push({ step, system, messages: messages.map((m) => ({ ...m })), efforts });
      const answer = answers[step] ?? answers[step.replace(/#\d+$/, '')];
      if (answer === undefined) throw new Error(`no fake answer for ${step}`);
      return Promise.resolve(JSON.stringify(answer));
    },
    prompt: (name) => `PROMPT ${name}`,
    guide: () => '',
    checks: () => checks,
    range: () => null,
    list: () => [],
    ckSave: () => undefined,
    ckLoad: () => null,
    log: (msg) => {
      logs.push(msg);
    },
    extractJson: (text): unknown => JSON.parse(text),
    refBlock: () => '\n\nREFERENCE\nAn atom is about 100 pm across.',
    hasRef: () => false,
    addArticles: () => Promise.resolve(0),
    numbersNotIn: () => [],
    voiceGuide: '',
    voiceModel: 'heygen-test',
    feels: '',
    wpsOf: () => 2.5,
    padOf: () => 0,
    ...more,
  };
  const story = await createWriter(E).writeStory();
  return { story, calls, logs };
}
const reviewed = (fix: unknown) => ({
  facts: SHEET,
  spine: SPINE,
  script: script(LINES),
  viewer: VIEWER,
  factcheck: PROBLEMS,
  'script-revise': script(LINES),
  'factcheck-2': PROBLEMS,
  'script-fix': fix,
  'script-fix-2': { shots: [] },
});
const lineOf = (story: Story, shot: number): string => story.shots[shot - 1]?.lines[0]?.text ?? '';
const userMessage = (calls: Call[], step: string): string =>
  calls.find((c) => c.step === step)?.messages.at(-1)?.content ?? '';

await test("the fact checker's input holds the brief and each derived fact's calc and result", async () => {
  const { calls } = await runWriter(reviewed({ shots: [] }));
  const input = userMessage(calls, 'factcheck');
  assert.ok(input.startsWith(`BRIEF\n${BRIEF}\n`), input.slice(0, 120));
  assert.match(
    input,
    /f4: An atom is about 10 million times smaller than a grain of sand \[derived: 1 mm \/ 100 pm; the engine computed it, units converted, and it matches its text\]/,
  );
  assert.match(input, /f6: .* \[derived: 1 m \* \(1 mm \/ 100 pm\); the engine computed it/);
  assert.match(
    input,
    /f2: An atom is about 100 pm across \[quote: "An atom is typically about 100 picometers across\."\]/,
  );
  assert.match(userMessage(calls, 'factcheck-2'), /^BRIEF\n/);
});

await test('a fact-check fix with a number not on the sheet is not taken; a conflict is reported, not fixed', async () => {
  const fixed2 = 'But an atom is only about one hundred picometres wide.';
  const { story, calls, logs } = await runWriter(
    reviewed({
      shots: [
        fixOf(5, 'So if an atom were one metre wide, the sand would be ten kilometres wide.'),
        fixOf(2, fixed2),
      ],
    }),
  );
  assert.equal(lineOf(story, 2), fixed2, 'a fix whose numbers are on the sheet is taken');
  assert.equal(
    lineOf(story, 5),
    LINES[4]?.[0],
    'a fix saying "ten" (no fact states 10) is not taken',
  );
  assert.ok(
    logs.includes(
      `script-fix: shot 5's fix says "ten", which no fact on the sheet states; not taken`,
    ),
    logs.join('\n'),
  );
  assert.ok(logs.includes('script-fix: rewrote shots 2 for the fact check'), logs.join('\n'));

  const sent = JSON.parse(
    userMessage(calls, 'script-fix').replace(/\n\nReturn only the JSON object\.$/, ''),
  ) as {
    shots: { shot: number }[];
  };
  assert.deepEqual(
    sent.shots.map((s) => s.shot),
    [2, 5],
    'the conflict (shot 1) is not sent to the fixer',
  );
  assert.ok(
    logs.some((l) => l.startsWith('fact check: 1 conflict(s) reported, not fixed')),
    logs.join('\n'),
  );
  assert.doesNotMatch(
    userMessage(calls, 'script-revise#1'),
    /the brief and the reference disagree/,
  );
});

await test('a conflict the first fact check reported stays in the last one, marked, where the harness reads it', async () => {
  const first = PROBLEMS.problems,
    second = checked({ problems: first.filter((p) => p.kind !== 'conflict') });
  const { story } = await runWriter({ ...reviewed({ shots: [] }), 'factcheck-2': second });
  const last = story.review?.factcheck2?.problems ?? [];
  const conflict = last.find((p) => p.shot === 1);
  assert.match(
    conflict?.problem ?? '',
    /^a conflict between the brief and the reference, reported, not fixed: /,
  );
  assert.equal(last.length, first.length);
});

await test("the brief's Audience, Goal and Tone lines reach the model as the intake's reading, not as facts", async () => {
  const goal = 'Goal: The viewer should grasp that an atom is a lifetime of steps smaller.';
  const { calls } = await runWriter(
    reviewed({ shots: [] }),
    `${BRIEF}\n\nAudience: anyone\n${goal}\nTone: calm\n`,
  );
  for (const step of ['facts#1', 'spine#1', 'script#1', 'factcheck']) {
    const input = userMessage(calls, step);
    assert.match(
      input,
      /\(The lines below are the intake's reading of the request, never facts/,
      step,
    );
    assert.ok(input.includes(goal), step);
  }
});

await test('a conflict the checker says a sheet fact settles is fixed toward the sheet', async () => {
  const settled = checked({
    problems: [
      {
        shot: 5,
        kind: 'conflict',
        claim: 'ten thousand kilometres',
        problem: 'the brief says otherwise',
        fix: '',
        settled_by: ['f6'],
      },
    ],
  });
  const { calls, logs } = await runWriter({
    ...reviewed({ shots: [] }),
    factcheck: settled,
    'factcheck-2': settled,
  });
  assert.ok(
    logs.includes("fact check: shot 5's conflict is settled by f6; fixed toward the sheet"),
    logs.join('\n'),
  );
  assert.ok(!logs.some((l) => l.includes('conflict(s) reported, not fixed')), logs.join('\n'));
  assert.match(userMessage(calls, 'script-fix'), /"shot": 5/);
});

await test('the fact checker runs without thinking, gives a verdict on every fact and shot, and is asked again for the ones it left out', async () => {
  const again = checked({ problems: [] });
  again.facts = again.facts.map((v) =>
    v.id === 'f2' ? { id: 'f2', verdict: 'it says this of the wrong thing' } : v,
  );
  const { calls, logs } = await runWriter({
    ...reviewed({ shots: [] }),
    factcheck: { problems: [] },
    'factcheck-again': again,
  });
  // no thinking: low-effort thinking took 47-551 s per check in QC1; the verdicts are what make it read every fact
  assert.deepEqual(calls.find((c) => c.step === 'factcheck')?.efforts, ['off']);
  assert.ok(
    logs.some(
      (l) => l.startsWith('factcheck: no verdict for f1, f2,') && l.endsWith('; asked once more'),
    ),
    logs.join('\n'),
  );
  assert.match(userMessage(calls, 'script-revise#1'), /f2: An atom is about 100 pm across/);
  assert.match(userMessage(calls, 'script-revise#1'), /it says this of the wrong thing/);
});

// ---------- story freedom (#47) ----------
const passed = () => ({ ...reviewed({ shots: [] }), factcheck: checked({ problems: [] }) });
const steps = (calls: Call[], step: string): number => calls.filter((c) => c.step === step).length;

await test('a draft over the word budget is cut to length by the fit step, not sent back', async () => {
  // 98 words against a budget of 60: the old hard cap (1.3x) rejected it on every try and ended the run
  const long: [string, string][] = [
    [
      'Picture a single grain of sand resting on your fingertip right now. How much smaller than a grain of sand is an atom?',
      'sand',
    ],
    [
      'But an atom, the tiny building block of everything around you, is only one hundred picometres across.',
      'picometres',
    ],
    [
      'So one millimetre, about the width of that grain, holds a billion picometres laid end to end.',
      'billion',
    ],
    [
      'Which means an atom is ten million times smaller than the sand, a gap that is very hard to picture.',
      'million',
    ],
    [
      'So if an atom were one metre wide, the sand would be ten thousand kilometres wide, bigger than a whole country.',
      'kilometres',
    ],
  ];
  const { story, calls, logs } = await runWriter({
    ...passed(),
    script: script(long),
    'script-fit': { shots: LINES.map(([text], i) => fixOf(i + 1, text)) },
  });
  assert.equal(steps(calls, 'script#1'), 1);
  assert.equal(steps(calls, 'script#2'), 0, 'the overrun is not sent back to the scriptwriter');
  assert.ok(!logs.some((l) => l.startsWith('script rejected')), logs.join('\n'));
  assert.ok(logs.includes('script-fit: 98 -> 55 words (budget 60)'), logs.join('\n'));
  assert.deepEqual(
    story.shots.map((s) => s.lines[0]?.text),
    LINES.map(([text]) => text),
  );
  const asked = JSON.parse(
    userMessage(calls, 'script-fit#1').replace(/\n\nReturn only the JSON object\.$/, ''),
  ) as { shots: { shot: number; target_words: number }[] };
  const targets = asked.shots.map((s) => s.target_words);
  assert.deepEqual(targets, [14, 10, 10, 12, 12], 'every shot gives words in proportion');
  assert.ok(targets.reduce((a, b) => a + b, 0) <= 60, 'the targets fit the budget');

  // a cut that breaks a hard check (shot 1 opening with a definition) gives that shot its draft back; the others keep theirs
  const hook = await runWriter({
    ...passed(),
    script: script(long),
    'script-fit': {
      shots: LINES.map(([text], i) => fixOf(i + 1, i ? text : 'An atom is far smaller than sand.')),
    },
  });
  assert.equal(hook.story.shots[0]?.lines[0]?.text, long[0]?.[0]);
  assert.equal(hook.story.shots[1]?.lines[0]?.text, LINES[1]?.[0]);
  assert.ok(hook.logs.includes('script-fit: 98 -> 67 words (budget 60)'), hook.logs.join('\n'));

  // a fit that takes no cut leaves the draft far over budget: length never ends a run (QC1 Panama: 208 words for 96 stopped it);
  // the fit runs once more, then the shortest script is kept and the overrun logged
  const stuck = await runWriter({
    ...passed(),
    script: script(long),
    'script-fit': { shots: [] },
    'script-fit-2': { shots: [] },
  });
  assert.equal(stuck.story.shots[0]?.lines[0]?.text, long[0]?.[0]);
  assert.ok(
    stuck.logs.includes('script-fit-2: no cut was taken; 98 words (budget 60)'),
    stuck.logs.join('\n'),
  );
  assert.ok(
    stuck.logs.includes(
      'script-fit: WARNING: 98 words after the fit, 63% over the budget of 60; the reel will run long',
    ),
    stuck.logs.join('\n'),
  );
  assert.equal(steps(stuck.calls, 'script-fit-2#1'), 1);
  assert.ok(
    !stuck.calls.some((c) => c.step === 'script-fit-2#2' || c.step.startsWith('script-fit-3')),
    'it fits again once, in one call',
  );

  // QC3 Norway: the fit left 162 words for 106 (53% over). More than 20% over is fitted once more, from the cut script
  const half = long.map((l, i): [string, string] => (i < 2 ? (LINES[i] ?? l) : l));
  const again = await runWriter({
    ...passed(),
    script: script(long),
    'script-fit': { shots: half.map(([text], i) => fixOf(i + 1, text)) },
    'script-fit-2': { shots: LINES.map(([text], i) => fixOf(i + 1, text)) },
  });
  assert.ok(again.logs.includes('script-fit: 98 -> 78 words (budget 60)'), again.logs.join('\n'));
  assert.ok(
    again.logs.includes('script-fit: 30% over the budget of 60; fitting once more'),
    again.logs.join('\n'),
  );
  assert.ok(again.logs.includes('script-fit-2: 78 -> 55 words (budget 60)'), again.logs.join('\n'));
  const fit2 = again.calls.find((c) => c.step === 'script-fit-2#1');
  assert.match(fit2?.system ?? '', /AN EARLIER CUT LEFT THIS SCRIPT 30% OVER ITS LENGTH/);
  // without thinking M3 returned the q-t13-norway shots unchanged; the second fit thinks (low effort)
  assert.deepEqual(fit2?.efforts, ['low', 'off']);
  assert.equal(again.calls.find((c) => c.step === 'script-fit#1')?.efforts, undefined);
  assert.deepEqual(
    again.story.shots.map((s) => s.lines[0]?.text),
    LINES.map(([text]) => text),
  );
  // within 20% the fit does not run again (the hook run above: 67 words for 60)
  assert.ok(!hook.calls.some((c) => c.step.startsWith('script-fit-2')), hook.logs.join('\n'));
});

await test('the spine is told how many shots the word budget carries', async () => {
  // 60 words carry about 6 shots of 10 words, inside the default range of 5 to 9
  const { calls } = await runWriter(passed());
  assert.match(
    userMessage(calls, 'spine#1'),
    /Target length: 24 seconds: 6 shots, about 60 spoken words in all \(at least about 10 words a shot/,
  );
});

await test('the spine says what the story is for, may bring a fact back, and runs forward in time outside a flashback', async () => {
  const noIdea = { ...SPINE, idea: '' };
  const reuse = {
    ...SPINE,
    shots: SPINE.shots.map((s, i) => (i === 2 ? { ...s, facts: ['f2', 'f3'] } : s)),
  };
  const dated = (when: string) => ({
    ...reuse,
    shots: reuse.shots.map((s, i) => ({ ...s, when: ['', '1905', when, '1905', ''][i] ?? '' })),
  });
  const { calls, logs } = await runWriter({
    ...passed(),
    'spine#1': noIdea,
    'spine#2': dated('1814'),
    'spine#3': dated('flashback: 1814'),
  });
  const rejected = logs.filter((l) => l.startsWith('spine rejected'));
  assert.equal(rejected.length, 2, rejected.join('\n'));
  assert.match(rejected[0] ?? '', /^spine rejected: first say what the story is for/);
  assert.match(
    rejected[1] ?? '',
    /^spine rejected: shot 3 \("when": "1814"\) goes back in time after shot 2 \("1905"\)/,
  );
  assert.ok(!logs.some((l) => /one fact, one shot/.test(l)), 'f2 in shots 2 and 3 is no problem');
  assert.equal(steps(calls, 'spine#3'), 1);
  assert.equal(steps(calls, 'spine#4'), 0, 'the flashback passes');
  assert.match(userMessage(calls, 'script#1'), /WHAT THE STORY IS FOR: How much smaller/);
});

await test('a viewer lost in the story gets a new spine and a script written on it; a flat shot only gets a revision', async () => {
  const lost = { ...VIEWER, lost: [{ shot: 3, why: 'it jumps back in time without saying so' }] };
  const rebuilt = {
    ...SPINE,
    shots: SPINE.shots.map((s, i) => ({ ...s, point: `the rebuilt point ${String(i + 1)}` })),
  };
  const { story, calls, logs } = await runWriter({
    ...passed(),
    viewer: lost,
    'spine-revise': rebuilt,
  });
  assert.match(userMessage(calls, 'spine-revise#1'), /it jumps back in time without saying so/);
  assert.equal(steps(calls, 'script#1'), 2, 'the script is written again on the new spine');
  assert.equal(steps(calls, 'script-revise#1'), 0);
  assert.equal(steps(calls, 'factcheck-2'), 1, 'the new script is fact-checked');
  assert.equal(story.shots[0]?.point, 'the rebuilt point 1');
  assert.equal(story.review?.spine_rebuilt, true);
  assert.ok(logs.includes('spine-revise: the script was written again on the new spine'));

  const flat = { ...VIEWER, flat: [{ shot: 2, why: 'adds nothing' }] };
  const second = await runWriter({ ...passed(), viewer: flat });
  assert.equal(steps(second.calls, 'spine-revise#1'), 0);
  assert.equal(steps(second.calls, 'script-revise#1'), 1);
});

await test('a line that says nothing new is flagged softly; building on a number and restating the answer at the close pass', () => {
  const shot = (text: string) => ({ lines: [{ who: 'narrator', text }] });
  const errors = repeatErrors([
    shot('How long would it take to walk to the Moon?'),
    shot('You walk about five kilometres an hour.'),
    shot('The Moon is about three hundred eighty thousand kilometres away.'),
    // the old rule flagged "five kilometres an hour" here: a callback that works out something new
    shot('At five kilometres an hour, that gap takes about nine years of walking.'),
    shot('The Moon is about three hundred eighty thousand kilometres from you.'),
    shot('So walking to the Moon takes about nine years.'),
  ]);
  assert.equal(errors.length, 1, errors.join('\n'));
  assert.equal(errors[0]?.soft, true);
  assert.match(String(errors[0]), /^shot 5: "The Moon is about three hundred eighty thousand/);

  // q-t3-moon: the answer shot restated the shot before it; a microwave payoff joining earlier words into a new claim passes
  const moon = repeatErrors([
    shot('How long would it take to walk to the Moon?'),
    shot(
      'Those hours total about eight point eight years. An average human life lasts about seventy-three years.',
    ),
    shot(
      'So the walk would take about eight point eight years, while your whole life would last about seventy-three years.',
    ),
    shot('The sky is closer than your lifetime.'),
  ]);
  assert.deepEqual(
    moon.map((e) => String(e).slice(0, 8)),
    ['shot 3: '],
  );
  const microwave = repeatErrors([
    shot('How does a microwave oven heat food without the oven becoming hot? Watch the water.'),
    shot('The magnetron produces the microwaves.'),
    shot('The microwaves carry a field into the food. Then polar molecules align with that field.'),
    shot('Water molecules are polar, so microwaves heat them most effectively.'),
    shot('That is how a microwave heats food.'),
  ]);
  assert.deepEqual(microwave.map(String), []);
});

await test('lead and tail are set per template, and by default a cut no longer leaves 0.95 s of silence', () => {
  const shots = [
    { lines: [{}, { gap_before: 0.5 }] },
    { lines: [{}], hold: 1 },
    { lines: [{}] },
    { lines: [{}] },
  ];
  const secs = [[2, 1.5], [3], [2.5], [2]];
  const timesWith = (pad: ReturnType<typeof padding>) =>
    shots.map((s, i) => shotTimes(s, secs[i] ?? [], pad, i === shots.length - 1));
  // the silence across the cut after shot i: its tail after the last line, its hold, then the next shot's lead
  const gapAfter = (t: ReturnType<typeof timesWith>, i: number): number =>
    (t[i]?.dur ?? 0) - (t[i]?.lines.at(-1)?.end ?? 0) + (t[i + 1]?.lines[0]?.start ?? 0);
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

  const byDefault = timesWith(padding({}));
  assert.ok(near(gapAfter(byDefault, 0), 0.5), String(gapAfter(byDefault, 0)));
  assert.ok(near(gapAfter(byDefault, 2), 0.5));
  assert.ok(near(gapAfter(byDefault, 1), 1.5), 'a silent hold stays where the spine put it');
  assert.ok(near(byDefault[0]?.lines[1]?.start ?? 0, 0.15 + 2 + 0.5), 'gap_before sets the pause');
  assert.ok(
    near((byDefault[3]?.dur ?? 0) - (byDefault[3]?.lines[0]?.end ?? 0), 1),
    'the last picture holds a second',
  );

  const set = timesWith(padding({ lead: '0.3', tail: '0.6', shots: '7-8' }));
  assert.ok(near(gapAfter(set, 0), 0.9));
  assert.ok(near(set[0]?.lines[0]?.start ?? 0, 0.3));
  assert.deepEqual(padding({ lead: 'soon' }), padding({}), 'a bad value keeps the default');

  // the word budget counts the same silence the timeline leaves
  for (const pad of [padding({}), padding({ lead: '0.3', tail: '0.6' })]) {
    const t = timesWith(pad);
    const total = t.reduce((a, x) => a + x.dur, 0);
    const speech = secs.flat().reduce((a, b) => a + b, 0);
    assert.ok(near(silenceOf(shots, pad), total - speech));
  }
});

// #141: the owner found the first oxygen reel too fast: 141 words in 54.9 s, 0.12 s between its lines, six ideas of 7 s each
await test('breath and land leave silence between lines and after the change; the word cap counts the whole film', () => {
  const pad = padding({ breath: '0.5', land: '1.3' });
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  const gaps = (s: Parameters<typeof shotTimes>[0], p = pad): number[] => {
    const t = shotTimes(s, [2, 2, 2], p, false);
    return [...t.lines.slice(1).map((l, i) => l.start - (t.lines[i]?.end ?? 0)), t.dur - (t.lines.at(-1)?.end ?? 0)]; // prettier-ignore
  };
  const said = [{ text: 'When it lands, the shape changes.', gap_before: 0.1 }, { text: 'Now the rest are easy.', gap_before: 0.1 }]; // prettier-ignore
  const [after = 0, tail = 0] = gaps({ lines: said, cue: { word: 'shape changes' } });
  assert.ok(near(after, 1.3) && near(tail, padding({}).tail), `${String(after)} ${String(tail)}`);
  const [before = 0, end = 0] = gaps({ lines: said, cue: { word: 'easy' } });
  assert.ok(near(before, 0.5) && near(end, 1.3), `${String(before)} ${String(end)}`);
  // a chart waits after every line
  assert.ok(
    gaps({ lines: said, device: 'graph', cue: { word: 'easy' } }).every((g) => near(g, 1.3)),
  );
  // without the settings nothing changes: the line's own pause and the default tail
  const [own = 0, rest = 0] = gaps({ lines: said, cue: { word: 'shape changes' } }, padding({}));
  assert.ok(near(own, 0.1) && near(rest, padding({}).tail));
  assert.equal(wordCap(75, { 'words per second': '2.1' }), 157);
  assert.equal(wordCap(75, {}), Infinity);
});

await test('one why: few steps that are each shown and explained, linked by so or but, from few facts', () => {
  const s = (beat: string, link = 'so: next', facts = ['f1']) => ({ beat, link, facts });
  const good = [s('question', 'hook'), s('puzzle', 'but: how'), s('show'), s('why', 'because: it bends'), s('so'), s('show', 'but: elsewhere'), s('so'), s('answer')]; // prettier-ignore
  const problems = (shots: object[], n = 3, facts = 6) =>
    stepErrors({ why: 'its grip follows the oxygen around it', shots }, n, facts);
  assert.deepEqual(problems(good), []);
  const many = problems(good, 1);
  assert.equal(many.length, 1);
  assert.match(String(many[0]), /2 steps \(shots 3, 6 are "show"\), at most 1/);
  assert.equal(typeof many[0], 'object', 'too many steps is asked for, and never ends a run');
  const all = (shots: object[]) => problems(shots).map(String).join('\n');
  assert.match(
    all([s('question'), s('show'), s('show'), s('so'), s('answer')]),
    /shot 2 is shown and then left/,
  );
  assert.match(all([s('question'), s('why'), s('answer')]), /shot 2 \("why"\) follows no "show"/);
  assert.match(all([...good.slice(0, -1), s('answer', 'and also: more')]), /must start with "so"/);
  const facts = good.map((x, i) => ({ ...x, facts: [`f${String(i)}`] }));
  assert.match(all(facts), /uses 8 facts, at most 6/);
  // one over is near enough: the first paid run was sent back six times for a seventh fact
  assert.doesNotMatch(
    all(facts.map((x, i) => (i ? x : { ...x, facts: ['f1'] }))),
    /facts, at most/,
  );
  for (const two of ['heat bends it and it snaps', 'one opens, while the other shuts'])
    assert.match(
      stepErrors({ why: two, shots: good }, 3).map(String).join('\n'),
      /holds two reasons/,
    );
  assert.match(stepErrors({ shots: good }, 3).map(String).join('\n'), /the one reason/);
});

await test('one why: the spine and script steps are told so, with fewer steps in a shorter reel; other templates are not', async () => {
  const paced = { story: 'one why', 'steps at most': '3', 'words per second': '2.1' };
  const spineAt = async (checks: Record<string, string>, seconds: number, budget: number) => {
    const answers: Record<string, unknown> = {
      facts: SHEET,
      spine: { ...SPINE, why: 'atoms are small' },
    };
    const calls: { step: string; system: string; user: string }[] = [];
    await assert.rejects(
      runWriter(answers, BRIEF, checks, {
        seconds,
        budget,
        range: () => [6, 10],
        m3: (step, system, messages) => {
          calls.push({ step, system, user: JSON.stringify(messages[0]) });
          const answer = answers[step.replace(/#\d+$/, '')];
          return answer ? Promise.resolve(JSON.stringify(answer)) : Promise.reject(new Error(step));
        },
      }),
    );
    const call = calls.find((c) => c.step.startsWith('spine'));
    assert.ok(call, calls.map((c) => c.step).join(' '));
    return call;
  };
  const long = await spineAt(paced, 78, 157);
  assert.match(long.system, /PROMPT spinewhy/);
  assert.match(long.user, /8 to 10 shots, about 157 spoken words.*At most 3 steps/);
  const short = await spineAt(paced, 45, 86);
  assert.match(short.user, /: 6 shots, about 86 spoken words.*At most 1 step /);
  // 30 s: six beats are needed, so the words a shot follow from the budget and not the other way round
  const tiny = await spineAt(paced, 30, 50);
  assert.match(tiny.user, /: 6 shots, about 50 spoken words.*at least about 8 words a shot/);
  const other = await spineAt({}, 45, 86);
  assert.doesNotMatch(other.system, /spinewhy/);
  assert.match(other.user, /6 to 8 shots.*at least about 10 words a shot/);
  assert.doesNotMatch(other.user, /steps? \(/);
});

await test("one why: the script request names each shot's place, and the sheet is completed by the same rules it was made by", async () => {
  const noAnswer = { ...VIEWER, answers_request: 'no: it never says why', want: 'why' };
  const placed = {
    ...SPINE,
    why: 'atoms are small',
    shots: SPINE.shots.map((s, i) => ({ ...s, place: i === 1 ? 'GRAIN' : '' })),
  };
  const answers = { ...passed(), spine: placed, viewer: noAnswer, 'facts-answer': SHEET, 'spine-revise': placed }; // prettier-ignore
  const { calls } = await runWriter(answers, BRIEF, { story: 'one why' });
  const asked = calls.find((c) => c.step === 'script#1')?.messages[0]?.content ?? '';
  assert.equal(asked.match(/"place": "GRAIN"/g)?.length, 1, asked);
  assert.match(calls.find((c) => c.step === 'facts-answer#1')?.system ?? '', /PROMPT factswhy/);
  const other = await runWriter(answers);
  const plainAsked = other.calls.find((c) => c.step === 'script#1')?.messages[0]?.content ?? '';
  assert.doesNotMatch(plainAsked, /"place"/);
  const system = other.calls.find((c) => c.step === 'facts-answer#1')?.system ?? '';
  assert.doesNotMatch(system, /factswhy/);
});

await test('one why: an answer with only soft problems costs one more request, not four', async () => {
  const run = async (checks: Record<string, string>) => {
    const steps: string[] = [];
    const answers: Record<string, unknown> = {
      facts: SHEET,
      // nothing hard is wrong: two reasons in one sentence, links without "so", a step left alone
      spine: { ...SPINE, why: 'atoms are small and sand is big', shots: SPINE.shots.map((s) => ({ ...s, link: 'and then', hold: 1.5 })) }, // prettier-ignore
    };
    await assert.rejects(
      runWriter(answers, BRIEF, checks, {
        m3: (step) => {
          steps.push(step);
          const answer = answers[step.replace(/#\d+$/, '')];
          return answer ? Promise.resolve(JSON.stringify(answer)) : Promise.reject(new Error(step));
        },
      }),
    );
    return steps.filter((s) => s.startsWith('spine'));
  };
  assert.deepEqual(await run({ story: 'one why' }), ['spine#1', 'spine#2']);
  // every other template keeps its four tries
  assert.deepEqual(await run({}), ['spine#1', 'spine#2', 'spine#3', 'spine#4']);
});

await test('one why: the picture beat is a graph, and a chart shot pauses after every line', () => {
  const s = (beat: string, device?: string) => ({ beat, device, link: 'so: next', facts: ['f1'] });
  const all = (device: string) =>
    stepErrors(
      { why: 'heat bends it', shots: [s('question'), s('show'), s('so'), s('picture', device)] },
      3,
    )
      .map(String)
      .join('\n');
  assert.match(all('process'), /shot 4 is the "picture" beat, so its "device" is "graph"/);
  assert.equal(all('graph'), '');
  const pad = padding({ lead: '0', tail: '0', breath: '0.5', land: '1.3' });
  const lines = ['Right is more heat.', 'Up is more bend.', 'It bends fast.'].map((text) => ({
    who: 'narrator',
    text,
  }));
  const starts = (more: object) =>
    shotTimes({ lines, cue: { word: 'fast' }, ...more }, [1, 1, 1], pad, false).lines.map((l) =>
      Number(l.start.toFixed(2)),
    );
  assert.deepEqual(starts({}), [0, 1.5, 3]);
  assert.deepEqual(starts({ chart: {} }), [0, 2.3, 4.6]);
  assert.deepEqual(starts({ device: 'graph' }), [0, 2.3, 4.6]);
});

await test('one why: short sentences, no side topic, and an end in the words of the question', () => {
  const s = (...text: string[]) => ({ lines: text.map((t) => ({ who: 'narrator', text: t })) });
  const ask = s('How does your blood know where to drop its oxygen?');
  const end = s("So your blood doesn't know. It drops oxygen where it runs low.");
  const all = (...shots: ReturnType<typeof s>[]) => roomErrors(shots, 14).map(String).join('\n');
  assert.equal(all(ask, s('When it lands, the whole shape changes.'), end), '');
  assert.match(
    all(ask, end, s('And that is how it works.')),
    /does not answer the opening question/,
  );
  assert.match(
    all(ask, s('It also carries carbon dioxide.'), end),
    /"also" brings in a side topic/,
  );
  assert.match(
    all(
      ask,
      s('The very first one that lands in a seat changes the shape of the whole thing around it.'),
      end,
    ),
    /has 18 words; at most 14/,
  );
  // 15 to 17 words are near enough
  assert.equal(all(ask, s('The first one that lands in a seat changes the shape of the whole thing around it.'), end), ''); // prettier-ignore
  // the viewer's own life at both ends
  assert.match(
    all(s('How does blood drop its oxygen?'), s('It lands.'), end),
    /shot 1 never says "you"/,
  );
  assert.match(all(s('Blood carries oxygen.'), end), /shot 1 asks no question/);
});

// the writer on a sheet whose payoff fact f7 (shot 4) states `text`; shot 4 says the given lines, its cue word `cue`
const payoffRun = (text: string, cue: string, answers: Record<string, string>) => {
  const f7: Fact = { id: 'f7', text, source: 'general' };
  const facts = { ...SHEET, payoff: 'f7', answer: `${text}.`, facts: [...SHEET.facts, f7] };
  const spine = {
    ...SPINE,
    shots: SPINE.shots.map((s, i) => (i === 3 ? { ...s, facts: ['f7'] } : s)),
  };
  const said = (line: string) => script(LINES.map((l, i) => (i === 3 ? [line, cue] : l)));
  return runWriter({
    ...passed(),
    facts,
    spine,
    ...Object.fromEntries(Object.entries(answers).map(([step, line]) => [step, said(line)])),
    factcheck: {
      facts: facts.facts.map((x) => ({ id: x.id, verdict: 'ok' })),
      lines: LINES.map((_, i) => ({ shot: i + 1, verdict: 'ok' })),
      problems: [],
    },
  });
};
const rejectionsOf = (logs: string[]) => logs.filter((l) => l.startsWith('script rejected'));

await test('the payoff shot must say the answer, and a number past trillion can be said and traced', async () => {
  // q-t3-atom: the payoff 1.25e20 could not be said in a form the trace read, and its shot said "an almost unimaginable number"
  const answer = 'Which means one grain holds about one hundred and twenty-five quintillion atoms.';
  const { story, logs } = await payoffRun('A grain of sand holds about 1.25e20 atoms', 'atoms', {
    'script#1': 'Which means one grain holds an almost unimaginable number of atoms.',
    'script#2': answer,
  });
  const rejected = rejectionsOf(logs);
  assert.equal(rejected.length, 1, rejected.join('\n'));
  assert.match(
    rejected[0] ?? '',
    /the payoff shot \(4\) must say the answer's own number in words \("one hundred and twenty-five quintillion"/,
  );
  assert.equal(story.shots[3]?.lines[0]?.text, answer);

  // past sextillion: the hint must read back as the value (5.97e24 was offered as "five thousand ... sextillion", read as 9.7e23)
  const mass = 'Which means the Earth weighs about five point nine seven septillion kilograms.';
  const earth = await payoffRun("The Earth's mass is about 5.97e24 kg", 'weighs', {
    'script#1': 'Which means the Earth weighs an unimaginable amount.',
    'script#2': mass,
  });
  assert.match(rejectionsOf(earth.logs)[0] ?? '', /\("five point nine seven septillion"/);
  assert.equal(earth.story.shots[3]?.lines[0]?.text, mass);

  // a number with no spoken form the trace reads back (below 1e-6) is asked for, never a reason to stop the run
  const vague = 'Which means an atom is far too small to picture.';
  const tiny = await payoffRun('An atom is about 1e-10 m wide', 'atom', { script: vague });
  assert.ok(
    tiny.logs.some((l) =>
      l.startsWith('script: kept the answer with only craft problems left: the payoff shot (4)'),
    ),
    tiny.logs.join('\n'),
  );
  assert.equal(tiny.story.shots[3]?.lines[0]?.text, vague);

  // a missing answer is asked for, never the reason a run ends: after the last try the script is kept
  const never = await payoffRun('A grain of sand holds about 1.25e20 atoms', 'atoms', {
    script: 'Which means one grain holds an almost unimaginable number of atoms.',
  });
  assert.ok(
    never.logs.some((l) =>
      l.startsWith('script: kept the answer with only craft problems left: the payoff shot (4)'),
    ),
    never.logs.join('\n'),
  );

  // a date's day is said as an ordinal and a year as a year: neither is asked for (QC1 Norway demanded "twenty-six")
  const date = await payoffRun('The union with Sweden ended on 26 October 1905', 'ended', {
    script: 'Which means the union with Sweden ended on the twenty-sixth of October.',
  });
  assert.ok(!date.logs.some((l) => l.includes('must say the answer')), date.logs.join('\n'));
});

await test('time runs forward for BC years and "years ago" too', async () => {
  const dated = (...when: string[]) => ({
    ...SPINE,
    shots: SPINE.shots.map((s, i) => ({ ...s, when: when[i] ?? '' })),
  });
  for (const order of [
    ['', '753 BC', '509 BC', '264 BC', ''],
    ['', '252 million years ago', '201 million years ago', '145 million years ago', ''],
    ['', '264 BC', '1905', '1914', ''],
    // QC1 Panama: context from an earlier time, marked as such, is no jump back
    ['', '1903', 'background: 1886', '1904', ''],
  ]) {
    const { logs } = await runWriter({ ...passed(), 'spine#1': dated(...order) });
    assert.ok(
      !logs.some((l) => l.startsWith('spine rejected')),
      `${order.join(', ')}\n${logs.join('\n')}`,
    );
  }
  const back = await runWriter({
    ...passed(),
    'spine#1': dated(
      '',
      '145 million years ago',
      '252 million years ago',
      '201 million years ago',
      '',
    ),
  });
  assert.match(
    back.logs.find((l) => l.startsWith('spine rejected')) ?? '',
    /shot 3 \("when": "252 million years ago"\) goes back in time after shot 2/,
  );
});

await test('the idea and takeaway are checked: an untraced number is sent back, a wrong takeaway takes the checker fix', async () => {
  const takeaway = 'An atom is about ten million times smaller than a grain of sand';
  const { story, calls, logs } = await runWriter({
    ...passed(),
    'spine#1': { ...SPINE, takeaway: 'An atom is about seven million times smaller than sand' },
    'spine#2': { ...SPINE, takeaway: 'Your whole life is barely a tenth of an atom' },
    factcheck: checked({
      problems: [
        {
          shot: 'takeaway',
          kind: 'wrong',
          claim: 'barely a tenth',
          problem: 'turned around',
          fix: takeaway,
        },
      ],
    }),
  });
  assert.match(
    logs.find((l) => l.startsWith('spine rejected')) ?? '',
    /the idea and takeaway say "seven million", which no fact on the sheet states/,
  );
  assert.match(
    userMessage(calls, 'factcheck'),
    /\nTAKEAWAY: Your whole life is barely a tenth of an atom\n/,
  );
  assert.equal(story.takeaway, takeaway);
  assert.ok(userMessage(calls, 'script-revise#1').includes(`come away with: "${takeaway}"`));
});

await test('a script keeps the speaking rate it was written for, and only a voice switch that moves it rewrites it', async () => {
  const { story } = await runWriter(passed());
  assert.equal(story.wps, 2.5);
  assert.equal(story.voice_model, 'heygen-test');
  const eleven = { voice_model: 'eleven_v4', wps: 2.18 };
  assert.equal(rateMoved(eleven, 2.9, 'heygen'), true, 'eleven-v4 to heygen');
  assert.equal(rateMoved({ voice_model: 'heygen', wps: 2.9 }, 3.1, 'minimax'), false, 'within 15%');
  assert.equal(
    rateMoved(eleven, 2.9, 'eleven_v4'),
    false,
    'the same voice measured at a new rate (a resumed cut) is kept',
  );
  assert.equal(rateMoved({}, 2.9, 'heygen'), false, 'an older checkpoint without a rate is kept');
});

await test('a fix that changes nothing is not logged as a rewrite', async () => {
  const { logs } = await runWriter(reviewed({ shots: [fixOf(2, LINES[1]?.[0] ?? '')] }));
  assert.ok(!logs.some((l) => l.startsWith('script-fix: rewrote')), logs.join('\n'));
  assert.ok(
    logs.includes('script-fix: no fix was taken for shots 2, 5; keeping the script'),
    logs.join('\n'),
  );
});

await test('a script line with a number not on the sheet is sent back', async () => {
  const wrong = LINES.map((l, i): [string, string] =>
    i === 2 ? ['So one millimetre holds a million picometres.', 'million'] : l,
  );
  const { story, calls } = await runWriter({
    facts: SHEET,
    spine: SPINE,
    'script#1': script(wrong),
    script: script(LINES),
    viewer: VIEWER,
    factcheck: checked({ problems: [] }),
  });
  assert.match(
    userMessage(calls, 'script#2'),
    /shot 3: "So one millimetre holds a million picometres\." says "a million", which no fact on the sheet states/,
  );
  assert.equal(lineOf(story, 3), LINES[2]?.[0]);
});

// ---------- scripts answer the request (#70) ----------
const flatViewer = { ...VIEWER, flat: [{ shot: 2, why: 'adds nothing' }] };

await test('the second fact check gets one fix pass: a wrong sheet fact reaches the shot using it, the screen can be fixed, and only what stays is reported', async () => {
  const shot5 =
    'So if an atom were one metre wide, the sand would reach ten thousand kilometres across.';
  const second = {
    facts: SHEET.facts.map((x) => ({
      id: x.id,
      verdict:
        x.id === 'f6'
          ? 'it adds a comparison to itself'
          : x.id === 'f5'
            ? 'says it of the wrong thing'
            : 'ok',
    })),
    lines: LINES.map((_, i) => ({ shot: i + 1, verdict: 'ok' })),
    problems: [
      {
        shot: 4,
        kind: 'wrong',
        claim: 'the counter',
        problem: 'the counter shows another number',
        fix: 'show 10 million',
      },
    ],
  };
  const { story, calls, logs } = await runWriter({
    ...passed(),
    viewer: flatViewer,
    'factcheck-2': second,
    'script-fix': {
      shots: [
        { ...fixOf(4, LINES[3]?.[0] ?? ''), see: 'A counter lands on 10 million' },
        fixOf(5, shot5),
      ],
    },
  });
  assert.match(
    userMessage(calls, 'script-fix'),
    /the sheet fact this shot uses is wrong: it adds a comparison to itself/,
  );
  assert.equal(story.shots[3]?.see, 'A counter lands on 10 million');
  assert.equal(lineOf(story, 5), shot5);
  const left = story.review?.factcheck2?.problems ?? [];
  assert.deepEqual(
    left.map((p) => [p.claim?.slice(0, 3), p.unused]),
    [['f5:', true]],
    'only the wrong fact no shot uses stays, marked',
  );
  assert.equal(story.review?.fixed2?.length, 2);
  assert.ok(logs.includes('fact check of the revision: 2 fixed, 1 left'), logs.join('\n'));
});

await test('a wrong fact two shots use stays reported until both are fixed', async () => {
  // review of #74: shot 2's fix was taken, shot 3's said a number no fact states, and the flag was dropped while shot 3 still said it
  const spine = {
    ...SPINE,
    shots: SPINE.shots.map((s, i) => (i === 2 ? { ...s, facts: ['f2', 'f3'] } : s)),
  };
  const second = {
    facts: SHEET.facts.map((x) => ({
      id: x.id,
      verdict: x.id === 'f2' ? 'the reference says something else' : 'ok',
    })),
    lines: LINES.map((_, i) => ({ shot: i + 1, verdict: 'ok' })),
    problems: [],
  };
  const { story, logs } = await runWriter({
    ...passed(),
    spine,
    viewer: flatViewer,
    'factcheck-2': second,
    'script-fix': {
      shots: [
        fixOf(2, 'But an atom is only about one hundred picometres wide.'),
        fixOf(3, 'So one millimetre holds a billion picometres, five hundred atoms.'),
      ],
    },
  });
  assert.ok(
    logs.some((l) => l.startsWith("script-fix: shot 3's fix says")),
    logs.join('\n'),
  );
  assert.deepEqual(
    (story.review?.factcheck2?.problems ?? []).map((p) => p.claim?.slice(0, 3)),
    ['f2:'],
  );
  assert.ok(logs.includes('fact check of the revision: 0 fixed, 1 left'), logs.join('\n'));

  // shot 2 fixed by the first pass and shot 3 by the second: fixed (it stayed listed, each pass judging only its own changes)
  const both = await runWriter({
    ...passed(),
    spine,
    viewer: flatViewer,
    'factcheck-2': second,
    'script-fix': {
      shots: [
        fixOf(2, 'But an atom is only about one hundred picometres wide.'),
        fixOf(3, 'So one millimetre holds a billion picometres, five hundred atoms.'),
      ],
    },
    'script-fix-2': { shots: [fixOf(3, 'So a single millimetre holds a billion picometres.')] },
  });
  assert.deepEqual(both.story.review?.factcheck2?.problems ?? [], []);
  assert.ok(
    both.logs.includes('fact check of the revision: 1 fixed, 0 left'),
    both.logs.join('\n'),
  );
});

await test('the fit can cut a shot that keeps a slightly rounded number its draft already said', async () => {
  // 9.8 million for 10 million is 2% off (allowed); 9.7 million is 3% (asked to fix, kept after the last try)
  const near = 'Which means an atom is nine point seven million times smaller than the sand.';
  const long = LINES.map((l, i): [string, string] =>
    i === 3
      ? [`${near} That is a gap far beyond anything you can picture in your mind today.`, 'million']
      : l,
  );
  const { story, logs } = await runWriter({
    ...passed(),
    script: script(long),
    'script-fit': { shots: [fixOf(4, near)] },
  });
  assert.equal(lineOf(story, 4), near, logs.join('\n'));
});

await test('the viewer judges the reel against the request, and a request left unanswered rebuilds the spine', async () => {
  const brief = `${BRIEF}\n\nGoal: The viewer should feel awe.`;
  const noAnswer = { ...VIEWER, answers_request: 'no: it never says how much smaller' };
  const { calls, logs } = await runWriter(
    { ...passed(), viewer: noAnswer, 'facts-answer': SHEET, 'spine-revise': SPINE },
    brief,
  );
  const input = userMessage(calls, 'viewer');
  assert.ok(input.startsWith(`YOUR REQUEST\n${BRIEF}\n\nTHE REEL\n`), input.slice(0, 120));
  assert.doesNotMatch(input, /Goal:/, "the intake's Goal line is no part of the request");
  assert.equal(steps(calls, 'spine-revise#1'), 1);
  assert.match(userMessage(calls, 'spine-revise#1'), /it never says how much smaller/);
  assert.ok(logs.includes('facts-answer: no fact added'), logs.join('\n'));
  assert.ok(logs.includes('spine-revise: the script was written again on the new spine'));
});

await test('an unanswered request asks the sheet once for what the viewer still wants; its new fact reaches the new spine', async () => {
  // QC4 Olympus: "taller than any mountain on Earth" with no Earth mountain on the sheet; the spine was rebuilt from the same sheet
  const noAnswer = {
    ...VIEWER,
    answers_request: 'no: it never says how wide a hair is',
    want: 'how the atom compares with a hair',
  };
  const hair = { id: 'f9', text: 'A human hair is about 0.1 mm wide', source: 'general' };
  const { calls, logs } = await runWriter({
    ...passed(),
    viewer: noAnswer,
    'facts-answer': { ...SHEET, facts: [...SHEET.facts, hair] },
    'spine-revise': SPINE,
    'factcheck-2-again': PROBLEMS,
  });
  assert.equal(steps(calls, 'facts-answer#1'), 1);
  const asked = userMessage(calls, 'facts-answer#1');
  assert.ok(
    asked.includes('It does not answer the request: no: it never says how wide a hair is'),
    asked,
  );
  assert.ok(asked.includes('They still want: how the atom compares with a hair'), asked);
  assert.ok(
    logs.includes('facts-answer: added "A human hair is about 0.1 mm wide"'),
    logs.join('\n'),
  );
  const spine = JSON.stringify(calls.find((c) => c.step === 'spine-revise#1'));
  assert.ok(
    spine.includes('A human hair is about 0.1 mm wide'),
    'the new fact reaches the rebuilt spine',
  );

  // a new fact that fails its check is dropped, as on the first sheet: a "brief" number the brief never states
  const bad = { id: 'f10', text: 'A human hair is 75 mm wide', source: 'brief' };
  const second = await runWriter({
    ...passed(),
    viewer: noAnswer,
    'facts-answer': { ...SHEET, facts: [...SHEET.facts, hair, bad] },
    'spine-revise': SPINE,
    'factcheck-2-again': PROBLEMS,
  });
  assert.ok(
    second.logs.includes('facts: dropped f10 (failed their check)'),
    second.logs.join('\n'),
  );
  assert.ok(
    second.logs.includes('facts-answer: added "A human hair is about 0.1 mm wide"'),
    second.logs.join('\n'),
  );
  assert.ok(!JSON.stringify(second.story).includes(bad.text));
});

await test('a calc using a quantity no fact states is told to put it on the sheet, not to drop the comparison', () => {
  const sheet = {
    ...SHEET,
    facts: [
      ...SHEET.facts,
      derived('f9', 'The atom is 1,000,000 times smaller than a hair', '0.1 mm / 100 pm'),
    ],
  };
  const e = errorsOf(sheet).find((x) => x.startsWith('fact f9')) ?? '';
  assert.ok(e.includes('0.1 mm, which no other fact on the sheet states'), e);
  assert.ok(e.includes('goes on the sheet first as its own fact'), e);
  assert.ok(e.includes('never drop a comparison the request asks for'), e);
});

await test('a sheet that cannot answer the request says what is missing', async () => {
  const { story, logs } = await runWriter({
    ...passed(),
    facts: { ...SHEET, missing: 'the width of a grain in atoms' },
  });
  assert.ok(
    logs.includes(
      'facts: the sheet cannot fully answer the request: the width of a grain in atoms',
    ),
  );
  assert.equal(story.missing, 'the width of a grain in atoms');
});

// QC3 atom (var/runs/qc3-atom): facts#2 asked for "Grain" (size, millimetres), the fetch gave 0 chars, and the sheet went on
// without the grain's size ("The reference does not state the size of a grain of sand ..."), so the reel never answered the request
const NO_GRAIN = {
  ...SHEET,
  question: 'How small is an atom?',
  answer: 'An atom is about 100 pm across.',
  payoff: 'f2',
  yardstick: '',
  need: [{ article: 'Grain', look_for: ['size', 'millimetres'] }],
  missing:
    'The reference does not state the size of a grain of sand, so it cannot support a direct numerical atom-to-grain comparison.',
  facts: [...BASE.filter((x) => x.id !== 'f1'), ...MOON],
};

await test('a missing fact whose fetch comes back empty is asked for once as a general value', async () => {
  const { story, calls, logs } = await runWriter({
    ...passed(),
    facts: NO_GRAIN,
    'facts-general': SHEET,
  });
  assert.ok(
    logs.includes('facts: fetched Grain (size, millimetres) (0 chars) for missing facts'),
    logs.join('\n'),
  );
  const asked = userMessage(calls, 'facts-general#1');
  assert.match(
    asked,
    /does not give what you asked for \(Grain \(size, millimetres\)\): the fetch found nothing/,
  );
  assert.match(
    asked,
    /the sheet says it is missing: The reference does not state the size of a grain/,
  );
  assert.match(asked, /add it as a "general" fact with its usual value/);
  assert.ok(
    logs.includes(
      'facts: asked for Grain (size, millimetres) as a general value: f1 "A grain of sand is about 1 mm across"',
    ),
    logs.join('\n'),
  );
  assert.equal(story.missing, undefined);
  assert.ok(
    !logs.some((l) => l.startsWith('facts: the sheet cannot fully answer')),
    logs.join('\n'),
  );

  // no general value added: the sheet stays, and only then is the gap reported missing
  const lacking = { ...SHEET, need: NO_GRAIN.need, missing: NO_GRAIN.missing };
  const none = await runWriter({ ...passed(), facts: lacking, 'facts-general': lacking });
  assert.ok(
    none.logs.includes(
      'facts: asked for Grain (size, millimetres) as a general value: no general fact added',
    ),
    none.logs.join('\n'),
  );
  assert.equal(none.story.missing, NO_GRAIN.missing);
  assert.equal(steps(none.calls, 'facts-general#1'), 1, 'asked once');
  assert.equal(steps(none.calls, 'facts-general#2'), 0, 'asked once');
  // an answer that empties "missing" without adding a fact leaves the gap reported
  const emptied = await runWriter({
    ...passed(),
    facts: lacking,
    'facts-general': { ...lacking, missing: '' },
  });
  assert.equal(emptied.story.missing, NO_GRAIN.missing);

  // the fetch found text, but the sheet built on it still lacks the value: asked for the same way
  const fetched = await runWriter(
    { ...passed(), facts: NO_GRAIN, 'facts-more': NO_GRAIN, 'facts-general': SHEET },
    BRIEF,
    {},
    { addArticles: () => Promise.resolve(1200) },
  );
  assert.equal(steps(fetched.calls, 'facts-more#1'), 1);
  const again = userMessage(fetched.calls, 'facts-general#1');
  assert.doesNotMatch(again, /the fetch found nothing/);
  assert.match(again, /the sheet says it is missing/);
  assert.equal(fetched.story.missing, undefined);

  // the fetch filled the gap: nothing more is asked
  const filled = await runWriter(
    { ...passed(), facts: NO_GRAIN, 'facts-more': SHEET },
    BRIEF,
    {},
    { addArticles: () => Promise.resolve(1200) },
  );
  assert.equal(steps(filled.calls, 'facts-general#1'), 0, filled.logs.join('\n'));
});

await test('spoken numbers are rounded, one quantity keeps one value, and a year is said in full', () => {
  const shot = (text: string) => ({ lines: [{ who: 'narrator', text }] });
  const facts = [
    { text: 'Proxima Centauri is 4.2465 ly away' },
    { text: 'Voyager 1 would take 73,775 years' },
    { text: 'It was found in 1915' },
  ];
  const errors = spokenErrors(
    [
      shot('Proxima Centauri is four point two four six five light-years away.'),
      shot('It was found in nineteen fifteen.'),
      shot('Voyager would need seventy-three thousand years.'),
      shot('Seventy-four thousand years, one way.'),
    ],
    facts,
  ).map(String);
  assert.equal(errors.length, 2, errors.join('\n'));
  assert.match(
    errors[0] ?? '',
    /^shot 1: .* says "four point two four six five" to 5 digits: say it rounded the way people say it \("about four point two"\)/,
  );
  assert.match(
    errors[1] ?? '',
    /^shots 3, 4 say "seventy three thousand", "seventy four thousand" for one number/,
  );
});

await test('the answer is said once: another shot saying it is sent back softly', async () => {
  const early = LINES.map((l, i): [string, string] =>
    i === 2
      ? ['So one millimetre holds a billion picometres, ten million atoms across.', 'billion']
      : l,
  );
  const { logs } = await runWriter({ ...passed(), 'script#1': script(early) });
  assert.match(
    logs.find((l) => l.startsWith('script rejected')) ?? '',
    /shot 3 already says the answer's number: say it in the payoff shot \(4\) only; the close may echo it once/,
  );
});

await test('the request states numbers, "nineteen zero five" is a year, and a question is no definition', async () => {
  const answerErrors = (answer: string, brief: string) =>
    factErrors(sheet([], { answer }), { ...env, brief })
      .map(String)
      .filter((e) => e.startsWith('the answer'));
  assert.deepEqual(
    answerErrors('In nineteen zero five the union ended.', 'How did Norway leave Sweden in 1905?'),
    [],
  );
  assert.equal(
    answerErrors('In nineteen zero five the union ended.', BRIEF).length,
    1,
    'not on the sheet nor in the request',
  );

  const question = LINES.map((l, i): [string, string] =>
    i === 0 ? ['How small is an atom next to a grain of sand?', 'sand'] : l,
  );
  const { logs } = await runWriter({ ...passed(), 'script#1': script(question) }, BRIEF, {
    hook: 'number or question',
  });
  assert.ok(!logs.some((l) => l.startsWith('script rejected')), logs.join('\n'));
  const plain = LINES.map((l, i): [string, string] =>
    i === 0 ? ['Picture one grain of sand on your fingertip.', 'sand'] : l,
  );
  const hook = await runWriter({ ...passed(), 'script#1': script(plain) }, BRIEF, {
    hook: 'number or question',
  });
  assert.ok(!hook.logs.some((l) => l.startsWith('script rejected')), 'the hook rule is gone');
});

await test('time runs forward by month and day within a year', async () => {
  const dated = (...when: string[]) => ({
    ...SPINE,
    shots: SPINE.shots.map((s, i) => ({ ...s, when: when[i] ?? '' })),
  });
  const ok = await runWriter({
    ...passed(),
    'spine#1': dated('', '7 June 1905', 'August 1905', '1906', ''),
  });
  assert.ok(!ok.logs.some((l) => l.startsWith('spine rejected')), ok.logs.join('\n'));
  const back = await runWriter({
    ...passed(),
    'spine#1': dated('', 'August 1905', '7 June 1905', '1906', ''),
  });
  assert.match(
    back.logs.find((l) => l.startsWith('spine rejected')) ?? '',
    /shot 3 \("when": "7 June 1905"\) goes back in time after shot 2 \("August 1905"\)/,
  );
});

// ---------- QC1b: grounded claims, no flagged line left, 2% spoken numbers ----------
await test('each claim the checker lists must cite sheet facts that state its numbers', async () => {
  const claims = (shot: number, claim: string, facts: string[]) => ({
    shot,
    verdict: 'ok',
    claims: [{ claim, facts, verdict: 'ok' }],
  });
  const { story, logs } = await runWriter({
    ...passed(),
    factcheck: checked({
      lines: [
        claims(1, 'an atom is smaller than a grain of sand', ['f1']),
        claims(2, 'an atom is one hundred picometres across', ['f2']),
        claims(3, 'a millimetre holds a billion picometres', ['f9']),
        claims(4, 'an atom is ten million times smaller', []),
        claims(5, 'the sand would be ten thousand kilometres wide', ['f2']),
      ],
      problems: [],
    }),
  });
  const found = (
    story.review as { factcheck?: { problems?: { shot?: number; problem?: string }[] } }
  ).factcheck?.problems;
  assert.deepEqual(
    (found ?? []).map((p) => [p.shot, p.problem?.replace("the engine's claim check: ", '')]),
    [
      [3, 'it cites f9, which the sheet does not have'],
      [4, 'it says a number but cites no fact on the sheet'],
      [5, 'it says "ten thousand", which f2 does not state (within 2%)'],
    ],
  );
  assert.ok(
    logs.some((l) => l.startsWith('factcheck: the claim check found 3')),
    logs.join('\n'),
  );
});

// a script whose shot 2 has a second line the second fact check flags
const twoLines = () => {
  const s = script(LINES);
  const shot2 = s.shots[1];
  if (shot2) shot2.lines.push({ who: 'narrator', text: 'That is almost none of it.' });
  return s;
};
const flagged = checked({
  problems: [
    {
      shot: 2,
      kind: 'wrong',
      claim: 'almost none of it',
      problem: 'it says almost none for a real share',
      fix: 'say the share',
    },
  ],
});

await test('a line still flagged after the fix gets a second fix pass, then is dropped if its shot keeps another line', async () => {
  const second = 'That is a tiny share of the grain.';
  const again = await runWriter({
    ...passed(),
    viewer: flatViewer,
    script: twoLines(),
    'script-revise': twoLines(),
    'factcheck-2': flagged,
    'script-fix': {
      shots: [
        {
          shot: 2,
          lines: [
            { who: 'narrator', text: LINES[1]?.[0] ?? '' },
            { who: 'narrator', text: 'That is five hundred of them.' },
          ],
        },
      ],
    },
    'script-fix-2': {
      shots: [
        {
          shot: 2,
          lines: [
            { who: 'narrator', text: LINES[1]?.[0] ?? '' },
            { who: 'narrator', text: second },
          ],
        },
      ],
    },
  });
  assert.equal(again.story.shots[1]?.lines[1]?.text, second, 'the second pass is taken');
  assert.ok(
    again.logs.includes('script-fix-2: rewrote shots 2 for the fact check'),
    again.logs.join('\n'),
  );

  const dropped = await runWriter({
    ...passed(),
    viewer: flatViewer,
    script: twoLines(),
    'script-revise': twoLines(),
    'factcheck-2': flagged,
  });
  assert.deepEqual(
    dropped.story.shots[1]?.lines.map((l) => l.text),
    [LINES[1]?.[0]],
    'the flagged line is dropped; the line with the cue word stays',
  );
  assert.ok(
    dropped.logs.some((l) =>
      l.startsWith('script-fix: dropped shot 2\'s line "That is almost none'),
    ),
    dropped.logs.join('\n'),
  );
  assert.deepEqual(dropped.story.review?.factcheck2?.problems ?? [], []);
  assert.equal(dropped.story.review?.fixed2?.[0]?.dropped, true);
});

// QC3 Norway shot 8: "That night, Oscar renounced his Norwegian throne rather than fight." was flagged (the night and the motive
// are invented), held the cue word "renounced", and shipped. Here shot 2's flagged line holds its cue word "picometres"
const withShot2 = (...texts: string[]) => {
  const s = script(LINES);
  const shot2 = s.shots[1];
  if (shot2) shot2.lines = texts.map((text) => ({ who: 'narrator', text }));
  return s;
};
const flaggedLine = (claim: string) =>
  checked({
    problems: [{ shot: 2, kind: 'wrong', claim, problem: 'it invents the time', fix: 'cut it' }],
  });
const CUE_LINE = LINES[1]?.[0] ?? '';
const flaggedRun = (s: ReturnType<typeof script>, claim: string, fixes: Record<string, unknown>) =>
  runWriter({
    ...passed(),
    viewer: flatViewer,
    script: s,
    'script-revise': s,
    'factcheck-2': flaggedLine(claim),
    ...fixes,
  });

await test('a flagged line never ships: the second fix may cut it with its cue word, and the cue moves', async () => {
  const cut = {
    shots: [
      {
        shot: 2,
        lines: [
          { who: 'narrator', text: 'But an atom is tiny.' },
          { who: 'narrator', text: 'That is almost none of it.' },
        ],
        cue: 'tiny',
      },
    ],
  };
  const { story, calls, logs } = await flaggedRun(
    withShot2(CUE_LINE, 'That is almost none of it.'),
    CUE_LINE,
    { 'script-fix': cut, 'script-fix-2': cut },
  );
  // the first pass keeps the cue word, so it cannot take a fix that cuts it
  assert.ok(
    logs.includes('script-fix: no fix was taken for shots 2; keeping the script'),
    logs.join('\n'),
  );
  const asked = JSON.parse(
    userMessage(calls, 'script-fix-2').replace(/\n\nReturn only the JSON object\.$/, ''),
  ) as { shots: { keep: string[]; cue_word?: string }[] };
  assert.deepEqual(asked.shots[0]?.keep, []);
  assert.equal(asked.shots[0].cue_word, 'picometres');
  assert.ok(
    logs.includes('script-fix-2: shot 2\'s cue moved from "picometres" to "tiny"'),
    logs.join('\n'),
  );
  assert.deepEqual(
    story.shots[1]?.lines.map((l) => l.text),
    ['But an atom is tiny.', 'That is almost none of it.'],
  );
  assert.equal(story.shots[1].cue?.word, 'tiny');
  assert.deepEqual(story.review?.factcheck2?.problems ?? [], []);
});

await test('a flagged line no fix takes is dropped, its cue word moving to a word the shot still says', async () => {
  const { story, logs } = await flaggedRun(
    withShot2(CUE_LINE, 'That is almost none of it.'),
    CUE_LINE,
    {},
  );
  assert.ok(
    logs.includes(
      `script-fix: dropped shot 2's line "${CUE_LINE}", still flagged: it invents the time; its cue moved from "picometres" to "almost"`,
    ),
    logs.join('\n'),
  );
  assert.deepEqual(
    story.shots[1]?.lines.map((l) => l.text),
    ['That is almost none of it.'],
  );
  assert.equal(story.shots[1].cue?.word, 'almost');
  assert.deepEqual(story.review?.factcheck2?.problems ?? [], []);

  // a shot with one line loses the claim's own sentence
  const one = await flaggedRun(
    withShot2(`${CUE_LINE} That is almost none of it.`),
    'almost none of it',
    {},
  );
  assert.deepEqual(
    one.story.shots[1]?.lines.map((l) => l.text),
    [CUE_LINE],
  );
  assert.ok(
    one.logs.some((l) =>
      l.startsWith('script-fix: dropped shot 2\'s sentence "That is almost none of it."'),
    ),
    one.logs.join('\n'),
  );

  // only a shot's one sentence stays, reported and warned about
  const only = await flaggedRun(withShot2(CUE_LINE), 'one hundred picometres across', {});
  assert.equal(lineOf(only.story, 2), CUE_LINE);
  assert.ok(
    only.logs.includes(
      'script-fix: WARNING: shot 2\'s line stays flagged (it is the shot\'s only sentence): "one hundred picometres across"',
    ),
    only.logs.join('\n'),
  );
  assert.equal(only.story.review?.factcheck2?.problems?.length, 1);
});

await test('a spoken number must be within 2% of the sheet, and the rounding hint stays within it', async () => {
  // 9.7 million for the sheet's 10 million: 3% off (5% used to pass it)
  const off = LINES.map((l, i): [string, string] =>
    i === 3
      ? ['Which means an atom is nine point seven million times smaller than the sand.', 'million']
      : l,
  );
  const { logs } = await runWriter({ ...passed(), 'script#1': script(off) });
  assert.match(
    logs.find((l) => l.startsWith('script rejected')) ?? '',
    /shot 4: .* says "nine point seven million", which no fact on the sheet states within 2%/,
  );
  // two digits would make 224.7 "two hundred and twenty" (2.1% off): the hint keeps three
  const hint = spokenErrors(
    [
      {
        lines: [
          { who: 'narrator', text: 'Its year lasts two hundred and twenty-four point seven days.' },
        ],
      },
    ],
    [{ text: 'A year lasts 224.7 days' }],
  ).map(String);
  assert.match(hint[0] ?? '', /\("about two hundred and twenty-five"\)/);
});

// ---------- the caller's facts with research off ----------
const SUPPLIED = [
  { id: 'f1', text: 'A grain of sand is about 1 mm across' },
  { id: 'f2', text: 'An atom is about 100 pm across' },
  { id: 'f5', text: 'An atom is smaller than the wavelength of visible light' },
];
const withSupplied = { ...env, supplied: SUPPLIED };

await test('supplied facts: a sheet of 3 passes; only supplied and derived facts may be on it', () => {
  const pinned = (extra: Fact[]): FactSheet => ({
    ...sheet([]),
    facts: [
      ...SUPPLIED.map((x) => ({ ...x, source: 'supplied' as const })),
      derived(
        'f4',
        'An atom is about 10 million times smaller than a grain of sand',
        '1 mm / 100 pm',
      ),
      ...extra,
    ],
  });
  const three = { ...pinned([]), facts: pinned([]).facts.slice(0, 3), payoff: 'f1' };
  assert.deepEqual(
    factErrors(
      { ...three, answer: 'A grain of sand is about 1 mm across.', yardstick: '' },
      withSupplied,
    ),
    [],
    'the floor is 3',
  );
  assert.match(
    factErrors({ ...three, facts: three.facts.slice(0, 2) }, withSupplied)[0]?.toString() ?? '',
    /need 10 to 20 facts/,
  );
  assert.match(
    factErrors({ ...three, facts: three.facts.slice(0, 2) }, env)[0]?.toString() ?? '',
    /need 10 to 20 facts/,
    'research keeps its floor of 6',
  );
  assert.deepEqual(factErrors(pinned([]), withSupplied), []);
  const extra = factErrors(
    pinned([{ id: 'g1', text: 'Sand is mostly quartz', source: 'general' }]),
    withSupplied,
  );
  assert.equal(extra.length, 1);
  assert.match(extra[0]?.toString() ?? '', /fact g1 is not one of the supplied facts/);
  assert.equal(extra[0]?.drop, 'g1');
  // "supplied" is no source without supplied facts
  assert.match(
    factErrors(
      pinned([
        { id: 's1', text: 'One', source: 'supplied' },
        { id: 's2', text: 'Two', source: 'supplied' },
      ]),
      env,
    )
      .map((e) => e.toString())
      .join('\n'),
    /"source" must be reference, brief, general or derived/,
  );
});

await test('pinSupplied and keepSupplied put back the supplied text and drop what is not supplied', () => {
  const f = {
    ...sheet([]),
    facts: [
      { id: 'f1', text: 'Sand is 1 mm wide', source: 'general' as const },
      {
        id: 'f2',
        text: 'An atom is about 100 pm across',
        source: 'reference' as const,
        quote: 'q',
      },
      { id: 'g1', text: 'Not supplied', source: 'brief' as const },
      F4,
    ],
  };
  assert.equal(pinSupplied({ ...f, facts: [] }, SUPPLIED).facts.length, 0);
  const { f: kept, gone } = keepSupplied(f, SUPPLIED);
  assert.deepEqual(gone, ['g1']);
  assert.deepEqual(
    kept.facts.map((x) => [x.id, x.text, x.source]),
    [
      ['f1', 'A grain of sand is about 1 mm across', 'supplied'],
      ['f2', 'An atom is about 100 pm across', 'supplied'],
      ['f4', F4.text, 'derived'],
    ],
  );
  assert.equal(kept.facts[1]?.quote, undefined);
});

await test('research off: the sheet holds only supplied ids and derived facts, and nothing is fetched', async () => {
  const sheetOut = {
    ...SHEET,
    // M3 re-words f1, adds a "general" fact and a "reference" one, and asks for an article
    facts: [
      { id: 'f1', text: 'Sand grains are about a millimetre wide', source: 'general' },
      ...SHEET.facts.slice(1),
      { id: 'g9', text: 'Quartz is the commonest sand mineral', source: 'general' },
      { id: 'r9', text: 'Sand forms by erosion', source: 'reference', quote: 'x' },
    ],
    need: [{ article: 'Sand', look_for: ['grain'] }],
  };
  let fetched = 0;
  const { story, calls } = await runWriter(
    { ...reviewed({ shots: [] }), facts: sheetOut },
    BRIEF,
    {},
    {
      supplied: SUPPLIED,
      addArticles: () => {
        fetched++;
        return Promise.resolve(10);
      },
    },
  );
  assert.equal(fetched, 0, 'the facts step asks for no article');
  assert.ok(
    !calls.some((c) => c.step === 'facts-more' || c.step === 'facts-general'),
    'no second look-up step',
  );
  assert.match(userMessage(calls, 'facts#1'), /caller's own list of facts/);
  const ids = story.facts.map((x) => x.id);
  assert.ok(!ids.includes('g9') && !ids.includes('r9'), ids.join());
  const by = Object.fromEntries(story.facts.map((x) => [x.id, x]));
  assert.equal(by['f1']?.text, 'A grain of sand is about 1 mm across');
  assert.equal(by['f1'].source, 'supplied');
  assert.equal(by['f2']?.source, 'supplied');
  assert.equal(by['f4']?.source, 'derived');
  for (const x of story.facts) {
    assert.ok(
      x.source === 'derived' || SUPPLIED.some((s) => s.id === x.id && s.text === x.text),
      x.id,
    );
  }
});

await test('research off: a sheet left without the payoff fact or without 3 facts fails the step', async () => {
  const noPayoff = {
    ...SHEET,
    payoff: 'g9',
    facts: [...SHEET.facts, { id: 'g9', text: 'Sand is gritty', source: 'general' }],
  };
  await assert.rejects(
    runWriter({ ...reviewed({ shots: [] }), facts: noPayoff }, BRIEF, {}, { supplied: SUPPLIED }),
    /no usable fact sheet|do not make a usable fact sheet/,
  );
});

// ---------- review fixes: nothing derived from unsupplied facts, supplied ids stay with their claim ----------
const HAIR: Fact = { id: 'g1', text: 'A human hair is about 0.1 mm wide', source: 'general' };
const OFF_HAIR = derived('d9', 'A grain of sand is 10 times wider than a hair', '1 mm / 0.1 mm');

await test('research off: a derived fact built on an unsupplied fact is dropped with it', async () => {
  const { story, logs } = await runWriter(
    { ...reviewed({ shots: [] }), facts: { ...SHEET, facts: [...SHEET.facts, HAIR, OFF_HAIR] } },
    BRIEF,
    {},
    { supplied: SUPPLIED },
  );
  const ids = story.facts.map((x) => x.id);
  assert.ok(!ids.includes('g1') && !ids.includes('d9'), ids.join());
  assert.ok(logs.includes('facts: dropped d9 (failed their check)'), logs.join('\n'));
  assert.ok(!JSON.stringify(story).includes('0.1 mm'));
});

await test('research off: a derived payoff resting on an unsupplied fact fails the step', async () => {
  await assert.rejects(
    runWriter(
      {
        ...reviewed({ shots: [] }),
        facts: {
          ...SHEET,
          payoff: 'd9',
          answer: 'A grain of sand is 10 times wider than a hair.',
          facts: [...SHEET.facts, HAIR, OFF_HAIR],
        },
      },
      BRIEF,
      {},
      { supplied: SUPPLIED },
    ),
    /do not make a usable fact sheet/,
  );
});

await test('research off: a derived fact may not take a supplied id', () => {
  const k7 = { id: 'k7', text: 'A human hair is about 0.1 mm wide' };
  const clash = {
    ...derived('k7', 'A grain of sand is 10 times wider than a hair', '1 mm / 0.1 mm'),
  };
  const f = { ...sheet([]), facts: [...pinnedBase(), clash, { ...HAIR, id: 'k8' }] };
  const errs = factErrors(f, { ...env, supplied: [...SUPPLIED, k7] }).map((e) => e.toString());
  assert.ok(
    errs.some((e) => /derived fact k7 uses the id of a supplied fact/.test(e)),
    errs.join('\n'),
  );
});
function pinnedBase(): Fact[] {
  return SUPPLIED.map((x) => ({ ...x, source: 'supplied' as const }));
}

await test('research off: facts-answer keeps a supplied fact under its id and never gives a derived fact a supplied id', async () => {
  const supplied = [
    ...SUPPLIED,
    { id: 'k7', text: 'A human hair is about 0.1 mm wide' },
    { id: 'f7', text: 'Sand is mostly quartz' },
  ];
  const noAnswer = {
    ...VIEWER,
    answers_request: 'no: it never says how wide a hair is',
    want: 'hair',
  };
  const k7 = { id: 'k7', text: 'A human hair is about 0.1 mm wide', source: 'supplied' };
  // the real k7 arrives, and a derived fact clashes with the sheet's f3 (renamed, not to the supplied f7)
  const again = derived('f3', 'A millimetre is 1,000,000,000 pm', '1 mm / 1 pm');
  const { story } = await runWriter(
    {
      ...passed(),
      viewer: noAnswer,
      'facts-answer': {
        ...SHEET,
        facts: [...SHEET.facts.filter((x) => x.id !== 'f3'), k7, again],
      },
      'spine-revise': SPINE,
      'factcheck-2-again': PROBLEMS,
    },
    BRIEF,
    {},
    { supplied },
  );
  const by = story.facts.filter((x) => x.id === 'k7');
  assert.equal(by.length, 1);
  assert.equal(by[0]?.source, 'supplied');
  assert.equal(by[0].text, 'A human hair is about 0.1 mm wide');
  const renamed = story.facts.find((x) => x.text === 'A millimetre is 1,000,000,000 pm');
  assert.ok(renamed && renamed.id !== 'f3' && renamed.id !== 'f7', JSON.stringify(renamed));
  assert.ok(story.facts.filter((x) => x.source === 'derived').every((x) => x.id !== 'k7'));
});

await test('research off: a facts-answer sheet that is not usable once unsupplied facts are dropped is not taken', async () => {
  const noAnswer = {
    ...VIEWER,
    answers_request: 'no: it never says how wide a hair is',
    want: 'hair',
  };
  const { story, logs } = await runWriter(
    {
      ...passed(),
      viewer: noAnswer,
      'facts-answer': { ...SHEET, payoff: 'd9', facts: [...SHEET.facts, HAIR, OFF_HAIR] },
      'spine-revise': SPINE,
      'factcheck-2-again': PROBLEMS,
    },
    BRIEF,
    {},
    { supplied: SUPPLIED },
  );
  assert.ok(
    logs.some((l) => l.startsWith('facts-answer: the new sheet is not usable')),
    logs.join('\n'),
  );
  assert.ok(!story.facts.some((x) => x.id === 'd9' || x.id === 'g1'));
});

await test('research off: facts-answer never takes a derived fact on a supplied id', async () => {
  const noAnswer = {
    ...VIEWER,
    answers_request: 'no: it never says how wide a hair is',
    want: 'hair',
  };
  const clash = derived('k7', 'A grain of sand is 10 times wider than a hair', '1 mm / 0.1 mm');
  const { story, logs } = await runWriter(
    {
      ...passed(),
      viewer: noAnswer,
      'facts-answer': { ...SHEET, facts: [...SHEET.facts, clash] },
      'spine-revise': SPINE,
      'factcheck-2-again': PROBLEMS,
    },
    BRIEF,
    {},
    { supplied: [...SUPPLIED, { id: 'k7', text: 'A human hair is about 0.1 mm wide' }] },
  );
  assert.ok(logs.includes('facts-answer: no fact added'), logs.join('\n'));
  assert.ok(!story.facts.some((x) => x.id === 'k7'));
});

// ---------- long caller ids: M3 reads short aliases, code maps them back ----------
const LONG = [
  { id: `claim-${'a'.repeat(40)}`, text: SUPPLIED[0]?.text ?? '' },
  { id: `claim-${'b'.repeat(40)}`, text: SUPPLIED[1]?.text ?? '' },
  { id: `claim-${'c'.repeat(40)}`, text: SUPPLIED[2]?.text ?? '' },
];
const aliased = (ids: string[]): Fact[] =>
  ids.map((id, i) => ({ id, text: LONG[i]?.text ?? '', source: 'supplied' as const }));
const SHEET_ALIASED = {
  ...SHEET,
  facts: [...aliased(['s1', 's2', 's3']), ...SHEET.facts.filter((x) => x.source === 'derived')],
};
const CHECKED_ALIASED = checked({
  facts: SHEET_ALIASED.facts.map((x) => ({ id: x.id, verdict: 'ok' })),
});
const SPINE_ALIASED = {
  ...SPINE,
  shots: SPINE.shots.map((s) => ({
    ...s,
    facts: s.facts.map((id) => (id === 'f1' ? 's1' : id === 'f2' ? 's2' : id)),
  })),
};

await test('long supplied ids: M3 reads aliases, the sheet and the script keep the real ids', async () => {
  const { story, calls } = await runWriter(
    {
      ...reviewed({ shots: [] }),
      facts: SHEET_ALIASED,
      spine: SPINE_ALIASED,
      factcheck: CHECKED_ALIASED,
      'factcheck-2': CHECKED_ALIASED,
    },
    BRIEF,
    {},
    {
      supplied: LONG,
      refBlock: () => `\n\nREFERENCE\n${LONG.map((x) => `${x.id}: ${x.text}`).join('\n')}`,
    },
  );
  assert.deepEqual(
    story.facts.filter((x) => x.source === 'supplied').map((x) => [x.id, x.text]),
    LONG.map((x) => [x.id, x.text]),
  );
  assert.deepEqual(story.shots[0]?.facts, [LONG[0]?.id]);
  assert.deepEqual(story.shots[1]?.facts, [LONG[1]?.id]);
  const seen = calls.map((c) => `${c.system}\n${c.messages.map((m) => m.content).join('\n')}`);
  assert.ok(
    seen.every((t) => !t.includes('claim-')),
    'no step shows M3 a real id',
  );
  assert.match(userMessage(calls, 'facts#1'), /s1, s2/);
  assert.match(calls.find((c) => c.step === 'facts#1')?.system ?? '', /s1: A grain of sand/);
});

await test('long supplied ids: a supplied fact twice keeps the first, with no error sent back', async () => {
  const twice = {
    ...SHEET_ALIASED,
    facts: [
      ...aliased(['s1', 's2', 's3']),
      aliased(['s2'])[0] as Fact,
      ...SHEET_ALIASED.facts.slice(3),
    ],
  };
  const { story, calls } = await runWriter(
    {
      ...reviewed({ shots: [] }),
      facts: twice,
      spine: SPINE_ALIASED,
      factcheck: CHECKED_ALIASED,
      'factcheck-2': CHECKED_ALIASED,
    },
    BRIEF,
    {},
    { supplied: LONG },
  );
  assert.equal(story.facts.filter((x) => x.id === LONG[1]?.id).length, 1);
  assert.equal(calls.filter((c) => c.step.startsWith('facts#')).length, 1, 'one answer');
});

await test('long supplied ids: an alias that does not exist, and a derived fact with an alias, are errors', () => {
  const unknown = {
    ...SHEET_ALIASED,
    facts: [
      ...SHEET_ALIASED.facts,
      { id: 's9', text: 'Sand is gritty', source: 'supplied' as const },
    ],
  };
  const errs = factErrors(unaliasSheet(unknown, LONG), { ...env, supplied: LONG }).map((e) =>
    e.toString(),
  );
  assert.ok(
    errs.some((e) => /fact s9 is not one of the supplied facts/.test(e)),
    errs.join('\n'),
  );
  const clash = {
    ...SHEET_ALIASED,
    facts: [...SHEET_ALIASED.facts, derived('s2', 'Sand is 10 times a hair', '1 mm / 0.1 mm')],
  };
  const errs2 = factErrors(unaliasSheet(clash, LONG), { ...env, supplied: LONG }).map((e) =>
    e.toString(),
  );
  assert.ok(
    errs2.some((e) => /derived fact s2 uses the short name/.test(e)),
    errs2.join('\n'),
  );
});

await test('long supplied ids: the real job ids round-trip through aliases', async () => {
  const { readFileSync } = await import('node:fs');
  const file = new URL('./fixtures/long-supplied-facts.json', import.meta.url);
  const real = JSON.parse(readFileSync(file, 'utf8')) as { id: string; text: string }[];
  const shown = aliasText(real.map((x) => `${x.id}: ${x.text}`).join('\n'), real);
  assert.ok(!shown.includes('claim-'));
  assert.ok(shown.startsWith('s1: '));
  const sheetOf = {
    ...sheet([]),
    facts: real.map((x, i) => ({
      id: `s${String(i + 1)}`,
      text: 'x',
      source: 'supplied' as const,
    })),
  };
  assert.deepEqual(
    unaliasSheet(sheetOf, real).facts.map((x) => x.id),
    real.map((x) => x.id),
  );
});

// ---------- ids that must not be aliased, and a sheet un-aliased once ----------
const textOf = (i: number): string => SUPPLIED[i]?.text ?? '';
const derivedOf = (): Fact[] => SHEET.facts.filter((x) => x.source === 'derived');
// a run whose supplied facts have `ids`; M3 answers with `shown` (what it was shown) for the same three facts
async function suppliedRun(
  ids: string[],
  shown: string[],
  more: Record<string, unknown> = {},
  brief = BRIEF,
) {
  const supplied = ids.map((id, i) => ({ id, text: textOf(i) }));
  const facts = [
    ...shown.map((id, i) => ({ id, text: textOf(i), source: 'supplied' as const })),
    ...derivedOf(),
  ];
  const ok = checked({ facts: facts.map((x) => ({ id: x.id, verdict: 'ok' })) });
  const at = (id: string): string => (id === 'f1' ? shown[0] : id === 'f2' ? shown[1] : id) ?? id;
  const spine = { ...SPINE, shots: SPINE.shots.map((x) => ({ ...x, facts: x.facts.map(at) })) };
  const out = await runWriter(
    {
      ...reviewed({ shots: [] }),
      facts: { ...SHEET, facts },
      spine,
      factcheck: ok,
      'factcheck-2': ok,
      ...more,
    },
    brief,
    {},
    {
      supplied,
      refBlock: () => `\n\nREFERENCE\n${supplied.map((x) => `${x.id}: ${x.text}`).join('\n')}`,
    },
  );
  return { ...out, supplied };
}

await test('supplied ids that look like aliases (s2, s1, s3) are not aliased and keep their own texts', async () => {
  assert.equal(aliasable([{ id: 's2', text: 'a' }]), false);
  const { story, calls, supplied } = await suppliedRun(['s2', 's1', 's3'], ['s2', 's1', 's3']);
  for (const x of supplied) assert.equal(story.facts.find((y) => y.id === x.id)?.text, x.text);
  assert.ok(
    calls
      .find((c) => c.step === 'facts#1')
      ?.system.includes(`s2: ${textOf(0)}\ns1: ${textOf(1)}\ns3: ${textOf(2)}`),
    'the REFERENCE reaches M3 as it was',
  );
  assert.doesNotMatch(userMessage(calls, 'facts#1'), /short: s1/);
});

await test('plain supplied ids (1, 2, 3) leave the brief and the texts byte for byte as they were', async () => {
  const brief = 'Compare 1 mm with 2 hairs and 3 atoms';
  const { story, calls, supplied } = await suppliedRun(['1', '2', '3'], ['1', '2', '3'], {}, brief);
  assert.ok(userMessage(calls, 'facts#1').startsWith(`Brief: ${brief}\n`));
  assert.ok(calls.find((c) => c.step === 'facts#1')?.system.includes(`1: ${textOf(0)}\n2: `));
  for (const x of supplied) assert.equal(story.facts.find((y) => y.id === x.id)?.text, x.text);
});

await test('long ids in a different order: the sheet is un-aliased once and every check sees the right fact', async () => {
  const ids = LONG.map((x) => x.id).reverse();
  const { story, supplied } = await suppliedRun(ids, ['s1', 's2', 's3']);
  assert.deepEqual(
    story.facts.filter((x) => x.source === 'supplied').map((x) => [x.id, x.text]),
    supplied.map((x) => [x.id, x.text]),
  );
  assert.deepEqual(story.shots[0]?.facts, [ids[0]]);
});

await test('a fact-check claim "s1: ..." (an alias or a colon id) reaches the shots that use the fact', async () => {
  for (const ids of [LONG.map((x) => x.id), ['doc:3', 'doc:4', 'doc:5']]) {
    const shown = ids[0]?.length === 45 ? ['s1', 's2', 's3'] : ids;
    const claim = `${shown[0] ?? ''}: ${textOf(0)}`;
    const bad = checked({
      facts: [...shown, 'f3', 'f4', 'f6'].map((id) => ({ id, verdict: 'ok' })),
      problems: [{ shot: 'sheet', kind: 'wrong', claim, problem: 'it is off', fix: '' }],
    });
    const { calls } = await suppliedRun(ids, shown, {
      factcheck: bad,
      'factcheck-2': bad,
      'script-fix': { shots: [] },
      'script-fix-2': { shots: [] },
    });
    assert.ok(
      calls.some((c) => c.step.startsWith('script-fix')),
      `the sheet claim of ${ids.join()} reached a shot`,
    );
  }
});

await test('long ids: facts-answer adds a supplied fact by its alias', async () => {
  const hair = { id: `claim-${'d'.repeat(40)}`, text: 'A human hair is about 0.1 mm wide' };
  const supplied = [...LONG, hair];
  const noAnswer = {
    ...VIEWER,
    answers_request: 'no: it never says how wide a hair is',
    want: 'hair',
  };
  const bigger = {
    ...SHEET_ALIASED,
    facts: [
      ...SHEET_ALIASED.facts.slice(0, 3),
      { id: 's4', text: hair.text, source: 'supplied' },
      ...SHEET_ALIASED.facts.slice(3),
    ],
  };
  const ok = checked({
    facts: [...bigger.facts.map((x) => ({ id: x.id, verdict: 'ok' }))],
  });
  const { story } = await runWriter(
    {
      ...reviewed({ shots: [] }),
      facts: SHEET_ALIASED,
      spine: SPINE_ALIASED,
      viewer: noAnswer,
      'facts-answer': bigger,
      'spine-revise': SPINE_ALIASED,
      factcheck: ok,
      'factcheck-2': ok,
      'factcheck-2-again': ok,
    },
    BRIEF,
    {},
    { supplied },
  );
  assert.equal(story.facts.filter((x) => x.id === hair.id).length, 1);
  assert.equal(story.facts.find((x) => x.id === hair.id)?.text, hair.text);
  assert.ok(!story.facts.some((x) => /^s\d$/.test(x.id)));
});

// Issue 114: job 4's review took the script from 91 budgeted words to 136, one shot at a time, with only a soft warning each time.
// plan.json is the cut the review was applied to (13, 12 and 26 words in shots 5 to 7), notes-3.json the review's new lines.
await test('review lines more than 15% past the word budget are refused; within-budget ones are accepted', async () => {
  const dir = path.join(import.meta.dirname, 'fixtures', 'haemoglobin');
  const plan = JSON.parse(await readFile(path.join(dir, 'plan.json'), 'utf8')) as Plan;
  const notes = JSON.parse(await readFile(path.join(dir, 'notes-3.json'), 'utf8')) as {
    lines: Record<string, Line[]>;
  };
  const budget = 91; // the run's own "over its budget of about 91"
  type Err = string & { soft?: true }; // errors are strings, soft ones String objects with soft: true
  type Line = { who: string; text: string };
  type Plan = {
    brief: string;
    story: { facts: { id: string; text: string }[] };
    shots: { cue: { word: string }; lines: Line[] }[];
  };
  const over = (k: number, lines: Line[]) =>
    (
      lineNoteErrors(plan.shots, k - 1, lines, plan.story.facts, budget, plan.brief) as Err[]
    ).filter((e) => e.includes('budget'));
  for (const k of [5, 6, 7]) {
    const errs = over(k, notes.lines[String(k)] as Line[]);
    assert.equal(errs.length, 1, `shot ${String(k)}`);
    assert.equal(errs[0]?.soft, undefined, `shot ${String(k)} is refused`);
  }
  // the lines the shot already has are accepted
  for (const k of [5, 6, 7])
    assert.deepEqual(over(k, (plan.shots[k - 1] as Plan['shots'][number]).lines), []);
  // the script is 103 words; one more is 104, inside 91 x 1.15 = 104.65: at most a soft warning
  const old = (plan.shots[4] as Plan['shots'][number]).lines;
  const first = old[0] as Line;
  const wordy = [{ ...first, text: `${first.text} too` }, ...old.slice(1)];
  const soft = over(5, wordy);
  assert.equal(soft.length, 1, 'one soft warning in the 5 to 15% band');
  assert.equal(soft[0]?.soft, true);
  // the refusal names the limit for the shot, so the next round can write to it
  assert.match(
    String(over(5, notes.lines['5'] as Line[])[0] ?? ''),
    /keep this shot's lines to at most \d+ words/,
  );
});

// ---------- #151: the model names the supplied facts f1, f2, ... instead of their ids ----------
const SUP151 = SUPPLIED.map((x, i) => ({ id: ['s1', 's2', 's3'][i] ?? '', text: x.text }));
const NAMED = (payoff: string, extra: Fact[] = []): FactSheet => ({
  ...SHEET,
  payoff,
  facts: [...BASE.map((x) => ({ ...x, source: 'supplied' as const })), ...extra, ...derivedOf()],
});
const env151 = { ...env, supplied: SUP151 };

await test('supplied facts named f1, f2, f5: each takes the id of the supplied text, the payoff follows', () => {
  const f = pinSupplied(structuredClone(NAMED('f2')), SUP151);
  assert.deepEqual(
    f.facts.map((x) => [x.id, x.source]),
    [
      ['s1', 'supplied'],
      ['s2', 'supplied'],
      ['s3', 'supplied'],
      ['f3', 'derived'],
      ['f4', 'derived'],
      ['f6', 'derived'],
    ],
  );
  assert.equal(f.payoff, 's2');
  assert.deepEqual(factErrors({ ...f, yardstick: '' }, env151), []);
  // spacing and edges do not matter, wording does
  const spaced = structuredClone(NAMED('f4'));
  spaced.facts[0] = { ...BASE[0], text: '  A grain of  sand is about 1 mm\nacross ' } as Fact;
  assert.equal(pinSupplied(spaced, SUP151).facts[0]?.id, 's1');
  const near = structuredClone(NAMED('f4'));
  near.facts[0] = { ...BASE[0], text: 'A grain of sand is about 1 mm wide' } as Fact;
  pinSupplied(near, SUP151);
  assert.equal(near.facts[0].id, 'f1', 'a near match is no match');
  assert.ok(
    factErrors(near, env151).some((e) =>
      /fact f1 is not one of the supplied facts/.test(String(e)),
    ),
  );
});

await test('supplied facts by text: a derived fact on a supplied id, or an id used twice, is not guessed', () => {
  // a derived fact on s2 holds that id: the supplied text stays f2 and is told to use s2
  const clash = structuredClone(NAMED('f4'));
  clash.facts[3] = { ...(clash.facts[3] as Fact), id: 's2' };
  pinSupplied(clash, SUP151);
  assert.deepEqual(
    clash.facts.map((x) => x.id),
    ['s1', 'f2', 's3', 's2', 'f4', 'f6'],
  );
  const errs = factErrors(clash, env151).map(String);
  assert.ok(
    errs.some((e) => /fact f2 is not one of the supplied.*use s2 for this text/.test(e)),
    errs.join('\n'),
  );
  assert.ok(errs.some((e) => /derived fact s2 uses the id of a supplied fact/.test(e)));
  // f2 twice: no reference to it can be followed
  const twice = structuredClone(NAMED('f4'));
  twice.facts.push({ ...(BASE[1] as Fact), source: 'supplied' });
  assert.ok(pinSupplied(twice, SUP151).facts.filter((x) => x.id === 'f2').length === 2);
  // the model's own f-ids may also name derived facts: f1..f3 supplied, f4 and f6 derived, nothing moves but the supplied
  const mixed = structuredClone(SHEET) as FactSheet;
  mixed.facts = [
    ...BASE.map((x) => ({ ...x, source: 'supplied' as const })),
    ...SHEET.facts.filter((x) => x.source === 'derived'),
  ];
  mixed.payoff = 'f6';
  pinSupplied(mixed, SUP151);
  assert.deepEqual(
    mixed.facts.map((x) => x.id),
    ['s1', 's2', 's3', 'f3', 'f4', 'f6'],
  );
  assert.equal(mixed.payoff, 'f6');
});

await test('supplied facts named f1: the sheet is taken, with the example in the prompt showing supplied ids', async () => {
  const swap = (id: string): string => ({ f1: 's1', f2: 's2', f5: 's3' })[id] ?? id;
  const spine = { ...SPINE, shots: SPINE.shots.map((x) => ({ ...x, facts: x.facts.map(swap) })) };
  const sheetOut = NAMED('f4');
  const ok = checked({
    facts: ['s1', 's2', 's3', 'f3', 'f4', 'f6'].map((id) => ({ id, verdict: 'ok' })),
  });
  const real = await readFile(
    path.join(import.meta.dirname, '../engine/prompts/facts.txt'),
    'utf8',
  );
  const { story, calls, logs } = await runWriter(
    { ...reviewed({ shots: [] }), facts: sheetOut, spine, factcheck: ok, 'factcheck-2': ok },
    BRIEF,
    {},
    { supplied: SUP151, prompt: (n) => (n === 'facts' ? real : `PROMPT ${n}`) },
  );
  assert.deepEqual(
    story.facts.map((x) => x.id),
    ['s1', 's2', 's3', 'f3', 'f4', 'f6'],
  );
  assert.ok(!calls.some((c) => c.step === 'facts#2'), 'accepted at the first answer');
  assert.ok(!logs.some((l) => /facts rejected/.test(l)), logs.join('\n'));
  const system = calls.find((c) => c.step === 'facts#1')?.system ?? '';
  assert.match(system, /\{"id": "s1", "text"/);
  assert.match(system, /"source": "supplied" \| "derived"/);
  assert.ok(!system.includes('"id": "f1"'));
  // without supplied facts the request is byte for byte the prompt's own
  const plain = await runWriter(
    reviewed({ shots: [] }),
    BRIEF,
    {},
    { prompt: (n) => (n === 'facts' ? real : `PROMPT ${n}`) },
  );
  assert.ok((plain.calls.find((c) => c.step === 'facts#1')?.system ?? '').startsWith(real));
  assert.ok(
    real.includes('{"id": "f1", "text"') &&
      real.includes('"source": "reference" | "brief" | "general" | "derived"'),
  );
});

// ---------- #151 review: matching by text never makes a duplicate id, never changes a text ----------
const T151 = ['Alpha is first', 'Beta is second', 'Gamma is third', 'Delta is fourth'];
const supOf = (texts: number[]) =>
  texts.map((t, i) => ({ id: `s${String(i + 1)}`, text: T151[t] ?? '' }));
const factsOf = (rows: [string, number][]): Fact[] =>
  rows.map(([id, t]) => ({ id, text: T151[t] ?? '', source: 'supplied' as const }));
const dupIds = (f: FactSheet): string[] => {
  const seen = new Set<string>();
  return f.facts.flatMap((x) => (seen.has(x.id) ? [x.id] : (seen.add(x.id), [])));
};

await test('supplied facts by text: a blocked move leaves no duplicate id (reviewed cases)', () => {
  const cases: [number[], [string, number][]][] = [
    [
      [0, 1, 2],
      [
        ['s1', 1],
        ['s2', 2],
        ['s3', 2],
      ],
    ],
    [
      [0, 1, 2, 3],
      [
        ['s1', 0],
        ['s2', 2],
        ['s3', 3],
        ['s4', 3],
      ],
    ],
    [
      [0, 1, 2],
      [
        ['f1', 0],
        ['s2', 0],
        ['f2', 1],
      ],
    ],
  ];
  for (const [texts, rows] of cases) {
    const f = pinSupplied(
      { ...sheet([]), facts: factsOf(rows), payoff: rows[0]?.[0] ?? '' },
      supOf(texts),
    );
    assert.deepEqual(dupIds(f), [], JSON.stringify(rows));
    assert.ok(
      !factErrors(f, { ...env, supplied: supOf(texts) }).some((e) => /used twice/.test(String(e))),
      JSON.stringify(rows),
    );
  }
  // the third case still moves what it safely can
  const third = pinSupplied(
    { ...sheet([]), facts: factsOf(cases[2]?.[1] ?? []), payoff: 'f1' },
    supOf([0, 1, 2]),
  );
  assert.deepEqual(
    third.facts.map((x) => x.id),
    ['s1', 's2', 'f2'],
  );
  assert.equal(third.payoff, 's1');
});

await test('supplied facts by text: a fact without an id and a missing payoff are not joined', () => {
  const f = pinSupplied(
    {
      ...sheet([]),
      facts: [{ text: T151[0], source: 'supplied' } as Fact],
      payoff: undefined as unknown as string,
    },
    supOf([0, 1, 2]),
  );
  assert.equal(f.payoff, undefined);
  assert.equal(f.facts[0]?.id, undefined);
});

await test('supplied facts by text: for any mix of ids and texts, no new duplicate id and no text changes', () => {
  let seed = 151;
  const rnd = (n: number): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  const IDS = ['s1', 's2', 's3', 's4', 'f1', 'f2', 'f3', 'd1'];
  for (let n = 0; n < 500; n++) {
    const texts = Array.from({ length: 2 + rnd(3) }, () => rnd(4));
    const facts: Fact[] = Array.from({ length: 1 + rnd(6) }, () => {
      const derivedFact = rnd(5) === 0;
      return {
        id: IDS[rnd(IDS.length)] ?? 'x',
        text: T151[rnd(5)] ?? 'Not supplied',
        source: derivedFact ? ('derived' as const) : ('supplied' as const),
      };
    });
    const f = { ...sheet([]), facts, payoff: IDS[rnd(IDS.length)] ?? '' };
    const before = new Set(dupIds(f)),
      texts0 = facts.map((x) => x.text);
    const after = structuredClone(f);
    pinSupplied(after, supOf(texts));
    // pinSupplied also puts the supplied text back on a fact with a supplied id; compare the matching step alone
    const moved = after.facts.map((x, i) => [x.id, facts[i]?.id]);
    for (const d of dupIds(after)) assert.ok(before.has(d), `${d} in ${JSON.stringify(f.facts)}`);
    for (const [i, x] of f.facts.entries()) {
      const was = moved[i]?.[1];
      if (was !== x.id) assert.fail('input changed');
      if (moved[i]?.[0] !== was)
        assert.equal(after.facts[i]?.text, texts0[i], 'a moved fact keeps its text');
    }
  }
});

await test("supplied facts by text: a valid supplied id wins, even with another supplied fact's text", () => {
  const supplied = [
    { id: 's1', text: 'A is 10 m' },
    { id: 's2', text: 'B is 30 m' },
    { id: 's3', text: 'C is 40 m' },
  ];
  const f = pinSupplied(
    {
      ...sheet([]),
      question: 'How long is B?',
      answer: 'It is 30 m.',
      yardstick: '',
      payoff: 's2',
      facts: [
        { id: 's1', text: 'A is 10 m', source: 'supplied' },
        { id: 's2', text: 'C is 40 m', source: 'supplied' },
        { id: 's3', text: 'C is 40 m', source: 'supplied' },
      ],
    },
    supplied,
  );
  assert.deepEqual(
    f.facts.map((x) => [x.id, x.text]),
    [
      ['s1', 'A is 10 m'],
      ['s2', 'B is 30 m'],
      ['s3', 'C is 40 m'],
    ],
  );
  assert.equal(f.payoff, 's2');
  assert.deepEqual(factErrors(f, { ...env, supplied }), []);
});

await test('supplied facts by text: no sheet that passes without matching fails with it (numbers in the texts)', () => {
  let seed = 7;
  const rnd = (n: number): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  const N = ['A is 10 m', 'B is 30 m', 'C is 40 m', 'D is 30 m'];
  const IDS = ['s1', 's2', 's3', 's1', 's2', 's3', 'f1', 'd1'];
  const sup = (k: number) =>
    Array.from({ length: k }, (_, i) => ({ id: `s${String(i + 1)}`, text: N[i] ?? '' }));
  let passed = 0;
  for (let n = 0; n < 4000; n++) {
    const supplied = sup(3 + rnd(2));
    const facts: Fact[] = Array.from({ length: 3 + rnd(3) }, () => ({
      id: IDS[rnd(IDS.length)] ?? 'x',
      text: N[rnd(4)] ?? '',
      source: 'supplied' as const,
    }));
    const f = {
      ...sheet([]),
      question: 'How long?',
      answer: 'It is 30 m.',
      yardstick: '',
      facts,
      payoff: IDS[rnd(IDS.length)] ?? '',
    };
    // what pinSupplied did before: by id alone
    const old = structuredClone(f);
    for (const x of old.facts) {
      const y = supplied.find((s) => s.id === x.id);
      if (y) x.text = y.text;
    }
    const without = factErrors(old, { ...env, supplied }).length === 0;
    const withIt =
      factErrors(pinSupplied(structuredClone(f), supplied), { ...env, supplied }).length === 0;
    if (without) {
      passed++;
      assert.ok(withIt, JSON.stringify(f.facts));
    }
  }
  assert.ok(passed > 20, `only ${String(passed)} sheets passed`);
});

await test("one why with the caller's own facts: the facts prompt shows their ids and the one-why rules, also when the sheet is completed", async () => {
  const own = SUPPLIED.map((x, i) => ({ id: `s${String(i + 1)}`, text: x.text }));
  const ON = { onewhy: true, journey: true, charts: true, view: true, ink: true };
  const texts = new Map<string, string>();
  for (const n of ['facts', 'factswhy'])
    texts.set(n, promptFor(n, (await readFile(path.join(import.meta.dirname, `../engine/prompts/${n}.txt`), 'utf8')).replace(/\r\n/g, '\n'), ON)); // prettier-ignore
  const calls: Call[] = [];
  const swap = (id: string): string => ({ f1: 's1', f2: 's2', f5: 's3' })[id] ?? id;
  const spine = { ...SPINE, why: 'atoms are small', shots: SPINE.shots.map((x) => ({ ...x, facts: x.facts.map(swap) })) }; // prettier-ignore
  const sheet = { ...SHEET, facts: SHEET.facts.filter((x) => ['f1', 'f2', 'f5'].includes(x.id) || x.source === 'derived').map((x) => (x.source === 'derived' ? x : { id: x.id, text: x.text, source: 'supplied' })) }; // prettier-ignore
  const ok = checked({ facts: ['s1', 's2', 's3', 'f3', 'f4', 'f6'].map((id) => ({ id, verdict: 'ok' })) }); // prettier-ignore
  const noAnswer = { ...VIEWER, answers_request: 'no: it never says why', want: 'why' };
  const answers: Record<string, unknown> = { ...reviewed({ shots: [] }), facts: sheet, spine, viewer: noAnswer, 'facts-answer': sheet, 'spine-revise': spine, factcheck: ok, 'factcheck-2': ok }; // prettier-ignore
  await runWriter(answers, BRIEF, { story: 'one why' }, {
    supplied: own,
    prompt: (n) => texts.get(n) ?? `PROMPT ${n}`,
    m3: (step, system, messages) => {
      calls.push({ step, system, messages: messages.map((m) => ({ ...m })) });
      return Promise.resolve(JSON.stringify(answers[step] ?? answers[step.replace(/#\d+$/, '')]));
    },
  }); // prettier-ignore
  for (const step of ['facts#1', 'facts-answer#1']) {
    const system = calls.find((c) => c.step === step)?.system ?? '';
    assert.match(system, /\{"id": "s1", "text".*"source": "supplied" \| "derived"/, step);
    assert.doesNotMatch(system, /"id": "f1"|"source": "reference" \|/, step);
    assert.match(system, /THIS TEMPLATE TELLS ONE WHY/, step);
    assert.match(system, /"question": "How does your kettle know when to stop\?"/, step);
    assert.match(system, /neither of the two when the REFERENCE is the caller's own list/, step);
  }
});

await test("the spine's request names the template's own step beats, and a chart only where charts are explained", async () => {
  const list = (s?: string): string[] =>
    (s ?? '')
      .split(',')
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean);
  const spineRequest = async (checks: Record<string, string>): Promise<string> => {
    let seen = '';
    await runWriter({}, BRIEF, checks, {
      list,
      m3: (step, _system, messages) => {
        if (step.startsWith('facts')) return Promise.resolve(JSON.stringify(SHEET));
        if (step.startsWith('spine')) seen = messages.at(-1)?.content ?? '';
        return Promise.reject(new Error('stop at the spine'));
      },
    }).catch(() => undefined);
    return seen;
  };
  const base = {
    story: 'one why',
    beats: 'hook, step, picture, answer',
    'required beats': 'hook, answer',
  };
  const own = await spineRequest({ ...base, steps: 'step' });
  assert.match(own, /At most \d steps? \("step" shots\) in a reel this long\./);
  assert.doesNotMatch(own, /"show"|"picture"/);
  const plain = await spineRequest(base);
  assert.match(plain, /\("show" shots\)/);
  const charts = await spineRequest({ ...base, charts: 'explained' });
  assert.match(charts, /"picture" beat is optional|"picture" shot/);
});
