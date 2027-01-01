// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What views do when the palette asks them to as they open: a settings page, the list's search, a new agent, a new
// worktree; and the previous and next prompt of a chat.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS as SESSIONS } from '../../src/views/sessions/index';
import { VIEWS as SETTINGS } from '../../src/views/settings/index';
import { createFakeLink } from '../support/fake-link';
import { renderView } from '../support/render-view';
import { engine, open as openAgents } from './agents/fixtures';
import { FEAT } from './git-fixtures';
import { chatEngine, folder, showChat } from './support/chat';
import { listEngine } from './support/lists';
import { viewIn } from './support/pick';
import { infoWith } from './settings/fixtures';
import { view as worktrees } from './worktrees-fixtures';

test('Settings opens on the page asked for', async () => {
  const link = createFakeLink({ 'get-global-settings': infoWith({}), 'get-codex-models': [], 'updater-state': { mode: 'auto', phase: 'idle' }, 'get-app-version': '1.0.0' });
  const screen = await renderView(viewIn(SETTINGS, 'settings.settings'), { focusOn: { tab: 'notifications' } }, link, { width: 120, height: 40 });
  assert.match(await screen.frame(), /When a Session Finishes/);
  await screen.destroy();
});

test('the Sessions list opens with its search, and hides nothing it did not hide', async () => {
  const screen = await renderView(viewIn(SESSIONS, 'sessions.list'), { focusOn: { search: '1' } }, listEngine(), { width: 140, height: 30 });
  await screen.type('alp');
  assert.match(await screen.frame(), /alp/);
  assert.ok(screen.hints().some((hint) => hint.keys.includes('esc')));
  await screen.destroy();
});

test('Agents opens the menu of a new agent', async () => {
  const screen = await openAgents('agents.list', { focusOn: { new: '1' } }, engine());
  await screen.settle();
  assert.equal(screen.hosts.dialogs.asked.get()[0]?.title, 'New agent');
  await screen.destroy();
});

test('Worktrees opens its form of a new one on the repository asked for', async () => {
  const opened = await worktrees({}, { target: { projectId: 'asked', focusOn: { create: '/work/app' } } });
  assert.match(await opened.see(), /New worktree in app/);
  await opened.destroy();
});

test('a folder that is a worktree leads to its repository, and one of none is said', async () => {
  const linked = await worktrees({}, { target: { projectId: 'linked', focusOn: { create: FEAT.path } } });
  assert.match(await linked.see(), /New worktree in app/);
  await linked.destroy();
  const gone = await worktrees({}, { target: { projectId: 'gone', focusOn: { create: '/work/gone' } } });
  assert.match(await gone.see(), /That repository is not in this project any more/);
  await gone.destroy();
});

test('a chat offers the previous and the next prompt, unless Settings has them off', async (t) => {
  const offered = (screen: Awaited<ReturnType<typeof showChat>>) =>
    screen.hosts.stores.commands.offered
      .get()
      .flat()
      .filter((one) => one.group === 'Chat');
  const screen = await showChat(chatEngine(folder(t)), { height: 40 });
  assert.deepEqual(
    offered(screen).map((one) => one.id),
    ['previous-prompt', 'next-prompt'],
  );
  await screen.run(offered(screen)[1]?.run ?? assert.fail('no command'));
  await screen.destroy();
  const off = await showChat(chatEngine(folder(t), { settings: { promptNavigation: false } }), { height: 40 });
  assert.deepEqual(offered(off), []);
  await off.destroy();
});
