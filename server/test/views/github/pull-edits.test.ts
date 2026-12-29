// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pull request's title, sidebar and review (pull-edits.ts), with dialogs that answer from a script.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PullRequestReviewEvent } from '@axiboard/shared/remote/dto-review';
import { editSide, editTitle, reviewEvents, submitReview, newPull } from '../../../src/views/github/pull-edits';
import { harness, whileSending } from '../../support/forges';
import { aHead, editsOf, messageContextOf } from './pull-fixtures';

const DONE = '\u0000done';
const OK = { 'edit-pull-request': { ok: true } };

test('a title is changed only when it is new and fits', async () => {
  for (const said of [null, '  Teach the thing ']) {
    const h = harness(OK, [said]);
    await editTitle(messageContextOf(h));
    assert.equal(h.link.calls.length, 0);
  }
  const empty = harness(OK, ['   ']);
  await editTitle(messageContextOf(empty));
  assert.deepEqual(empty.notices, [{ text: 'A title cannot be empty.', kind: 'error' }]);

  const h = harness(OK, [' New title ']);
  await editTitle(messageContextOf(h));
  assert.equal(h.asked[0]?.initial, 'Teach the thing');
  assert.deepEqual(editsOf(h), [{ kind: 'title', pullRequestId: 'PR_H', title: 'New title' }]);
});

const PEOPLE = {
  ok: true,
  items: [
    { id: 'U1', login: 'ann', avatar: null },
    { id: 'U2', login: 'bob', avatar: null },
  ],
};

const HEAD = aHead({
  reviewers: [
    { kind: 'user', login: 'bob', name: 'Bob', state: 'APPROVED' },
    { kind: 'team', login: 'core', name: 'Core', state: 'REQUESTED' },
  ],
});

test('reviewers leave out the author and keep the teams asked', async () => {
  const h = harness({ ...OK, 'get-pull-request-candidates': PEOPLE }, ['bob', DONE]);
  await editSide(messageContextOf(h, HEAD), 'reviewers');
  assert.deepEqual(h.link.callsOf('get-pull-request-candidates')[0]?.[2], { kind: 'users' });
  assert.deepEqual(h.asked[0]?.titles, ['Done', '[x] bob']);
  assert.deepEqual(editsOf(h), [{ kind: 'reviewers', pullRequestId: 'PR_H', users: [], teams: ['core'] }]);
  assert.equal(h.sent[0]?.done, 'Reviewers updated.');
});

test('nothing changed or the choice left sends nothing', async () => {
  for (const said of [DONE, null]) {
    const h = harness({ ...OK, 'get-pull-request-candidates': PEOPLE }, [said]);
    await editSide(messageContextOf(h, HEAD), 'reviewers');
    assert.equal(h.link.callsOf('edit-pull-request').length, 0);
  }
});

test('assignees are chosen by id, the author too', async () => {
  const h = harness({ ...OK, 'get-pull-request-candidates': PEOPLE }, ['U1', DONE]);
  const head = aHead({ assignees: [{ id: 'U2', login: 'bob', avatar: null }] });
  await editSide(messageContextOf(h, head), 'assignees');
  assert.deepEqual(h.asked[0]?.titles, ['Done', '[ ] ann', '[x] bob']);
  assert.deepEqual(editsOf(h), [{ kind: 'assignees', pullRequestId: 'PR_H', add: ['U1'], remove: [] }]);
});

test('labels are named and chosen by id', async () => {
  const label = { id: 'L1', name: 'bug', color: 'ff0000', description: '' };
  const h = harness({ ...OK, 'get-pull-request-candidates': { ok: true, items: [label] } }, ['L1', DONE]);
  await editSide(messageContextOf(h, aHead({ labels: [label] })), 'labels');
  assert.deepEqual(h.link.callsOf('get-pull-request-candidates')[0]?.[2], { kind: 'labels' });
  assert.deepEqual(h.asked[0]?.titles, ['Done', '[x] bug']);
  assert.deepEqual(editsOf(h), [{ kind: 'labels', pullRequestId: 'PR_H', add: [], remove: ['L1'] }]);
});

const PART = { ...PEOPLE, totalCount: 9 };

test('a part of the list is asked again with a name', async () => {
  const h = harness({ ...OK, 'get-pull-request-candidates': PART }, [' bo ', DONE]);
  await editSide(messageContextOf(h), 'assignees');
  assert.deepEqual(h.link.callsOf('get-pull-request-candidates')[1]?.[2], { kind: 'users', query: 'bo' });
  assert.equal(h.asked.length, 2);
});

test('a name left stops, an empty one keeps the part that came', async () => {
  const left = harness({ ...OK, 'get-pull-request-candidates': PART }, [null]);
  await editSide(messageContextOf(left), 'assignees');
  assert.equal(left.asked.length, 1);

  const kept = harness({ ...OK, 'get-pull-request-candidates': PART }, ['  ', null]);
  await editSide(messageContextOf(kept), 'assignees');
  assert.equal(kept.link.callsOf('get-pull-request-candidates').length, 1);
  assert.deepEqual(kept.asked[1]?.titles, ['Done', '[ ] ann', '[ ] bob']);
});

test('an empty list says so, in the words of the side', async () => {
  const none = harness({ 'get-pull-request-candidates': { ok: true, totalCount: 2 } }, ['']);
  await editSide(messageContextOf(none), 'reviewers');
  assert.deepEqual(none.notices, [{ text: "No one else to ask: GitHub takes no review from the pull request's author.", kind: 'error' }]);

  const bare = harness({ 'get-pull-request-candidates': { ok: true } });
  await editSide(messageContextOf(bare), 'labels');
  assert.deepEqual(bare.notices, [{ text: 'Nothing found.', kind: 'error' }]);
});

test('a list that cannot be read is said', async () => {
  const h = harness({ 'get-pull-request-candidates': { ok: false, error: 'boom' } });
  await editSide(messageContextOf(h), 'labels');
  assert.deepEqual(h.notices, [{ text: 'boom', kind: 'error' }]);
  assert.equal(h.asked.length, 0);
});

test('on one of your own only a comment is open', () => {
  assert.deepEqual(
    reviewEvents(true).map((one) => one.disabled),
    [false, true, true],
  );
  assert.deepEqual(
    reviewEvents(false).map((one) => one.disabled),
    [false, false, false],
  );
});

test('a review with a problem is not sent', async () => {
  const h = harness(OK);
  assert.equal(await submitReview(messageContextOf(h, aHead({ mine: true })), 'APPROVE', ''), false);
  assert.equal(h.notices[0]?.kind, 'error');
  assert.equal(h.asked.length, 0);
});

test('an approval may say nothing', async () => {
  const h = harness(OK, [true]);
  assert.equal(await submitReview(messageContextOf(h), 'APPROVE', ' '), true);
  assert.equal(h.asked[0]?.title, 'Approve: #5?');
  assert.equal(h.asked[0].text, 'Without a comment.');
  assert.deepEqual(editsOf(h), [{ kind: 'review', pullRequestId: 'PR_H', event: 'APPROVE' }]);
});

test('a review takes its words and the pending review with it', async () => {
  const h = harness(OK, [true]);
  await submitReview(messageContextOf(h, aHead({ pendingReviewId: 'R9' })), 'COMMENT', 'Looks');
  assert.deepEqual(editsOf(h), [{ kind: 'review', pullRequestId: 'PR_H', event: 'COMMENT', body: 'Looks', pendingReviewId: 'R9' }]);
});

test('a review not confirmed is not sent', async () => {
  const h = harness(OK, [false]);
  assert.equal(await submitReview(messageContextOf(h), 'COMMENT', 'Looks'), false);
  assert.equal(h.link.calls.length, 0);
});

test('an event with no words of its own keeps its name', async () => {
  const h = harness(OK, [false]);
  const odd: { key: PullRequestReviewEvent } = { key: 'APPROVE' };
  Reflect.set(odd, 'key', 'DISMISS');
  await submitReview(messageContextOf(h), odd.key, 'x');
  assert.equal(h.asked[0]?.title, 'DISMISS: #5?');
});

test('while a change is on its way nothing is asked for', async () => {
  const h = harness();
  const busy = whileSending(messageContextOf(h));
  await editTitle(busy);
  await editSide(busy, 'reviewers');
  await newPull(busy);
  assert.deepEqual([h.asked, h.link.calls], [[], []]);
});

test('who reviews already is listed and ticked, though GitHub offers them no more', async () => {
  const h = harness({ ...OK, 'get-pull-request-candidates': PEOPLE }, [null]);
  await editSide(messageContextOf(h, aHead({ reviewers: [{ kind: 'user', login: 'copilot', name: '', state: 'COMMENTED' }] })), 'reviewers');
  // ann, the author, is not offered.
  assert.deepEqual(h.asked[0]?.titles, ['Done', '[x] copilot', '[ ] bob']);
});
