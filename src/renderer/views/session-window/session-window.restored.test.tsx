// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session window opened again at the start (main's session-windows.ts openAgain): its panes' scope and its sessions.
// Run: npx vitest run src/renderer/views/session-window/session-window.restored.test.tsx
import { afterEach, expect, test, vi } from 'vitest';

const stubs = vi.hoisted(() => {
  history.replaceState(null, '', '/?sessionWindow=s1&windowScope=s0&windowSessions=s2%0As3');
  return { openSession: vi.fn<(session: { sessionId: string }) => Promise<void>>(), placeTileSplit: vi.fn(), tileStore: vi.fn(), state: { scope: 'main' } };
});
vi.mock('../../app/shell/open-session', () => ({ openSession: stubs.openSession, wrapLaunchNewSession: vi.fn() }));
vi.mock('../tiles/tile-view', () => ({
  placeTileSplit: stubs.placeTileSplit,
  removeFromSplit: vi.fn(),
  tileCurrentId: (id: string) => id,
  tileStore: stubs.tileStore,
  tileViewState: () => ({ tileState: stubs.state }),
}));

import { startSessionWindow } from './session-window';
import { sessionMap } from '../../app/shell/state';

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
  Reflect.deleteProperty(window, 'api');
});

test('it keeps its panes and takes back its other sessions, then shows its own', async () => {
  Object.assign(window, { api: { setSessionWindowViewing: vi.fn() } });
  for (const sessionId of ['s1', 's2', 's3']) sessionMap().set(sessionId, { sessionId });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  stubs.openSession.mockImplementation(({ sessionId }) => (sessionId === 's2' ? Promise.reject(new Error('gone')) : Promise.resolve()));
  await startSessionWindow();
  expect(stubs.state.scope).toBe('window:s0');
  expect(stubs.tileStore).not.toHaveBeenCalled();
  expect(stubs.openSession.mock.calls.map(([session]) => session.sessionId)).toEqual(['s2', 's3', 's1']);
  expect(warn).toHaveBeenCalledWith('[session window] Could not bring back', 's2', expect.any(Error));
  expect(stubs.placeTileSplit).not.toHaveBeenCalled();
});
