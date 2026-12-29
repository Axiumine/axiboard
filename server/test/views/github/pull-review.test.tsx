// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The review to send (pull-review.tsx).
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { REVIEW_EVENTS } from '@axiboard/shared/pulls-detail-model';
import { PullReview } from '../../../src/views/github/pull-review';
import { harness, type Harnessed, type Said } from '../../support/forges';
import type { Rendered } from '../../support/render-view';
import { aHead, editsOf, messageContextOf, mount } from './pull-fixtures';

interface Shown {
  readonly screen: Rendered;
  readonly h: Harnessed;
  readonly done: number[];
}

async function show(t: TestContext, mine: boolean, said: readonly Said[] = []): Promise<Shown> {
  const h = harness({ 'edit-pull-request': { ok: true } }, said);
  const done: number[] = [];
  const screen = await mount(t, <PullReview context={messageContextOf(h, aHead({ mine }))} focused onDone={() => done.push(1)} />, h);
  return { screen, h, done };
}

test('a comment needs its words, then is sent and the page is left', async (t) => {
  const { screen, h, done } = await show(t, false, [true]);
  assert.match(await screen.frame(), /Review #5/);
  await screen.press('ctrl+s');
  assert.deepEqual(h.notices, [{ text: 'Write what the review says.', kind: 'error' }]);
  assert.equal(done.length, 0);

  await screen.press('tab');
  await screen.type('Nice');
  await screen.press('ctrl+s');
  assert.deepEqual(editsOf(h), [{ kind: 'review', pullRequestId: 'PR_H', event: 'COMMENT', body: 'Nice' }]);
  assert.equal(done.length, 1);
});

test('another choice is an approval', async (t) => {
  const { screen, h } = await show(t, false, [true]);
  await screen.press('right', 'ctrl+s');
  assert.deepEqual(editsOf(h), [{ kind: 'review', pullRequestId: 'PR_H', event: 'APPROVE' }]);
});

test('on one of your own only a comment can be chosen', async (t) => {
  const { screen, h } = await show(t, true);
  assert.match(await screen.frame(), /does not let you approve/);
  await screen.press('right', 'ctrl+s');
  assert.equal(h.notices[0]?.text, 'Write what the review says.');
});

test('a choice that is not offered is a comment', async (t) => {
  const { screen, h } = await show(t, false);
  await screen.press('right');
  t.mock.method(REVIEW_EVENTS, 'map', () => []);
  await screen.press('ctrl+s');
  assert.deepEqual(h.notices, [{ text: 'Write what the review says.', kind: 'error' }]);
  assert.equal(h.asked.length, 0);
});
