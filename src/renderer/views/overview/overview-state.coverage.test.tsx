// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview page's state: its saved choices and their scopes (every session's, or a project's with a
// search of its own), the ways in and out of the page (the toggle, a session opened normally, a page that covered it),
// the end of the app's start and the showSession wrapper that keeps a session on the page.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { demoSessions, installBrowserParts, mocks, openTerminal, makeSession, resetOverviewModules, resetWorld, setState } from '../../../../testing/overview-kit';
import { app, openSessions, pendingSessions, setProjectWindowInfo } from '../../app/shell/state';
import * as ov from './overview';
import { getOverviewSearch, overviewLeftOut, overviewSearchKept, setOverviewSearch } from './panel';
import { fieldOf } from '../../../common/unknown-values';
import { first, must } from '../../../../testing/must';
import { nth } from '../../../../testing/nth';
import { mutation } from '../../../../testing/overview-stand-ins';
import { partly, unchecked } from '../../../../testing/stand-in';
import type { PendingSession } from '../../app/shell/state';
import { wrapShowSession } from '../../terminal/terminal-manager';
import { queryOf } from '../../../../testing/test-dom';
import { formatDate } from '../../ui/utils';
import { wireSessions } from '../../app/wire/sessions';
import { wireShell } from '../../app/wire/shell';

wireSessions();
wireShell();

const sessionsTab = (name: string): HTMLButtonElement => queryOf(document, `.sidebar-tab[data-tab="${name}"]`, HTMLButtonElement);
const saved = (key = 'overview.prefs.v1'): Record<string, unknown> => JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>;

beforeEach(() => {
  installBrowserParts();
  resetWorld();
  resetOverviewModules();
});
afterEach(() => {
  ov.closeSessionOverview();
  resetOverviewModules();
  setProjectWindowInfo(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the choices', () => {
  test('are read from the saved ones once, and kept where the scope says', () => {
    localStorage.setItem('overview.prefs.v1', JSON.stringify({ layout: { mode: 'rows' } }));
    expect(ov.ensureOverviewPrefs().layout.mode).toBe('rows');
    expect(ov.ensureOverviewPrefs()).toBe(ov.ensureOverviewPrefs());
    expect(ov.overviewPrefsKey()).toBe('overview.prefs.v1');
    ov.setOverviewScope({ projectId: 'p1' });
    expect(ov.overviewPrefsKey()).toBe('overview.prefs.project.v1');
    expect(ov.overviewProjectScope()).toBe('p1');
    expect(ov.ensureOverviewPrefs().layout.mode).not.toBe('rows');
  });

  test('a patch is merged one level deep, and the dock, arrays and plain values are replaced', () => {
    const prefs = ov.ensureOverviewPrefs();
    const merged = ov.mergeOverviewPrefs(prefs, {
      layout: { mode: 'rows' },
      dock: { x: 1 },
      filters: { clis: ['codex'] },
      includeClosed: true,
      group: null,
      unknownObject: { a: 1 },
    });
    expect(merged.layout).toEqual({ ...prefs.layout, mode: 'rows' });
    expect(fieldOf(merged.filters, 'clis')).toEqual(['codex']);
    expect(fieldOf(merged.filters, 'status')).toBe(prefs.filters.status);
    expect(merged.dock).toEqual({ x: 1 });
    expect(merged.includeClosed).toBe(true);
    expect(merged.group).toBeNull();
    expect(merged.unknownObject).toEqual({ a: 1 });
    expect(ov.mergeOverviewPrefs(prefs, null)).toEqual(prefs);
    expect(ov.mergeOverviewPrefs(prefs)).toEqual(prefs);
  });

  test('a change is normalized, saved, drawn and shown on the panel and the bar', () => {
    demoSessions(2);
    ov.openSessionOverview();
    mocks.refreshSessionsBar.mockClear();
    ov.setOverviewPrefs({ layout: { mode: 'columns', cols: 99 } });
    const layout = ov.ensureOverviewPrefs().layout;
    expect(layout.mode).toBe('columns');
    expect(layout.cols).toBeLessThan(99);
    expect(fieldOf(saved().layout, 'mode')).toBe('columns');
    expect(document.querySelector('#session-overview .ov-cards')?.classList.contains('ov-layout-columns')).toBe(true);
    expect(mocks.refreshSessionsBar).toHaveBeenCalled();
  });

  test('a new filter, sort or grouping, or closed sessions switched on, start again from the first page', () => {
    demoSessions(2);
    ov.openSessionOverview();
    for (const patch of [{ filters: { status: 'running' } }, { sort: { dir: 'asc' } }, { group: { by: 'cli' } }, { includeClosed: true }, { showArchived: true }]) {
      ov.ovState.page = 3;
      ov.setOverviewPrefs(patch);
      expect(ov.ovState.page, JSON.stringify(patch)).toBe(0);
    }
    ov.setOverviewPrefs(null);
    ov.setOverviewPrefs();
  });

  test('another layout also puts the hand tool back', () => {
    demoSessions(2);
    ov.openSessionOverview();
    ov.ovState.page = 2;
    ov.setOverviewPrefs({ layout: { mode: 'rows' } });
    expect(ov.ovState.page).toBe(0);
  });

  test("a project's page has no project to filter or group by", () => {
    demoSessions(2);
    ov.openSessionOverview({ projectId: 'p1' });
    ov.setOverviewPrefs({ group: { by: 'project' }, filters: { place: { kind: 'project', id: 'p2' } } });
    expect(ov.ensureOverviewPrefs().group.by).not.toBe('project');
    expect(ov.ensureOverviewPrefs().filters.place).toBeNull();
  });
});

describe('the scopes', () => {
  test("a project's search is its own, and the page's search comes back with the page", () => {
    setOverviewSearch({ query: 'foo', ids: new Set(['S1-0000']) });
    overviewLeftOut.add('S2-0000');
    overviewSearchKept.add('S3-0000');
    ov.setOverviewScope({ projectId: 'p1' });
    expect([getOverviewSearch(), overviewLeftOut.size, overviewSearchKept.size]).toEqual([null, 0, 0]);
    setOverviewSearch({ query: 'bar', ids: new Set() });
    overviewLeftOut.add('S9-0000');
    ov.setOverviewScope({ projectId: 'p1' });
    expect(getOverviewSearch()?.query).toBe('bar');
    // Another project: its search does not follow the tab.
    ov.setOverviewScope({ projectId: 'p2' });
    expect([getOverviewSearch(), overviewLeftOut.size]).toEqual([null, 0]);
    ov.setOverviewScope(null);
    expect(getOverviewSearch()?.query).toBe('foo');
    expect([...overviewLeftOut]).toEqual(['S2-0000']);
    expect([...overviewSearchKept]).toEqual(['S3-0000']);
    expect(ov.overviewProjectScope()).toBeNull();
  });

  test('a scope entered for the first time starts from the first page, with no places kept', () => {
    ov.ovState.page = 4;
    ov.ovState.previousOrder = new Map();
    ov.ovState.previousGroups = ['x'];
    ov.setOverviewScope({ projectId: 'p1' });
    expect([ov.ovState.page, ov.ovState.previousOrder, ov.ovState.previousGroups]).toEqual([0, null, undefined]);
    ov.ovState.page = 4;
    ov.setOverviewScope({ projectId: 'p2' });
    expect(ov.ovState.page).toBe(0);
    ov.ovState.page = 4;
    ov.setOverviewScope({ projectId: 'p2' });
    expect(ov.ovState.page).toBe(4);
  });
});

describe('the toggle', () => {
  test('opens the page from the Sessions tab, and from the page opens the active session normally', () => {
    demoSessions(2);
    const click = vi.fn();
    sessionsTab('sessions').addEventListener('click', click);
    ov.toggleSessionOverview();
    expect(click).toHaveBeenCalledTimes(1);
    expect(ov.isSessionOverviewOpen()).toBe(true);
    app.activeSessionId = 'S2-0000';
    ov.toggleSessionOverview();
    expect(ov.isSessionOverviewOpen()).toBe(false);
    expect(mocks.helpers.rememberProjectSession).toHaveBeenCalledWith('p2', 'S2-0000');
  });

  test("from the page with no session in focus it opens the Projects tab's own page", () => {
    demoSessions(1);
    ov.openSessionOverview();
    app.activeSessionId = 'unknown';
    const click = vi.fn();
    sessionsTab('projects').addEventListener('click', click);
    ov.toggleSessionOverview();
    expect(click).toHaveBeenCalledTimes(1);
    expect(mocks.showProjectHome).not.toHaveBeenCalled();
  });

  test('does nothing in a project window, and the grid gets the toggle itself', () => {
    setProjectWindowInfo({ projectId: 'p1' });
    ov.toggleSessionOverview();
    expect(ov.isSessionOverviewOpen()).toBe(false);
    expect(ov.overviewToggle().toggleSessionOverview).toBe(ov.toggleSessionOverview);
  });
});

describe('leaving the page for a session', () => {
  test("goes to the Projects tab, on the session's project, and shows it unless the tab does", () => {
    demoSessions(2);
    ov.openSessionOverview();
    app.projectsChangedWhileAway = true;
    ov.openSessionNormally('S1-0000');
    expect(ov.isSessionOverviewOpen()).toBe(false);
    expect(mocks.helpers.rememberProjectSession).toHaveBeenCalledWith('p1', 'S1-0000');
    expect(mocks.helpers.saveProjectsUi).toHaveBeenCalled();
    expect(mocks.loadProjects).toHaveBeenCalledTimes(1);
    expect(app.projectsChangedWhileAway).toBe(false);
    expect(ov.ovState.exit).toBeNull();
    // The tab did not show it, so the page does, through the showSession of the moment.
    expect(mocks.showSession).toHaveBeenCalledWith('S1-0000');
  });

  test('a session the tab shows itself is not shown twice', () => {
    demoSessions(1);
    ov.openSessionOverview();
    ov.ovState.originalShowSession = vi.fn();
    sessionsTab('projects').addEventListener('click', () => {
      if (ov.ovState.exit) ov.ovState.exit.shown = true;
    });
    ov.openSessionNormally('S1-0000');
    expect(ov.ovState.originalShowSession).not.toHaveBeenCalled();
    expect(mocks.showSession).not.toHaveBeenCalled();
  });

  test('a session that is only known by its terminal, or has no project, opens as it is', () => {
    const session = makeSession(3, { projectPath: '/elsewhere' });
    openTerminal(session);
    ov.openSessionOverview();
    ov.openSessionNormally('S4-0000');
    expect(mocks.helpers.rememberProjectSession).not.toHaveBeenCalled();
    expect(mocks.showSession).toHaveBeenCalledWith('S4-0000');
  });

  test('no session goes to the tab, and the tab already on shows its home', () => {
    demoSessions(1);
    ov.openSessionOverview();
    const click = vi.fn();
    sessionsTab('projects').addEventListener('click', click);
    ov.openSessionNormally(null);
    expect(click).toHaveBeenCalledTimes(1);
    expect(mocks.showProjectHome).not.toHaveBeenCalled();
    app.activeTab = 'projects';
    ov.openSessionNormally(null);
    expect(mocks.showProjectHome).toHaveBeenCalledTimes(1);
  });

  test("a project's Cards open the session in the tab's Split, under the same header", () => {
    demoSessions(2);
    ov.openSessionOverview({ projectId: 'p1' });
    ov.openSessionNormally('S1-0000');
    expect(mocks.leaveProjectCards).toHaveBeenCalledWith('p1', 'S1-0000');
    expect(ov.isSessionOverviewOpen()).toBe(true);
  });
});

describe('a page that covered it', () => {
  test('Settings or the Task Manager closing on the Sessions tab bring the page back, once', () => {
    demoSessions(2);
    ov.onAppRestored();
    ov.closeSessionOverview('page');
    expect(ov.ovState.covered).toBe(true);
    expect(ov.reopenCoveredOverview()).toBe(true);
    expect(ov.isSessionOverviewOpen()).toBe(true);
    expect(ov.reopenCoveredOverview()).toBe(false);
  });

  test('nothing is reopened when the page was not covered, is open, the tab is another one or a task log is shown', () => {
    demoSessions(2);
    ov.onAppRestored();
    expect(ov.reopenCoveredOverview()).toBe(false);
    ov.closeSessionOverview('page');
    ov.openSessionOverview();
    ov.ovState.covered = true;
    expect(ov.reopenCoveredOverview()).toBe(false);
    ov.closeSessionOverview('page');
    app.activeTab = 'projects';
    expect(ov.reopenCoveredOverview()).toBe(false);
    app.activeTab = 'sessions';
    ov.ovState.covered = true;
    mocks.activeTaskView.mockReturnValue({ id: 't' });
    expect(ov.reopenCoveredOverview()).toBe(false);
  });

  test("the Sessions tab is the page's only once the start is over, in the main window", () => {
    expect(ov.isSessionOverviewReady()).toBe(false);
    expect(ov.overviewOwnsSessionsTab()).toBe(false);
    ov.onAppRestored();
    expect(ov.isSessionOverviewReady()).toBe(true);
    expect(ov.overviewOwnsSessionsTab()).toBe(true);
    app.activeTab = 'projects';
    expect(ov.overviewOwnsSessionsTab()).toBe(false);
  });
});

describe('the end of the start', () => {
  test('opens the page on the Sessions tab, and adopts the active session that is still resuming', () => {
    demoSessions(1);
    app.activeSessionId = 'S-resuming';
    ov.onAppRestored();
    expect(ov.isSessionOverviewOpen()).toBe(true);
    expect(ov.ovState.adopted.has('S-resuming')).toBe(true);
    ov.closeSessionOverview();
    resetOverviewModules();
    app.activeSessionId = 'S1-0000';
    ov.onAppRestored();
    expect(ov.isSessionOverviewOpen()).toBe(true);
  });

  test('adopts the session still resuming until the page shows it', () => {
    demoSessions(1);
    app.activeSessionId = 'S-resuming';
    ov.overviewAdopt('S-resuming');
    ov.overviewAdopt(null);
    ov.overviewAdopt(undefined);
    ov.onAppRestored();
    ov.closeSessionOverview();
    expect(ov.ovState.adopted.size).toBe(0);
  });

  test('on another tab, or with a task log shown, it only says the start is over', () => {
    app.activeTab = 'projects';
    ov.onAppRestored();
    expect(ov.isSessionOverviewReady()).toBe(true);
    expect(ov.isSessionOverviewOpen()).toBe(false);
    resetOverviewModules();
    app.activeTab = 'sessions';
    mocks.activeTaskView.mockReturnValue({ id: 't' });
    ov.onAppRestored();
    expect(ov.isSessionOverviewOpen()).toBe(false);
  });

  test('in a project window it does nothing', () => {
    setProjectWindowInfo({ projectId: 'p1' });
    ov.onAppRestored();
    expect(ov.isSessionOverviewReady()).toBe(false);
  });

  test('a window that opens the page installs one listener for when the page is ready', () => {
    const add = vi.spyOn(document, 'addEventListener');
    ov.installSessionOverview();
    expect(add).toHaveBeenCalledWith('DOMContentLoaded', ov.onOverviewPageReady, { once: true });
    vi.stubGlobal('document', undefined);
    expect(() => ov.installSessionOverview()).not.toThrow();
  });
});

describe('showSession around the page', () => {
  /** The wrapper the page puts around showSession, over a showSession of its own. */
  function wrapped(): { show: (id: string | null, ...rest: unknown[]) => unknown; original: ReturnType<typeof vi.fn> } {
    const original = vi.fn(() => 'shown');
    ov.onOverviewPageReady();
    const wrap = must(vi.mocked(wrapShowSession).mock.calls.at(-1)?.[0], 'the wrapper of showSession');
    const shown = wrap(original);
    return { show: (id, ...rest) => shown(unchecked<string>(id), ...rest), original };
  }

  test('with the page closed and the Sessions tab not its own a session is shown as it was', () => {
    demoSessions(1);
    const { show, original } = wrapped();
    expect(show('S1-0000', 'x')).toBe('shown');
    expect(original).toHaveBeenCalledWith('S1-0000', 'x');
    expect(ov.ovState.originalShowSession).toBe(original);
  });

  test("another page covering the page's tab makes a session open normally, and no session is shown as it was", () => {
    demoSessions(1);
    ov.onAppRestored();
    ov.closeSessionOverview('page');
    const { show, original } = wrapped();
    show('S1-0000');
    expect(mocks.helpers.rememberProjectSession).toHaveBeenCalledWith('p1', 'S1-0000');
    show(null);
    expect(original).toHaveBeenCalledWith(null);
  });

  test('while the page opens the Projects tab only the session it is leaving for is shown', () => {
    demoSessions(1);
    const { show, original } = wrapped();
    ov.ovState.exit = { id: 'S1-0000', shown: false };
    expect(show('other')).toBeUndefined();
    expect(original).not.toHaveBeenCalled();
    show('S1-0000', 'y');
    expect(ov.ovState.exit.shown).toBe(true);
    expect(original).toHaveBeenCalledWith('S1-0000', 'y');
  });

  test('on the page a session resumed from it, or just started, stays on it; any other opens normally', () => {
    demoSessions(2);
    ov.openSessionOverview();
    const { show } = wrapped();
    ov.overviewAdopt('S2-0000');
    show('S2-0000');
    expect(ov.ovState.adopted.has('S2-0000')).toBe(false);
    expect(mocks.setActiveSession).toHaveBeenLastCalledWith('S2-0000');
    const fresh = makeSession(7);
    const entry = openTerminal(fresh);
    ov.ovState.bornHere.add(must(openSessions.get('S8-0000')));
    pendingSessions.set('S8-0000', partly<PendingSession>({ session: fresh }));
    expect(entry.isConnected).toBe(true);
    show('S8-0000');
    expect(mocks.showSession).not.toHaveBeenCalled();
    show('S1-0000');
    expect(ov.isSessionOverviewOpen()).toBe(false);
  });

  test('covered by another page, a session resumed or started from it is waited for, once, and the tab stays', () => {
    demoSessions(2);
    ov.onAppRestored();
    const { show, original } = wrapped();
    const fresh = makeSession(7);
    openTerminal(fresh);
    ov.ovState.bornHere.add(must(openSessions.get('S8-0000')));
    pendingSessions.set('S8-0000', partly<PendingSession>({ session: fresh }));
    ov.overviewAdopt('S2-0000');
    ov.closeSessionOverview('page');
    show('S2-0000');
    expect(mocks.setActiveSession).toHaveBeenLastCalledWith('S2-0000');
    show('S8-0000');
    expect(mocks.setActiveSession).toHaveBeenLastCalledWith('S8-0000');
    expect(original).not.toHaveBeenCalled();
    expect(mocks.helpers.rememberProjectSession).not.toHaveBeenCalled();
    // Asked for again, it is a session picked from the list: the page does not take it.
    mocks.setActiveSession.mockClear();
    show('S8-0000');
    show('S1-0000');
    expect(mocks.setActiveSession).not.toHaveBeenCalled();
    expect(mocks.helpers.rememberProjectSession).toHaveBeenCalledWith('p1', 'S1-0000');
  });

  test("a project's Cards focus a session they hold, and open another in the tab's Split", () => {
    demoSessions(2);
    ov.openSessionOverview({ projectId: 'p1' });
    const { show } = wrapped();
    show('S1-0000');
    expect(mocks.setActiveSession).toHaveBeenLastCalledWith('S1-0000');
    expect(mocks.leaveProjectCards).not.toHaveBeenCalled();
    show('S2-0000');
    expect(mocks.leaveProjectCards).toHaveBeenCalledWith('p1', 'S2-0000');
  });

  test('in a project window it wraps nothing', () => {
    setProjectWindowInfo({ projectId: 'p1' });
    mocks.wrapShowSession.mockClear();
    ov.onOverviewPageReady();
    expect(mocks.wrapShowSession).not.toHaveBeenCalled();
  });
});

describe('the terminals', () => {
  test('a session launched while the page is open gets its card, on top, and joins the search', () => {
    demoSessions(2);
    ov.openSessionOverview();
    const session = makeSession(8);
    pendingSessions.set(session.sessionId, partly<PendingSession>({ session }));
    openTerminal(session);
    setState(session.sessionId, 'stopped');
    app.activePtyIds.delete(session.sessionId);
    const records = [mutation([must(openSessions.get(session.sessionId)?.element)])];
    expect(ov.noteNewTerminals(records)).toBe(true);
    expect(ov.ovState.newIds.has(session.sessionId)).toBe(true);
    expect(ov.noteNewTerminals([])).toBe(false);
    ov.ovState.newIds.clear();
    pendingSessions.set(session.sessionId, partly<PendingSession>({ session, restored: true }));
    ov.noteNewTerminals(records);
    expect(ov.ovState.newIds.size).toBe(0);
  });

  test('a terminal added to #terminals while the page is open draws the page again, and one that leaves a card too', async () => {
    demoSessions(1);
    ov.openSessionOverview();
    const session = makeSession(5);
    openTerminal(session);
    await Promise.resolve();
    expect(document.querySelectorAll('#session-overview .ov-card')).toHaveLength(2);
    const card = first(document, '#session-overview .ov-card');
    ov.ovState.frame = 0;
    card.remove();
    await Promise.resolve();
    expect(ov.ovState.frame).not.toBe(0);
    ov.scheduleOverviewRefresh();
    const frame = ov.ovState.frame;
    ov.scheduleOverviewRefresh();
    expect(ov.ovState.frame).toBe(frame);
  });

  test('the cards are drawn again every thirty seconds, for their times', () => {
    vi.useFakeTimers();
    demoSessions(1);
    ov.openSessionOverview();
    const time = nth(first(document, '.grid-card-footer').children, 1);
    time.textContent = 'stale';
    vi.advanceTimersByTime(ov.OV_REFRESH_MS);
    expect(document.querySelector('.grid-card-footer')?.children[1]?.textContent).not.toBe('stale');
  });

  test.each([undefined, 86_400_000])('a card with no activity time shows the date of a session modified at %s', (modified) => {
    const session = must(demoSessions(1).at(0));
    Reflect.set(session, 'modified', modified);
    ov.openSessionOverview();
    expect(nth(first(document, '.grid-card-footer').children, 1).textContent).toBe(formatDate(new Date(modified ?? Number.NaN)));
  });
});
