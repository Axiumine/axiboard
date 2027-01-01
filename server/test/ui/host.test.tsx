// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A view drawn with no program around it has no data folder, and its alerts go nowhere.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useHost } from '../../src/ui/host';
import { draw } from '../support/harness';

test('with no host the data folder is none and an alert goes nowhere', async (t) => {
  function Tried() {
    const { dataDir, ring } = useHost();
    ring({ title: 'a', body: 'b' });
    return <text>{`[${dataDir}]`}</text>;
  }
  const screen = await draw(<Tried />, { width: 20, height: 3 });
  t.after(screen.destroy);
  assert.match(await screen.frame(), /\[\]/);
});
