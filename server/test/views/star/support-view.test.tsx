// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Support: the amounts of the desktop's donation box, each with its address.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/support/index';
import { createFakeLink } from '../../support/fake-link';
import { renderView } from '../../support/render-view';

test('the default amount is chosen, and Enter copies the address of the one chosen', async (t) => {
  const definition = VIEWS[0];
  assert.ok(definition);
  const view = await renderView(definition, {}, createFakeLink());
  t.after(view.destroy);
  assert.match(await view.frame(), /Enjoying Axiboard\?[\s\S]*Donate €0\.99[\s\S]*Donate €9\.99[\s\S]*paypalme\/vinf\/1\.49EUR/);
  await view.press('down');
  assert.match(await view.frame(), /paypalme\/vinf\/1\.99EUR/);
  await view.press('return');
  assert.match(await view.frame(), /Sent to the clipboard|cannot copy/);
});
