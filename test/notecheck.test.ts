// cutroom-v2 #190 (D30): which full-size frames the check of a must-fix note gets.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ContentBlock, M3Request } from '../src/minimax.ts';
import { dropContradicted, noteTimes } from '../src/notecheck.ts';
import { Review } from '../src/record.ts';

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
