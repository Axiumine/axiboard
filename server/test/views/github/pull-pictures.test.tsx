// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pictures of a pull request's conversation (pull-pictures.ts, pull-conversation.tsx).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PullConversation } from '../../../src/views/github/pull-conversation';
import { PullDetail, type PullLinks } from '../../../src/views/github/pull-detail';
import { harness, REF } from '../../support/forges';
import { madeUpNetwork } from '../../support/picture-network';
import { aHead, aMessage, aRepo, aThread, messageContextOf, mount } from './pull-fixtures';

const img = (name: string): string => `<p><img src="https://pictures.example.test/${name}.png" alt="${name}"></p>`;

test('i shows the pictures of the description, the comments and the review comments, over the conversation', async (t) => {
  madeUpNetwork(t, () => ({ status: 404 }));
  const h = harness();
  const head = aHead({ bodyHtml: img('one'), labels: [] });
  const talk = { head, items: [aMessage({ bodyHtml: img('two') })], threads: [aThread({ comments: [aMessage({ kind: 'review-comment', id: 'RC1', bodyHtml: img('three') })] })], hasNextPage: false, more: () => undefined };
  const screen = await mount(t, <PullConversation talk={talk} context={messageContextOf(h, head)} focused />, h);
  await screen.press('i');
  assert.match(await screen.frame(), /Picture 1 of 3/);
  await screen.press('c');
  assert.deepEqual(h.asked, []);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /Picture 1 of 3/);
  assert.doesNotMatch(await screen.frame(), /Labels:/);
});

test('a hidden comment’s pictures are not read, as its text is not shown', async (t) => {
  const h = harness();
  const head = aHead({ bodyHtml: '', labels: [] });
  const talk = { head, items: [aMessage({ bodyHtml: img('spam'), minimized: 'spam' })], threads: [], hasNextPage: false, more: () => undefined };
  const screen = await mount(t, <PullConversation talk={talk} context={messageContextOf(h, head)} focused />, h);
  await screen.press('i');
  assert.doesNotMatch(await screen.frame(), /Picture 1 of/);
});

test('while a picture is over a pull request’s page its actions, tabs and keys wait', async (t) => {
  madeUpNetwork(t, () => ({ status: 404 }));
  const head = aHead({ bodyHtml: img('one'), labels: [] });
  const h = harness({
    'get-pull-request-conversation': { ok: true, pr: head, threads: [], timeline: { items: [], totalCount: 0, hasNextPage: false, endCursor: null } },
    'get-pull-requests': { ok: true, repo: aRepo(), items: [] },
    'get-pull-request-commits': { ok: true, commits: [] },
  });
  const went: string[] = [];
  const nothing = (): void => undefined;
  const links: PullLinks = { review: () => went.push('review'), commit: nothing, file: nothing, all: nothing, log: nothing, conflicts: nothing, overlap: nothing };
  const screen = await mount(t, <PullDetail repo={REF} number={5} focused links={links} />, h);
  const reads = (): number => h.link.callsOf('get-pull-request-conversation').length;
  await screen.press('i');
  assert.match(await screen.frame(), /Picture 1 of 1/);
  const before = reads();
  assert.ok(!screen.hints().some((hint) => ['actions', 'tab', 'review'].includes(hint.label)));
  await screen.press('.', 'v', 'right', 'r');
  assert.deepEqual(h.asked, []);
  assert.deepEqual(went, []);
  assert.equal(reads(), before);
  assert.match(await screen.frame(), /Picture 1 of 1/);
  await screen.press('escape', 'v');
  assert.deepEqual(went, ['review']);

  // Another tab taken by the mouse closes the picture, and the page has its keys again.
  await screen.press('i');
  await screen.click('Commits');
  assert.doesNotMatch(await screen.frame(), /Picture 1 of 1/);
  await screen.press('v');
  assert.deepEqual(went, ['review', 'review']);
});
