// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session window module in a page that is not a session window (the main window, a project window), and in one whose
// address cannot be read: no window state, no body class, and only the replay listener.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('../../app/shell/open-session', () => ({ openSession: vi.fn(), wrapLaunchNewSession: vi.fn() }));
vi.mock('../dialogs/session-launch', () => ({ wrapOpenRawTerminalSession: vi.fn() }));
vi.mock('../../terminal/terminal-manager', () => ({
  destroySession: vi.fn(),
  flushTerminalBuffer: vi.fn(),
  persistedTerminalSessions: () => [],
  showSession: vi.fn(),
  wrapShowSession: vi.fn(),
}));
vi.mock('../grid/grid-view', () => ({ wrapNavigateSession: vi.fn() }));
vi.mock('../../ui/tool-window', () => ({ setupWindowPin: vi.fn() }));
vi.mock('../tiles/tile-view', () => ({
  placeTileSplit: vi.fn(),
  removeFromSplit: vi.fn(),
  tileCurrentId: (id: string) => id,
  tileStore: vi.fn(),
  tileViewState: vi.fn(),
}));

beforeEach(() => {
  vi.resetModules();
  document.body.className = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  Reflect.deleteProperty(window, 'api');
});

test('a page without ?sessionWindow is no session window: no body class, no window listeners', async () => {
  history.replaceState(null, '', '/');
  const onTerminalReplayed = vi.fn();
  const onMoveSessionToWindow = vi.fn();
  Reflect.set(window, 'api', { onTerminalReplayed, onMoveSessionToWindow });
  const sw = await import('./session-window');
  const { sessionWindow } = await import('../../app/shell/window-mode');
  expect(sw.SESSION_WINDOW).toBeNull();
  expect(sessionWindow()).toBeNull();
  sw.installSessionWindow();
  expect(document.body.classList.contains('session-window')).toBe(false);
  expect(onTerminalReplayed).toHaveBeenCalledTimes(1);
  expect(onMoveSessionToWindow).not.toHaveBeenCalled();
});

test('an empty ?sessionWindow is none either', async () => {
  history.replaceState(null, '', '/?sessionWindow=');
  const sw = await import('./session-window');
  expect(sw.SESSION_WINDOW).toBeNull();
});

test('an address that cannot be read gives no session window', async () => {
  vi.stubGlobal('URLSearchParams', function broken() {
    throw new Error('no address');
  });
  const sw = await import('./session-window');
  expect(sw.SESSION_WINDOW).toBeNull();
});

test('the id of a terminal that replayed in the main window is handled by the registered listener', async () => {
  const handlers: Array<(id: unknown) => void> = [];
  Reflect.set(window, 'api', {
    onTerminalReplayed: (cb: (id: unknown) => void) => {
      handlers.push(cb);
    },
  });
  const sw = await import('./session-window');
  const replay = vi.spyOn(sw.sessionWindowPage.calls, 'onTerminalReplayed');
  sw.installSessionWindow();
  handlers[0]?.('abc');
  expect(replay).toHaveBeenCalledWith('abc');
});

test("where there is no document (a worker's scope) installing does nothing", async () => {
  const onTerminalReplayed = vi.fn();
  Reflect.set(window, 'api', { onTerminalReplayed });
  const sw = await import('./session-window');
  vi.stubGlobal('document', undefined);
  sw.installSessionWindow();
  vi.unstubAllGlobals();
  expect(onTerminalReplayed).not.toHaveBeenCalled();
});
