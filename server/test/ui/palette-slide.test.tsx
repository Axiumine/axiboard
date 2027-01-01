// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The palette while what it was opened on ends: its highlight never moves to a command that stops or quits.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { App, createAppHosts } from '../../src/ui/app';
import type { ViewDefinition } from '../../src/ui/contract';
import { createDemoLink } from '../support/demo-data';
import { draw } from '../support/harness';
import { pressKey } from '../support/keys';

const views: ViewDefinition[] = [{ id: 'overview.all', title: 'Overview', scope: 'app', component: () => <text>the page</text> }];

test('a command that goes takes the highlight to no other, and back under it enter waits a moment', async (context) => {
  const ran: string[] = [];
  const hosts = createAppHosts(views);
  const screen = await draw(<App link={createDemoLink()} views={views} hosts={hosts} quit={() => ran.push('quit')} />, { width: 120, height: 30 });
  context.after(() => screen.destroy());
  // As the front of a session offers its Stop: taken back while the next session is read.
  const offer = (session: string) => hosts.commands.offer([{ id: 'stop', label: 'Stop', group: `Session · ${session}`, run: () => ran.push(session) }]);
  let withdraw = (): void => assert.fail('nothing offered');
  await screen.run(() => {
    withdraw = offer('Terminal');
  });
  await screen.press('ctrl+]', 'space');
  await screen.type('stop');
  assert.match(await screen.frame(), /› Stop +Session · Terminal[\s\S]*Quit and Stop All Sessions…/);
  await screen.run(() => withdraw());
  assert.match(await screen.frame(), /Quit and Stop All Sessions…/);
  assert.doesNotMatch(await screen.frame(), /› Quit and Stop/);
  await screen.press('return');
  assert.match(await screen.frame(), /Go to or run/);
  assert.deepEqual(hosts.dialogs.asked.get(), []);
  await screen.run(() => {
    withdraw = offer('Map zoom');
  });
  assert.match(await screen.frame(), /› Stop +Session · Map zoom/);
  await screen.run(() => pressKey(screen.setup.mockInput, 'return'));
  assert.deepEqual(ran, []);
  await screen.press('return');
  assert.deepEqual(ran, ['Map zoom']);
});
