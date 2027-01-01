// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is asked when the person says so: kept, changed only once there is one, a late answer dropped, and an answer that
// comes after the view was left shown when it is drawn again.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReactNode } from 'react';
import { createAsks, useAsked, type Asking } from '../../../src/views/knowledge/use-actions';
import { createFakeLink } from '../../support/fake-link';
import { createHosts, renderInShell } from '../../support/render-view';

const useKept = createAsks<number>();
const held: { asked?: Asking<number> } = {};

function Probe(): ReactNode {
  held.asked = useAsked(useKept('one'));
  const { data, error, loading } = held.asked;
  return <text>{`answer ${String(data)} ${error ?? 'fine'} ${loading ? 'busy' : 'idle'}`}</text>;
}

const deferred = () => {
  let answer = (value: number): void => assert.fail(`nothing asked: ${value}`);
  const promise = new Promise<number>((resolve) => {
    answer = resolve;
  });
  return { promise, answer: (value: number) => answer(value) };
};

const SIZE = { width: 60, height: 3 };

test('an answer is changed once there is one, and a later question wins', async () => {
  const screen = await renderInShell(<Probe />, createHosts(createFakeLink(), 'knowledge.graph', {}), SIZE);
  await screen.run(() => held.asked?.put((was) => was + 1));
  assert.match(await screen.frame(), /answer undefined fine idle/);
  const slow = deferred();
  await screen.run(() => held.asked?.ask(() => slow.promise));
  await screen.run(() => held.asked?.ask(() => Promise.resolve(1)));
  await screen.run(() => slow.answer(9));
  await screen.run(() => held.asked?.put((was) => was + 1));
  assert.match(await screen.frame(), /answer 2 fine idle/);
  await screen.run(() => held.asked?.ask(() => Promise.reject(new Error('no \u001b[31mgraph'))));
  assert.match(await screen.frame(), /answer 2 no graph idle/);
  await screen.run(() => held.asked?.clear());
  assert.match(await screen.frame(), /answer undefined fine idle/);
  await screen.destroy();
});

test('a question still out when the view is left is answered in the view drawn again', async () => {
  const hosts = createHosts(createFakeLink(), 'knowledge.graph', {});
  const first = await renderInShell(<Probe />, hosts, SIZE);
  const slow = deferred();
  await first.run(() => held.asked?.ask(() => slow.promise));
  await first.destroy();
  const again = await renderInShell(<Probe />, hosts, SIZE);
  assert.match(await again.frame(), /busy/);
  await again.run(() => slow.answer(7));
  assert.match(await again.frame(), /answer 7 fine idle/);
  await again.destroy();
});
