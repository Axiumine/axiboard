// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session waits for, and the words for its pull requests (shared/src/session-next-step.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { NEXT_STEPS, nextStepOf, mainPullRequest, toneOf, pullRequestText, pullRequestShort } = require(srcPaths.file('shared/src/session-next-step'));

const AT = new Date(2026, 0, 9, 8, 5).getTime();
const pr = (number, more = {}) => ({ url: `https://github.com/o/shop/pull/${number}`, repo: 'o/shop', number, title: '', isDraft: false, review: null, checks: null, state: 'OPEN', readAt: AT, ...more });
const merged = pr(1, { state: 'MERGED' });
const closed = pr(2, { state: 'CLOSED' });
const unknown = pr(3, { state: undefined, readAt: undefined });

test('the first rule that holds: it asks, it works, it awaits something, a pull request is open, all are over, none of these', () => {
  assert.deepEqual(
    NEXT_STEPS.map(([, label]) => label),
    ['Needs you', 'Working', 'Awaiting', 'In review', 'Done', 'Idle'],
  );
  assert.equal(nextStepOf('attention', [pr(4)]), 'attention');
  assert.equal(nextStepOf('working', [merged]), 'working');
  assert.equal(nextStepOf('awaiting', [pr(4)]), 'awaiting', 'it goes on by itself, before its pull request is looked at');
  for (const now of ['ready', 'idle', 'stopped']) {
    assert.equal(nextStepOf(now, [merged, pr(4)]), 'review', now);
    assert.equal(nextStepOf(now, [merged, closed]), 'done', now);
    assert.equal(nextStepOf(now, []), 'idle', now);
    assert.equal(nextStepOf(now, [unknown]), 'idle', 'nothing is known of it yet');
    assert.equal(nextStepOf(now, [unknown, merged]), 'done');
  }
});

test('the row shows the one with something to mend, else an open one, else the last', () => {
  const failed = pr(5, { checks: 'FAILURE' });
  const asked = pr(6, { review: 'CHANGES_REQUESTED' });
  assert.equal(mainPullRequest([]), undefined);
  assert.equal(mainPullRequest([pr(4), failed, merged]), failed);
  assert.equal(mainPullRequest([merged, pr(4), closed]).number, 4);
  assert.equal(mainPullRequest([merged, closed]), closed);
  assert.deepEqual([[], [pr(4)], [pr(4), failed], [asked], [merged, closed, unknown]].map(pullRequestShort), ['', '#4', '#5 ✕ +1', '#6 ✕', '#3 +2']);
  // A merged one has nothing to mend, whatever its checks were.
  assert.equal(pullRequestShort([pr(7, { state: 'MERGED', checks: 'FAILURE' })]), '#7');
});

test('each state has its colour', () => {
  const tones = [pr(4), pr(4, { isDraft: true }), pr(4, { checks: 'ERROR' }), pr(4, { isDraft: true, review: 'CHANGES_REQUESTED' }), merged, closed, unknown].map(toneOf);
  assert.deepEqual(tones, ['open', 'draft', 'trouble', 'trouble', 'merged', 'closed', 'unknown']);
});

test('the sentence says what it waits for, and when GitHub said so once that is old', () => {
  const say = (one, after = 0) => pullRequestText(one, AT + after);
  assert.equal(say(pr(4, { title: 'Fix the cart', checks: 'PENDING', review: 'APPROVED' })), 'o/shop#4 Fix the cart · open · checks running · approved');
  assert.equal(say(pr(4, { isDraft: true, checks: 'FAILURE', review: 'CHANGES_REQUESTED' })), 'o/shop#4 · draft · checks failed · changes requested');
  assert.equal(say(pr(4, { checks: 'SUCCESS', review: 'REVIEW_REQUIRED' }), 6 * 60_000), 'o/shop#4 · open · as of 2026-01-09 08:05');
  assert.deepEqual([say(merged, 1e9), say(closed, 1e9)], ['o/shop#1 · merged', 'o/shop#2 · closed']);
  assert.equal(say(unknown), 'o/shop#3 · not read from GitHub yet');
});
