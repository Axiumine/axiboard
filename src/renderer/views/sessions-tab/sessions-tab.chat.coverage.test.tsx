// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The chat view of a project's Sessions tab: its host loads once, follows the session in focus and lets go of it when Chat
// goes away. The module keeps the host between calls, so each test loads a fresh copy of it.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';

vi.mock('../../terminal/terminal-manager', async () => (await import('./sessions-tab.scenarios')).factories.terminalManager());
vi.mock('../../app/shell/sidebar-controls', async () => (await import('./sessions-tab.scenarios')).factories.sidebarControls());
vi.mock('../../ui/context-menu', async () => (await import('./sessions-tab.scenarios')).factories.contextMenu());
vi.mock('../plans/controller', async () => (await import('./sessions-tab.scenarios')).factories.plansController());
vi.mock('../project-page/routing', async () => (await import('./sessions-tab.scenarios')).factories.routing());
vi.mock('../tiles/tile-view', async () => (await import('./sessions-tab.scenarios')).factories.tileView());
vi.mock('../projects/helpers-island', async () => (await import('./sessions-tab.scenarios')).factories.helpersIsland());
vi.mock('../project-flows/island', async () => (await import('./sessions-tab.scenarios')).factories.flowsIsland());
vi.mock('../overview/overview', async () => (await import('./sessions-tab.scenarios')).factories.overview());
vi.mock('../overview/panel', async () => (await import('./sessions-tab.scenarios')).factories.overviewPanel());

type World = typeof import('./sessions-tab.scenarios');
type Tab = typeof import('./sessions-tab');
let world: World;
let tab: Tab;
let app: typeof import('../../app/shell/state').app;

beforeEach(async () => {
  vi.resetModules();
  world = await import('./sessions-tab.scenarios');
  tab = await import('./sessions-tab');
  app = (await import('../../app/shell/state')).app;
  world.resetWorld(tab.sessionsTab);
  tab.chatHostSource.load = null;
});

afterEach(() => {
  document.body.innerHTML = '';
});

const area = (): HTMLElement => must(document.getElementById('terminal-area'));

function chatOn(): void {
  world.openSession('a');
  app.activeSessionId = 'a';
  tab.setSessionsTabMode(world.P, 'chat');
}

test("the chat host loads once, shows the focused session's chat and lets go of it when Chat goes away", async () => {
  chatOn();
  const handle = { setSession: vi.fn(), dispose: vi.fn() };
  const mountChatHost = vi.fn().mockReturnValue(handle);
  tab.chatHostSource.load = vi.fn().mockResolvedValue({ mountChatHost });
  tab.syncSessionsBar();
  tab.refreshSessionsBar();
  expect(world.barOf().classList.contains('ax-chat')).toBe(true);
  expect(area().classList.contains('sessions-chat')).toBe(true);
  expect(tab.chatHostSource.load).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(handle.setSession).toHaveBeenCalledWith('a'));
  expect(mountChatHost).toHaveBeenCalledWith(document.getElementById('chat-view'));

  tab.setSessionsTabMode(world.P, 'terminal');
  const frame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(0);
    return 0;
  });
  tab.refreshSessionsBar();
  expect(handle.setSession).toHaveBeenLastCalledWith(null);
  expect(frame).toHaveBeenCalled();
  expect(tab.chatHostSource.load).toHaveBeenCalledTimes(1);
  frame.mockRestore();
});

test('a chat host that does not load is reported, and the next refresh may try again', async () => {
  chatOn();
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  tab.chatHostSource.load = vi.fn().mockRejectedValue(new Error('chunk'));
  tab.syncSessionsBar();
  await vi.waitFor(() => expect(error).toHaveBeenCalledWith('The chat view did not load', expect.any(Error)));
  await vi.waitFor(() => {
    tab.refreshSessionsBar();
    expect(tab.chatHostSource.load).toHaveBeenCalledTimes(2);
  });
  error.mockRestore();
});

test('a chat view with no container element loads nothing', () => {
  chatOn();
  document.getElementById('chat-view')?.remove();
  tab.chatHostSource.load = vi.fn();
  tab.syncSessionsBar();
  expect(tab.chatHostSource.load).not.toHaveBeenCalled();
});

test('without a way to load the host the chat view still shows its class', () => {
  chatOn();
  tab.syncSessionsBar();
  expect(area().classList.contains('sessions-chat')).toBe(true);
});
