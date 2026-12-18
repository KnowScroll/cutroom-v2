// cutroom-v2 #190 (D30): which full-size frames the check of a must-fix note gets.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ContentBlock, M3Request } from '../src/minimax.ts';
import { dropContradicted, noteTimes } from '../src/notecheck.ts';
import { mustFixNotes, Review } from '../src/record.ts';

const shot = { dur: 10, at: [2, 5.5, 9.2] };

await test('the frames a note names are sent, however it writes seconds, and none at the very end of the film', () => {
  assert.ok(noteTimes('At 4.68 seconds the label is cut off.', shot).includes(4.68));
  assert.ok(noteTimes('From 3 to 4 sec it is blank.', shot).includes(3));
  assert.ok(noteTimes('1.2 s: too small.', shot).includes(1.2));
  const whole = noteTimes('0.0-10.0 s: the haemoglobin never changes.', shot);
  assert.equal(whole[0], 0);
  assert.ok(Math.max(...whole) <= 9.9, whole.join());
});

await test('a frame the film does not have is left out, and the check goes on', async () => {
  const review = Review.parse({
    approve: false,
    summary: 'No.',
    scores: { hook: 4, clarity: 4, visual: 4, pacing: 4, audio: 4, fit: 4 },
    notes: { shots: { '1': '0.0-10.0 s: the label is cut off.' } },
    severity: { 'shot 1': 'must_fix' },
  });
  const picture: ContentBlock = { type: 'text', text: 'a frame' };
  const sent: M3Request[] = [];
  const { review: after } = await dropContradicted({
    review,
    shots: [{ ...shot, lines: 'It opens.', uses: [] }],
    sheets: [],
    frame: (_i, t) => Promise.resolve(t > 9 ? null : picture),
    step: 'review-1-notes',
    m3: (req) => {
      sent.push(req);
      return Promise.reject(new Error('asked'));
    },
  }).catch((e: unknown) => {
    assert.match(String(e), /asked/, 'it reaches the model call');
    return { review };
  });
  assert.equal(after, review);
  const text = JSON.stringify(sent[0]?.messages);
  assert.match(text, /Shot 1 at 0\.00 s/);
  assert.doesNotMatch(text, /Shot 1 at 9\./);
});

// D33 (#209): "small" covers small and medium; only "true", "unclear", a skipped note or an unusable answer keep a note blocking.
const noted = (text: string): Review =>
  Review.parse({
    approve: false,
    summary: 'No.',
    scores: { hook: 3, clarity: 3, visual: 3, pacing: 2, audio: 2, fit: 2 },
    notes: { shots: { '1': text, '2': 'the answer board is unreadable' } },
    severity: { 'shot 1': 'must_fix', 'shot 2': 'must_fix' },
  });
const run = async (answer: string, gates: string[] = []) => {
  const sent: M3Request[] = [];
  const picture: ContentBlock = { type: 'text', text: 'a frame' };
  const { review } = await dropContradicted({
    review: noted('the side tag is unreadable'),
    shots: [
      { ...shot, lines: 'It opens.', uses: [] },
      { ...shot, lines: 'It is 109 Earths.', uses: [] },
    ],
    gates,
    sheets: [],
    frame: () => Promise.resolve(picture),
    step: 'review-1-notes',
    m3: (req) => {
      sent.push(req);
      return Promise.resolve({
        text: answer,
        usage: { input: 1, cached: 0, output: 1, thinking: 0 },
        usd: 0,
      });
    },
  });
  return { review, sent };
};

await test('D33: a verified small or medium flaw becomes polish and no keyword brings it back; a true one blocks', async () => {
  const { review } = await run(
    JSON.stringify({
      checks: [
        { key: 'shot 1', frames_show: 'a side tag, partly small', verdict: 'small' },
        { key: 'shot 2', frames_show: 'the board is covered by the Sun', verdict: 'true' },
      ],
    }),
  );
  assert.deepEqual(mustFixNotes(review), ['shot 2']);
  assert.equal(review.severity?.['shot 1'], 'polish');
  assert.ok(review.softened_notes?.['shot 1']);
});

await test('D33: unclear, a skipped note, a key it was not asked about and an unusable answer leave every note blocking', async () => {
  for (const answer of [
    JSON.stringify({ checks: [{ key: 'shot 1', frames_show: 'cannot tell', verdict: 'unclear' }] }),
    JSON.stringify({ checks: [{ key: 'shot 9', frames_show: 'x', verdict: 'small' }] }),
    'not json at all',
    JSON.stringify({ checks: [{ key: 'shot 1', frames_show: '', verdict: 'small' }] }),
  ]) {
    const { review } = await run(answer);
    assert.deepEqual(mustFixNotes(review), ['shot 1', 'shot 2'], answer);
    assert.equal(review.softened_notes, undefined, answer);
  }
});

await test('D33: the measured blocking gate FAILs are sent to the check as certain', async () => {
  const { sent } = await run('{"checks": []}', ['FAIL static_band [block]: 16 (threshold <= 14)']);
  const text = JSON.stringify(sent[0]?.messages);
  assert.match(text, /these \[block\] gates FAIL/);
  assert.match(text, /static_band \[block\]: 16/);
  assert.match(sent[0]?.system ?? '', /BOTH small and medium/);
});
