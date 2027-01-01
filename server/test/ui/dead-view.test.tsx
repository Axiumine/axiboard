// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session that died before it saved a message has nothing in its Chat: opened with no view asked, as from the side bar,
// it shows its terminal, though the Chat was the last view of a session.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ViewDefinition } from '../../src/ui/contract';
import { keepDead } from '../../src/ui/dead-sessions';
import { usePlaces, type Places } from '../../src/ui/use-places';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';

const VIEWS: readonly ViewDefinition[] = [
  { id: 'sessions.chat', title: 'Chat', scope: 'session', component: () => null },
  { id: 'terminal.live', title: 'Terminal', scope: 'session', component: () => null },
];

test('a dead session opens on its terminal, another one on the view used last', async () => {
  const link = createFakeLink();
  keepDead(link, { sessionId: 'x', projectPath: '/code/web' });
  const hosts = createHosts(link, 'sessions.chat', { sessionId: 's1' });
  const shell: { places?: Places } = {};
  function Probe(): null {
    shell.places = usePlaces(hosts.navigation, VIEWS, (target) => target);
    return null;
  }
  const screen = await renderInShell(<Probe />, hosts);
  const top = (): unknown[] => [hosts.navigation.places.get().top.viewId, hosts.navigation.places.get().top.target.sessionId];
  const open = (viewId: string | undefined, sessionId: string): Promise<void> => screen.run(() => shell.places?.open(viewId, { sessionId }));
  await open(undefined, 's2');
  assert.deepEqual(top(), ['sessions.chat', 's2']);
  await open(undefined, 'x');
  assert.deepEqual(top(), ['terminal.live', 'x']);
  // The terminal was not chosen: the next live one opens on the Chat, as before.
  await open(undefined, 's3');
  assert.deepEqual(top(), ['sessions.chat', 's3']);
  // The Chat asked for by name is shown.
  await open('sessions.chat', 'x');
  assert.deepEqual(top(), ['sessions.chat', 'x']);
  await screen.destroy();
});
