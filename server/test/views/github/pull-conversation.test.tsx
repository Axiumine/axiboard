// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Conversation tab and how its pages are read (pull-conversation.tsx).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReactNode } from 'react';
import type { TimelineEvent } from '@axiboard/shared/remote/dto-review';
import { PullConversation, useTalk, type LoadedTalk } from '../../../src/views/github/pull-conversation';
import { harness, REF } from '../../support/forges';
import { aHead, aMessage, aThread, messageContextOf, mount } from './pull-fixtures';

function TalkProbe({ seen }: Readonly<{ seen: (talk: LoadedTalk) => void }>): ReactNode {
  seen(useTalk(REF, 5));
  return <text>probe</text>;
}

const page = (items: readonly unknown[], endCursor: string) => ({
  ok: true,
  pr: aHead(),
  threads: [aThread({ id: endCursor })],
  timeline: { items, totalCount: 2, hasNextPage: true, endCursor },
});

const PAGES = (...given: unknown[]): unknown => {
  const asked = JSON.stringify(given[2]);
  if (asked.includes('"after":"y"')) return { ok: true };
  if (asked.includes('"after":"x"')) return page([aMessage({ id: 'C2' })], 'y');
  return page([aMessage()], 'x');
};

test('a page more is read each time, until the last', async (t) => {
  const h = harness({ 'get-pull-request-conversation': PAGES });
  const seen: LoadedTalk[] = [];
  const screen = await mount(t, <TalkProbe seen={(talk) => seen.push(talk)} />, h);
  assert.equal(seen.at(-1)?.data?.items.length, 1);
  assert.equal(seen.at(-1)?.data?.hasNextPage, true);

  await screen.run(() => seen.at(-1)?.more());
  assert.equal(seen.at(-1)?.data?.items.length, 2);
  assert.equal(seen.at(-1)?.data?.hasNextPage, true);

  await screen.run(() => seen.at(-1)?.more());
  assert.equal(seen.at(-1)?.data?.items.length, 2);
  assert.equal(seen.at(-1)?.data?.threads.length, 2);
  assert.equal(seen.at(-1)?.data?.hasNextPage, false);
  assert.equal(h.link.callsOf('get-pull-request-conversation').length, 6);
});

test('a page with no timeline is the only one', async (t) => {
  const h = harness({ 'get-pull-request-conversation': { ok: true, pr: aHead() } });
  const seen: LoadedTalk[] = [];
  await mount(t, <TalkProbe seen={(talk) => seen.push(talk)} />, h);
  assert.deepEqual(seen.at(-1)?.data?.items, []);
  assert.equal(seen.at(-1)?.data?.hasNextPage, false);
});

test('no pull request in the answer, or a failed one, is an error', async (t) => {
  const none = harness({ 'get-pull-request-conversation': { ok: true } });
  const seen: LoadedTalk[] = [];
  await mount(t, <TalkProbe seen={(talk) => seen.push(talk)} />, none);
  assert.equal(seen.at(-1)?.error, 'The pull request could not be read.');

  const failed = harness({ 'get-pull-request-conversation': { ok: false } });
  await mount(t, <TalkProbe seen={(talk) => seen.push(talk)} />, failed);
  assert.equal(seen.at(-1)?.error, 'The conversation could not be read.');
});

const HEAD = aHead({
  checks: 'SUCCESS',
  reviewers: [{ kind: 'user', login: 'bob', name: 'Bob', state: 'CHANGES_REQUESTED' }],
  assignees: [{ id: 'U3', login: 'cat', avatar: null }],
  labels: [{ id: 'L1', name: 'bug', color: 'ff0000', description: '' }],
});

test('the facts stand above, and enter offers what may be done with an entry', async (t) => {
  const h = harness({}, [null, null, null]);
  const closed: TimelineEvent = { kind: 'event', type: 'closed', actor: 'bob', createdAt: null };
  const items = [aMessage({ kind: 'review', id: 'R1', body: 'Please fix', state: 'CHANGES_REQUESTED' }), closed];
  const talk = { head: HEAD, items, threads: [aThread({ reviewId: 'R1' })], hasNextPage: false, more: () => undefined };
  const screen = await mount(t, <PullConversation talk={talk} context={messageContextOf(h, HEAD)} focused />, h);
  const frame = await screen.frame();
  assert.match(frame, /All checks have passed/);
  assert.match(frame, /Reviewers: bob \(changes requested\) · Assignees: cat/);
  assert.match(frame, /Labels: ● bug/);

  await screen.press('return');
  await screen.press('down', 'down', 'return');
  await screen.press('down', 'return');
  await screen.press('c');
  assert.deepEqual(
    h.asked.map((one) => one.title),
    ["ann's message", 'src/a.ts', 'Comment on #5'],
  );
});

test('with more to read m loads it, and with no facts there are no lines', async (t) => {
  const h = harness();
  let more = 0;
  const load = (): void => {
    more += 1;
  };
  const head = aHead({ state: 'CLOSED' });
  const talk = { head, items: [], threads: [], hasNextPage: true, more: load };
  const screen = await mount(t, <PullConversation talk={talk} context={messageContextOf(h, head)} focused />, h);
  const frame = await screen.frame();
  assert.match(frame, /There is more: m loads it/);
  assert.doesNotMatch(frame, /Reviewers:/);
  await screen.press('m');
  assert.equal(more, 1);
});
