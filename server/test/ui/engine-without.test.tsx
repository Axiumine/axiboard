// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shell over an engine that lacks some methods, or answers what it should not.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { App, createAppHosts } from '../../src/ui/app';
import { createFakeLink } from '../support/fake-link';
import { draw } from '../support/harness';

test('without the questions and the settings it draws all the same', async () => {
  const link = createFakeLink({ 'get-project-tree': { projects: [] }, 'get-projects': [], 'get-session-states': 'not a list', 'get-session-notices': {} }, { missing: ['get-confirmations', 'get-global-settings'] });
  const screen = await draw(<App link={link} views={[]} hosts={createAppHosts([])} prefixKey="ctrl+]" savePrefix={() => undefined} quit={() => undefined} />);
  assert.ok((await screen.frame()).includes('≡ Axiboard'));
  assert.deepEqual([link.callsOf('get-confirmations'), link.callsOf('get-global-settings')], [[], []]);
  await screen.destroy();
});
