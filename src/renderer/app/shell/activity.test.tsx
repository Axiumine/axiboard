// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the shell tracks of a session's activity (activity.ts): busy, unread, needs-you and subagent marks on every row of a
// session, the notices that outlive the app, and the time a session is sorted by. The project views and helpers it calls are
// stand-ins; the state is the shell's own.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { setApi } from '../../../../testing/apptest-window';
import { callsOf, must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

const mocks = vi.hoisted(() => ({
  refreshProjectViews: vi.fn(),
  hideSessionHoverPreview: vi.fn(),
  updateProjectStatusDots: vi.fn(),
}));

vi.mock('../../views/project-page/routing', () => ({ refreshProjectViews: mocks.refreshProjectViews }));
vi.mock('../../views/projects/helpers-island', () => ({
  projectHelpers: () => ({ hideSessionHoverPreview: mocks.hideSessionHoverPreview, updateProjectStatusDots: mocks.updateProjectStatusDots }),
}));

import { bumpSessionEvent, clearNotifications, clearUnread, forEachSessionItem, globals, isSessionSeen, markUnread, rekeySessionActivity, saveSessionNotices, sessionEventTime, sessionNotices, setActivity, setSubagentActivity, startActivity } from './activity';
import { app, attentionSessions, responseReadySessions, sessionBusyState, sessionEventTimes, sessionMap, sessionSubagentState, setProjectWindowInfo, setSessionWindowInfo } from './state';
import type { AppSession } from './state';
import * as routing from '../../views/project-page/routing';
import { setActivityPage } from './seams';

setActivityPage({ routing });

const publishSessionNotices = vi.fn();
const NOW = Date.parse('2026-06-01T10:00:00.000Z');

/** The rows of a session as the sidebar draws them (two copies), and another session's row. */
function rows(id: string): readonly [HTMLElement, HTMLElement] {
  document.body.replaceChildren();
  const make = (className: string, sessionId: string): HTMLElement => {
    const row = document.createElement('div');
    row.className = className;
    row.dataset.sessionId = sessionId;
    document.body.append(row);
    return row;
  };
  const copies = [make('session-item', id), make('pane-session', id)] as const;
  make('session-item', 'other');
  return copies;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  setApi({ publishSessionNotices });
  localStorage.clear();
  publishSessionNotices.mockClear();
  for (const fn of Object.values(mocks)) fn.mockClear();
  app.activeSessionId = null;
  app.windowOnScreen = true;
  app.remoteViewing = new Set();
  app.activePtyIds = new Set();
});

afterEach(() => {
  vi.useRealTimers();
  for (const set of [attentionSessions, responseReadySessions]) set.clear();
  for (const map of [sessionBusyState, sessionSubagentState, sessionEventTimes, sessionMap()] as Map<string, unknown>[]) map.clear();
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
  document.body.innerHTML = '';
});

describe('the time a session is sorted by', () => {
  test('a new event is kept and saved, and the project views are asked to draw again', () => {
    bumpSessionEvent('s1');
    expect(sessionEventTimes.get('s1')).toBe(NOW);
    expect(publishSessionNotices).toHaveBeenCalledTimes(1);
    expect(mocks.refreshProjectViews).toHaveBeenCalledWith({ reason: 'sessions' });
    bumpSessionEvent('');
    expect(sessionEventTimes.size).toBe(1);
  });

  test('it is the later of the last event and the last message, and a working session keeps the time its turn began', () => {
    const session = { sessionId: 's1', modified: '2026-06-01T09:00:00.000Z' };
    expect(sessionEventTime(session)).toBe(Date.parse('2026-06-01T09:00:00.000Z'));
    sessionEventTimes.set('s1', NOW);
    expect(sessionEventTime(session)).toBe(NOW);
    expect(sessionEventTime({ sessionId: 's1', modified: '2026-06-02T00:00:00.000Z' })).toBe(Date.parse('2026-06-02T00:00:00.000Z'));
    sessionBusyState.set('s1', true);
    expect(sessionEventTime({ sessionId: 's1', modified: '2026-06-02T00:00:00.000Z' })).toBe(NOW);
    expect(sessionEventTime({ sessionId: 'new', modified: 'not a date' })).toBe(0);
    expect(sessionEventTime({ sessionId: 'bare' })).toBe(0);
    // A time kept as a number is not what a session row carries, and still counts.
    expect(sessionEventTime(unchecked<AppSession>({ sessionId: 'new', modified: 1234 }))).toBe(1234);
  });
});

describe('the notices that outlive the app', () => {
  test('the unread and needs-you sessions are listed, the last 200 of each, and saved with the phones told', () => {
    for (let i = 0; i < 250; i++) responseReadySessions.add(`r${i}`);
    attentionSessions.add('a1');
    const notices = sessionNotices();
    expect(notices.ready).toHaveLength(200);
    expect(notices.ready[0]).toBe('r50');
    expect(notices.attention).toEqual(['a1']);
    saveSessionNotices();
    expect((JSON.parse(must(localStorage.getItem('sessionNotices'))) as { attention: string[] }).attention).toEqual(['a1']);
    expect(publishSessionNotices).toHaveBeenCalledWith(notices);
  });

  test('a storage that cannot be written does not stop the phones from being told, and a project or session window saves nothing', () => {
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    saveSessionNotices();
    set.mockRestore();
    expect(publishSessionNotices).toHaveBeenCalledTimes(1);
    publishSessionNotices.mockClear();
    setProjectWindowInfo({ projectId: 'p1' });
    saveSessionNotices();
    setProjectWindowInfo(null);
    setSessionWindowInfo({ sessionId: 's1' });
    saveSessionNotices();
    expect(publishSessionNotices).not.toHaveBeenCalled();
  });

  test('at the start the saved notices are put back and the phones told; a damaged or missing record changes nothing; a window without sessions does not tell', () => {
    localStorage.setItem('sessionNotices', JSON.stringify({ ready: ['r1'], attention: ['a1'] }));
    startActivity();
    expect([...responseReadySessions]).toEqual(['r1']);
    expect([...attentionSessions]).toEqual(['a1']);
    expect(publishSessionNotices).toHaveBeenCalledWith({ ready: ['r1'], attention: ['a1'] });
    localStorage.setItem('sessionNotices', JSON.stringify({}));
    startActivity();
    localStorage.setItem('sessionNotices', 'not json');
    startActivity();
    localStorage.removeItem('sessionNotices');
    startActivity();
    expect(responseReadySessions.size).toBe(1);
    publishSessionNotices.mockClear();
    setProjectWindowInfo({ projectId: 'p1' });
    startActivity();
    expect(publishSessionNotices).not.toHaveBeenCalled();
  });
});

describe('a session that is re-keyed keeps its marks', () => {
  test('every mark moves from the old id to the new one, and only the ones it had', () => {
    attentionSessions.add('old');
    responseReadySessions.add('old');
    sessionBusyState.set('old', true);
    sessionSubagentState.set('old', true);
    app.activePtyIds.add('old');
    sessionEventTimes.set('old', 5);
    rekeySessionActivity('old', 'new');
    expect([...attentionSessions]).toEqual(['new']);
    expect([...responseReadySessions]).toEqual(['new']);
    expect(sessionBusyState.get('new')).toBe(true);
    expect(sessionSubagentState.get('new')).toBe(true);
    expect([...app.activePtyIds]).toEqual(['new']);
    expect(sessionEventTimes.get('new')).toBe(5);
    expect(sessionBusyState.has('old') || sessionSubagentState.has('old') || sessionEventTimes.has('old')).toBe(false);
    expect(publishSessionNotices).toHaveBeenCalledTimes(1);

    rekeySessionActivity('nothing', 'else');
    expect(sessionBusyState.size).toBe(1);
    publishSessionNotices.mockClear();
    rekeySessionActivity('same', 'same');
    expect(publishSessionNotices).not.toHaveBeenCalled();
  });
});

describe('who is looking at a session', () => {
  test('the open one while the window is on screen, or one a phone has open; no other', () => {
    app.activeSessionId = 's1';
    expect(isSessionSeen('s1')).toBe(true);
    app.windowOnScreen = false;
    expect(isSessionSeen('s1')).toBe(false);
    app.remoteViewing = new Set(['s1']);
    expect(isSessionSeen('s1')).toBe(true);
    expect(isSessionSeen('s2')).toBe(false);
  });

  test('every copy of a row gets the call, and no other row', () => {
    const copies = rows('s1');
    const seen: Element[] = [];
    forEachSessionItem('s1', (item) => seen.push(item));
    expect(seen).toEqual(copies);
  });
});

describe('setActivity', () => {
  test('a turn that starts hides the preview, pins the row where it is, marks every copy as busy and clears an old unread mark', () => {
    const [first, second] = rows('s1');
    sessionMap().set('s1', { sessionId: 's1', modified: '2026-06-01T09:00:00.000Z' });
    responseReadySessions.add('s1');
    setActivity('s1', true);
    expect(sessionBusyState.get('s1')).toBe(true);
    expect(mocks.hideSessionHoverPreview).toHaveBeenCalledWith('s1');
    expect(sessionEventTimes.get('s1')).toBe(Date.parse('2026-06-01T09:00:00.000Z'));
    for (const row of [first, second]) {
      expect(row.classList.contains('cli-busy')).toBe(true);
      expect(row.classList.contains('response-ready')).toBe(false);
    }
    expect(mocks.updateProjectStatusDots).toHaveBeenCalledTimes(1);
    expect(publishSessionNotices).toHaveBeenCalledTimes(1);
  });

  test('a signal that repeats during a turn keeps a reminder the user set, and a session the cache does not have is not pinned', () => {
    rows('s1');
    setActivity('s1', true);
    markUnread('s1');
    setActivity('s1', true);
    expect(responseReadySessions.has('s1')).toBe(true);
    expect(sessionEventTimes.has('s1')).toBe(false);
  });

  test('a turn that ends marks the session as unread when nobody is looking, and as read when someone is', () => {
    rows('s1');
    setActivity('s1', true);
    app.activeSessionId = 's2';
    setActivity('s1', false);
    expect(responseReadySessions.has('s1')).toBe(true);
    expect(sessionEventTimes.get('s1')).toBe(NOW);
    expect(document.querySelector('.session-item[data-session-id="s1"]')?.classList.contains('response-ready')).toBe(true);
    expect(document.querySelector('.session-item[data-session-id="s1"]')?.classList.contains('cli-busy')).toBe(false);

    responseReadySessions.clear();
    setActivity('s1', true);
    app.activeSessionId = 's1';
    setActivity('s1', false);
    expect(responseReadySessions.has('s1')).toBe(false);
    setActivity('s1', false);
  });
});

describe('the marks the user changes', () => {
  test('clearing the unread mark, setting it again (once), and clearing everything a session asked for', () => {
    const [row] = rows('s1');
    markUnread('s1');
    expect(row.classList.contains('response-ready')).toBe(true);
    const calls = callsOf(publishSessionNotices).length;
    markUnread('s1');
    expect(callsOf(publishSessionNotices)).toHaveLength(calls);
    clearUnread('s1');
    expect(row.classList.contains('response-ready')).toBe(false);
    expect(responseReadySessions.has('s1')).toBe(false);

    markUnread('s1');
    attentionSessions.add('s1');
    row.classList.add('needs-attention');
    clearNotifications('s1');
    expect(responseReadySessions.has('s1') || attentionSessions.has('s1')).toBe(false);
    expect(row.classList.contains('needs-attention')).toBe(false);
    expect(mocks.updateProjectStatusDots).toHaveBeenCalled();
  });

  test('a subagent that starts or stops shows its spinner on every copy, and says nothing about unread', () => {
    const [first, second] = rows('s1');
    setSubagentActivity('s1', true);
    expect(sessionSubagentState.get('s1')).toBe(true);
    expect(first.classList.contains('subagent-busy') && second.classList.contains('subagent-busy')).toBe(true);
    setSubagentActivity('s1', false);
    expect(sessionSubagentState.has('s1')).toBe(false);
    expect(first.classList.contains('subagent-busy')).toBe(false);
    expect(responseReadySessions.size).toBe(0);
  });

  test('the functions of the module are the ones the tests of the pages call by name', () => {
    expect(Object.keys(globals)).toContain('setActivity');
    expect(globals.setActivity).toBe(setActivity);
  });
});
