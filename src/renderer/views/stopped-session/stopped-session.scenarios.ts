// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the stopped session panel share: stand-ins for the modules it calls, the page it fills and window.api.
import { vi } from 'vitest';
import type { StoppedSession } from './stopped-session';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';

export const m = {
  clearNotifications: vi.fn(),
  openSession: vi.fn<(session: unknown, options?: unknown) => Promise<unknown>>(() => Promise.resolve(undefined)),
  unarchiveSession: vi.fn<(session: unknown) => Promise<boolean>>(() => Promise.resolve(true)),
  app: { activePtyIds: new Set<string>() },
  openSessions: new Map<string, { closed?: boolean }>(),
  sessions: new Map<string, unknown>(),
  showResumeSessionDialog: vi.fn(),
  forkSessionInPlace: vi.fn(),
  search: { refresh: vi.fn() } as { refresh: () => void } | null,
  current: true,
  openJsonlViewer: vi.fn(() => 7),
  renderEntries: vi.fn(),
  setBodyMessage: vi.fn(),
};

export const api = {
  getActiveSessions: vi.fn((): Promise<string[]> => Promise.resolve([])),
  readSessionEnd: vi.fn<typeof window.api.readSessionEnd>(() => Promise.resolve({ entries: [{ id: 'e1' }], before: 5, earlier: 25 })),
  readSessionPlace: vi.fn<typeof window.api.readSessionPlace>(() => Promise.resolve({ before: 5, earlier: 25 })),
  readSessionBefore: vi.fn<typeof window.api.readSessionBefore>(() => Promise.resolve({ entries: [{ id: 'e0' }], before: 1, earlier: 0 })),
};

/** The modules the panel imports, as the tests' stand-ins. */
export const activityModule = { clearNotifications: m.clearNotifications };
export const openSessionModule = { openSession: m.openSession, unarchiveSession: m.unarchiveSession };
export const stateModule = {
  get app() {
    return m.app;
  },
  el: (id: string) => must(document.getElementById(id)),
  openSessions: m.openSessions,
  sessionMap: () => m.sessions,
};
export const dialogsModule = { showResumeSessionDialog: m.showResumeSessionDialog };
export const menusModule = { forkSessionInPlace: m.forkSessionInPlace };
export const viewerModule = {
  getJsonlSearch: () => m.search,
  isJsonlViewCurrent: () => m.current,
  openJsonlViewer: m.openJsonlViewer,
  renderEntries: m.renderEntries,
  setBodyMessage: m.setBodyMessage,
};

export const stopped = (extra: Partial<StoppedSession> = {}): StoppedSession => ({ sessionId: 's1', ...extra });
export const byId = (id: string): HTMLElement => must(document.getElementById(id));
export const text = (id: string): string | null => byId(id).textContent;

/** A clean page with the panel's markup, and every stand-in back to its first answer; `resetPanel` is the panel's own reset. */
export function resetPanelPage(resetPanel: () => void): void {
  vi.clearAllMocks();
  document.body.innerHTML = `
    <div id="stopped-session" hidden>
      <span id="stopped-state"></span><span id="stopped-error"></span>
      <button id="stopped-resume"></button><button id="stopped-options"></button><button id="stopped-fork"></button>
      <div id="load-earlier" hidden><button id="load-earlier-btn"></button><span id="load-earlier-label"></span><span id="load-earlier-bubble"></span></div>
    </div>
    <div id="jsonlViewerBody"></div>`;
  resetPanel();
  m.app.activePtyIds = new Set();
  m.openSessions.clear();
  m.sessions.clear();
  m.search = { refresh: vi.fn() };
  m.current = true;
  m.openSession.mockImplementation(() => Promise.resolve(undefined));
  m.unarchiveSession.mockImplementation(() => Promise.resolve(true));
  api.getActiveSessions.mockImplementation(() => Promise.resolve([]));
  api.readSessionEnd.mockImplementation(() => Promise.resolve({ entries: [{ id: 'e1' }], before: 5, earlier: 25 }));
  api.readSessionPlace.mockImplementation(() => Promise.resolve({ before: 5, earlier: 25 }));
  api.readSessionBefore.mockImplementation(() => Promise.resolve({ entries: [{ id: 'e0' }], before: 1, earlier: 0 }));
  window.api = partly<typeof window.api>(api);
}
