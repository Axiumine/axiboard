// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the tab sends the user: a session's conversation, and the session a review started.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  sessions: new Map<string, unknown>(),
  open: new Set<string>(),
  show: vi.fn(),
  select: vi.fn(),
  viewer: vi.fn(),
}));
vi.mock('../../app/shell/state', () => ({ openSessions: h.open, sessionMap: () => h.sessions }));
vi.mock('../../terminal/terminal-manager', () => ({ showSession: h.show }));
vi.mock('../stopped-session/stopped-session', () => ({ selectSession: h.select }));
vi.mock('../transcript/viewer', () => ({ showJsonlViewer: h.viewer }));

import { WAIT_MS, WAIT_TRIES, openConversation, openStartedSession } from './open-session';

beforeEach(() => {
  h.sessions.clear();
  h.open.clear();
  h.show.mockReset();
  h.select.mockReset();
  h.viewer.mockReset();
});
afterEach(() => vi.useRealTimers());

describe('openConversation', () => {
  test('shows the messages of a session the app knows', () => {
    const known = { sessionId: 's1', name: 'Known' };
    h.sessions.set('s1', known);
    openConversation('s1', 'A title');
    expect(h.viewer).toHaveBeenCalledWith(known);
  });

  test('names a session the app does not know by the title the tab has', () => {
    openConversation('old', 'An old session');
    expect(h.viewer).toHaveBeenCalledWith({ sessionId: 'old', name: 'An old session' });
  });
});

describe('openStartedSession', () => {
  test('an open session is shown', () => {
    h.open.add('s1');
    h.sessions.set('s1', { sessionId: 's1' });
    openStartedSession('s1');
    expect(h.show).toHaveBeenCalledWith('s1');
    expect(h.select).not.toHaveBeenCalled();
  });

  test('a session of the list is picked, as a click on its row does', () => {
    const session = { sessionId: 's1' };
    h.sessions.set('s1', session);
    openStartedSession('s1');
    expect(h.select).toHaveBeenCalledWith(session);
    expect(h.show).not.toHaveBeenCalled();
  });

  test('a session the list does not have yet is looked for a little while, then left', () => {
    vi.useFakeTimers();
    openStartedSession('s1');
    vi.advanceTimersByTime(WAIT_MS * 2);
    h.sessions.set('s1', { sessionId: 's1' });
    vi.advanceTimersByTime(WAIT_MS);
    expect(h.select).toHaveBeenCalledTimes(1);
    h.select.mockReset();
    openStartedSession('s2');
    vi.advanceTimersByTime(WAIT_MS * (WAIT_TRIES + 2));
    expect(h.select).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the openers', () => {
  test('are the tab\'s way to the app once the page installed them, and nothing before', async () => {
    const { openConversation: viaOpeners, openStartedSession: startedViaOpeners, setOpeners } = await import('./openers');
    const { installActivity } = await import('./install');
    setOpeners(null);
    expect(() => viaOpeners('s1', 'A title')).not.toThrow();
    expect(() => startedViaOpeners('s1')).not.toThrow();
    expect(h.viewer).not.toHaveBeenCalled();
    installActivity();
    viaOpeners('s1', 'A title');
    expect(h.viewer).toHaveBeenCalledWith({ sessionId: 's1', name: 'A title' });
    h.sessions.set('s2', { sessionId: 's2' });
    startedViaOpeners('s2');
    expect(h.select).toHaveBeenCalledWith({ sessionId: 's2' });
    setOpeners(null);
  });
});
