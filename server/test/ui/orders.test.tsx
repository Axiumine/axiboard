// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a target asks of a view is done once (orders.ts), and only for what the view reads.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useState } from 'react';
import type { ViewTarget } from '../../src/ui/contract';
import { useKeys } from '../../src/ui/hooks';
import { takeOrder, useOrder } from '../../src/ui/orders';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';

test('the order of one target is taken once; a button pressed again gives another', () => {
  const focusOn = { new: '1', tab: '' };
  assert.equal(takeOrder(focusOn, 'new'), true);
  assert.equal(takeOrder(focusOn, 'new'), false);
  // What else the same target asks is its own, also when it is empty.
  assert.equal(takeOrder(focusOn, 'tab'), true);
  assert.equal(takeOrder({ new: '1' }, 'new'), true);
  assert.equal(takeOrder(undefined, 'new'), false);
  assert.equal(takeOrder({ number: '1' }, 'new'), false);
});

function Asked({ focusOn, ready, done }: Readonly<{ focusOn: ViewTarget['focusOn']; ready: boolean; done: string[] }>) {
  useOrder(focusOn, 'tab', ready, (value, asked) => done.push(`${value} of ${Object.keys(asked).join(' ')}`));
  return <text>asked</text>;
}

test('it is done once the view is ready, and not again when the place is shown again', async () => {
  const done: string[] = [];
  const focusOn = { tab: 'features' };
  const other = { find: 'x' };
  function Places() {
    const [at, setAt] = useState(0);
    useKeys(true, [{ key: 'n', run: () => setAt(at + 1) }]);
    // Not ready, then ready; gone; back with the same asking; then with another's, and with none.
    const shown = [<Asked key="a" focusOn={focusOn} ready={false} done={done} />, <Asked key="a" focusOn={focusOn} ready done={done} />, null, <Asked key="a" focusOn={focusOn} ready done={done} />, <Asked key="b" focusOn={other} ready done={done} />, <Asked key="c" focusOn={undefined} ready done={done} />];
    return shown[at] ?? null;
  }
  const screen = await renderInShell(<Places />, createHosts(createFakeLink(), 'x.y', {}), { width: 40, height: 4 });
  assert.deepEqual(done, []);
  await screen.press('n', 'n', 'n', 'n', 'n');
  assert.deepEqual(done, ['features of tab']);
  await screen.destroy();
});
