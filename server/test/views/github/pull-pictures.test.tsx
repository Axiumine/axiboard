// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pictures of a pull request's conversation (pull-pictures.ts, pull-conversation.tsx).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PullConversation } from '../../../src/views/github/pull-conversation';
import { harness } from '../../support/forges';
import { aHead, aMessage, aThread, messageContextOf, mount } from './pull-fixtures';

const img = (name: string): string => `<p><img src="https://pictures.example.test/${name}.png" alt="${name}"></p>`;

test('i shows the pictures of the description, the comments and the review comments, over the conversation', async (t) => {
  t.mock.method(globalThis, 'fetch', () => Promise.resolve(new Response('no', { status: 404 })));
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
