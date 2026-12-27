// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A finding that comes back in the next review stops the job for a person.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { withRepeats } = require(srcPaths.file('factory/engine-repeats'));
const { afterOutcome } = require(srcPaths.file('src/common/factory/transitions'));

const LONG = 'The loop skips the first page because the index starts at one instead of zero.';
const REWORDED = 'The loop skips the first page: its index starts at one instead of zero.';
const finding = (where, problem) => ({ where, problem, fix: 'Fix it.' });
const changes = (...findings) => ({ code: { verdict: 'CHANGES', findings } });
const OUTCOME = { stage: 'review', changes: ['code'] };

/** Reviews of one job, round after round; what each says came back. */
function reviews() {
  const kept = new Map();
  const ctx = {
    deps: {
      files: {
        read: (p, j, n) => kept.get(n) ?? null,
        write: (p, j, n, text) => {
          kept.set(n, text);
        },
      },
    },
  };
  const review = (round, outputs) => withRepeats(ctx, { projectId: 'p', id: '1', round }, OUTCOME, outputs).repeated;
  return { ctx, kept, review };
}

test('the same file and most of the same words, in the next review, is the same problem', () => {
  const { review } = reviews();
  assert.equal(review(1, changes(finding('src/pages.js:3', LONG))), undefined);
  assert.equal(review(2, changes(finding('src/Pages.js:9', REWORDED))), `src/Pages.js:9: ${REWORDED}`);
  // A person was asked: what comes next is compared with nothing.
  assert.equal(review(3, changes(finding('src/pages.js:3', LONG))), undefined);
});

test('another file, other words, a few different words or no file are not', () => {
  const cases = [
    [finding('a.js:1', LONG), finding('b.js:1', LONG)],
    [finding('a.js:1', LONG), finding('a.js:1', 'The error of the request is swallowed and the user sees an empty list.')],
    [finding('a.js', 'No test here.'), finding('a.js', 'No check here.')],
    [finding('a.js', '?'), finding('a.js', '?')],
    [finding('', LONG), finding('', LONG)],
  ];
  for (const [first, second] of cases) {
    const { review } = reviews();
    review(1, changes(first));
    assert.equal(review(2, changes(second)), undefined);
  }
});

test('a few words are the same problem only word for word', () => {
  const { review } = reviews();
  review(1, changes(finding('a.js:1', 'Missing null check.')));
  assert.equal(review(2, changes(finding('a.js:4', 'Null check missing.'))), 'a.js:4: Null check missing.');
});

test('a review that passes, a new build, a file that cannot be read and findings that are not there compare nothing', () => {
  const passed = reviews();
  passed.review(1, changes(finding('a.js', LONG)));
  passed.review(2, { code: { verdict: 'PASS', findings: [] } });
  assert.equal(passed.review(3, changes(finding('a.js', LONG))), undefined);

  const again = reviews();
  again.review(2, changes(finding('a.js', LONG)));
  assert.equal(again.review(1, changes(finding('a.js', LONG))), undefined);

  const broken = reviews();
  for (const text of ['{', 'null', '{"round":1}']) {
    broken.kept.set('review-findings.json', text);
    assert.equal(broken.review(2, changes(finding('a.js', LONG))), undefined);
  }
  assert.equal(broken.review(3, { code: { verdict: 'CHANGES' }, ux: undefined }), undefined);
});

test('any other stage is left as it is', () => {
  const gate = { stage: 'gate', pass: true };
  assert.equal(withRepeats(reviews().ctx, {}, gate, {}), gate);
});

test('a repeated finding asks a person although rounds are left', () => {
  const job = { stage: 'review', round: 1, roundLimit: 3 };
  const next = afterOutcome(job, { ...OUTCOME, repeated: 'a.js: bad' }, { maxRounds: 3 });
  assert.deepEqual([next.stage, next.humanReason, next.round], ['needs-human', 'rounds', 1]);
  assert.match(next.question, /same problem in two reviews in a row.*a\.js: bad$/);
});
