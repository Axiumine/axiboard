// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a view is asked to do as it opens is done once, and only for what it reads.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useState } from 'react';
import { useAskedOnce } from '../../src/ui/asked';
import type { ViewTarget } from '../../src/ui/contract';
import { useKeys } from '../../src/ui/hooks';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';

function Asked({ focusOn, ready, done }: Readonly<{ focusOn: ViewTarget['focusOn']; ready: boolean; done: string[] }>) {
  useAskedOnce(focusOn, 'tab', ready, (value) => done.push(value));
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
  assert.deepEqual(done, ['features']);
  await screen.destroy();
});
