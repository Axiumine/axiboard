// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The numbers of the tabs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useState, type ReactNode } from 'react';
import { useKeys } from '../../src/ui/hooks';
import { useBadged, useTabBadge } from '../../src/ui/tab-badges';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';

function Badge({ count }: Readonly<{ count: number }>): ReactNode {
  useTabBadge('a.one', count);
  return null;
}

function Tabs(): ReactNode {
  const [count, setCount] = useState(2);
  const [shown, setShown] = useState(true);
  useKeys(true, [
    { key: 'n', run: () => setCount(0) },
    { key: 'g', run: () => setShown(false) },
    { key: 'b', run: () => setCount(5) },
  ]);
  const tabs = useBadged([
    { id: 'a.one', title: 'Queue' },
    { id: 'a.two', title: 'Other' },
  ]);
  return (
    <>
      {shown ? <Badge count={count} /> : null}
      <text>{tabs.map((tab) => tab.title).join(' | ')}</text>
    </>
  );
}

test('a tab carries its number while it is published and not zero', async (t) => {
  const screen = await renderInShell(<Tabs />, createHosts(createFakeLink(), 'a.one', {}), { width: 40, height: 5 });
  t.after(() => screen.destroy());
  assert.match(await screen.frame(), /Queue \(2\) \| Other/);
  await screen.press('n');
  assert.match(await screen.frame(), /Queue \| Other/);
  await screen.press('b');
  assert.match(await screen.frame(), /Queue \(5\)/);
  await screen.press('g');
  assert.match(await screen.frame(), /Queue \| Other/);
});
