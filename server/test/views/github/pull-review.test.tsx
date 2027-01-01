// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The review to send (pull-review.tsx).
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { useState, type ReactNode } from 'react';
import { unsavedOf } from '../../../src/ui/unsaved';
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
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), ['your review of #5']);
  await screen.press('ctrl+s');
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), []);
  assert.deepEqual(editsOf(h), [{ kind: 'review', pullRequestId: 'PR_H', event: 'COMMENT', body: 'Nice' }]);
  assert.equal(done.length, 1);
});

test('a review sent after its page was left goes back from nothing', async (t) => {
  const release: ((answer: unknown) => void)[] = [];
  const h = harness({ 'edit-pull-request': () => new Promise((done) => release.push(done)) }, [true]);
  const done: number[] = [];
  const leave: (() => void)[] = [];
  function Left(): ReactNode {
    const [here, setHere] = useState(true);
    leave[0] = () => setHere(false);
    return here ? <PullReview context={messageContextOf(h)} focused onDone={() => done.push(1)} /> : <text>left</text>;
  }
  const screen = await mount(t, <Left />, h);
  await screen.press('right', 'ctrl+s');
  await screen.run(() => leave[0]?.());
  await screen.run(() => release[0]?.({ ok: true }));
  assert.equal(editsOf(h).length, 1);
  assert.equal(done.length, 0);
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

test('ctrl+p previews the review, and its words are kept until it is sent', async (t) => {
  const { screen } = await show(t, false);
  await screen.press('ctrl+p');
  assert.match(await screen.frame(), /Nothing to preview\./);
  await screen.press('ctrl+p', 'tab');
  await screen.type('Kept words');
  await screen.press('ctrl+p');
  assert.match(await screen.frame(), /Kept words/);
  await screen.press('ctrl+p');
  assert.match(await screen.frame(), /Kept words/);
});
