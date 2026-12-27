// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shell's state: initial values computed on first use, the `app` accessors, the ObservableValue behind them and the elements.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A fresh copy of the module (its boxes are module state) over a fresh bridge. */
async function freshState() {
  vi.resetModules();
  delete window.__ax;
  return import('./state');
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  delete window.__ax;
  document.body.innerHTML = '';
  localStorage.clear();
  sessionStorage.clear();
});

describe('the shell values', () => {
  it('start from their initial values, the session list prefs read from the local storage', async () => {
    const { app } = await freshState();
    expect(app.activeTab).toBe('sessions');
    expect(app.visibleSessionCount).toBe(10);
    expect(app.sessionMaxAgeDays).toBe(3);
    expect(app.hideSidebarMessageCount).toBe(false);
    expect(app.cachedProjectTree).toEqual({ projects: [] });
    expect(app.activePtyIds).toEqual(new Set());
    expect(app.sessionListPrefs).toBeTypeOf('object');
  });

  it('start with the active session of the session storage, then of the local storage', async () => {
    sessionStorage.setItem('activeSessionId', 'from-session');
    localStorage.setItem('activeSessionId', 'from-local');
    expect((await freshState()).app.activeSessionId).toBe('from-session');
    sessionStorage.clear();
    expect((await freshState()).app.activeSessionId).toBe('from-local');
    localStorage.clear();
    expect((await freshState()).app.activeSessionId).toBeNull();
  });

  it('start without an active session in a project window or a session window', async () => {
    sessionStorage.setItem('activeSessionId', 'from-session');
    const state = await freshState();
    state.setProjectWindowInfo({ projectPath: '/p' });
    expect(state.app.activeSessionId).toBeNull();
    state.setProjectWindowInfo(null);
    state.setSessionWindowInfo({ sessionId: 's1' });
    expect(state.sessionWindow()).toEqual({ sessionId: 's1' });
    expect(state.app.activeSessionId).toBeNull();
  });

  it('are set before the first read: the first write is the value, the box is the same one afterwards', async () => {
    const { app, appValue } = await freshState();
    app.activeTab = 'plans';
    expect(app.activeTab).toBe('plans');
    app.activeTab = 'projects';
    expect(appValue('activeTab').get()).toBe('projects');
    expect(appValue('activeTab')).toBe(appValue('activeTab'));
    appValue('showArchived').set(true);
    expect(app.showArchived).toBe(true);
  });

  it('are all listed, readable and writable as properties', async () => {
    const { app } = await freshState();
    const names = Object.keys(app);
    expect(names).toContain('remoteViewing');
    expect(names).toContain('sessionMemoryById');
    for (const name of names)
      expect(() => {
        Reflect.get(app, name);
      }).not.toThrow();
  });
});

describe('the shared consts', () => {
  it('give the bridge session map', async () => {
    const { sessionMap } = await freshState();
    const map = sessionMap();
    map.set('a', { sessionId: 'a' });
    expect(window.__ax?.state.sessionMap.get('a')).toEqual({ sessionId: 'a' });
    expect(sessionMap()).toBe(map);
  });

  it('look an element up by its name, in the page', async () => {
    const { el, ELEMENT_IDS } = await freshState();
    const holder = document.createElement('div');
    holder.id = ELEMENT_IDS.sidebarContent;
    document.body.append(holder);
    expect(el('sidebarContent')).toBe(document.getElementById('sidebar-content'));
    expect(el('terminalsEl')).toBeNull();
  });
});
