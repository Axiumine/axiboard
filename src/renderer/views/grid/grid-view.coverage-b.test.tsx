// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session grid (grid-view.ts) on a made-up page, part 2: the overview it shows and hides, the toggle that leaves
// it to the Session Overview, and its columns.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  setActiveSession: vi.fn(),
  clearNotifications: vi.fn(),
  confirmAndStopSession: vi.fn(),
  updateRunningIndicators: vi.fn(),
  fitAndScroll: vi.fn(),
  platformIsMac: vi.fn(() => true),
  showSession: vi.fn(),
  commandPaletteOpenAt: vi.fn(() => false),
  closeCommandPalette: vi.fn(),
  openCommandPalette: vi.fn(),
  openPromptImprover: vi.fn(),
  sessionHasCommandCatalog: vi.fn(() => false),
  promptImproverMade: vi.fn(() => false),
  sessionCanImprove: vi.fn(() => false),
  overview: { toggleSessionOverview: undefined as undefined | (() => unknown) },
  navRows: vi.fn((): unknown[] => []),
  jsonlSearch: null as null | { close: (flag: boolean) => void },
}));

vi.mock('../../app/shell/core', () => ({ setActiveSession: mocks.setActiveSession }));
vi.mock('../../app/shell/activity', () => ({ clearNotifications: mocks.clearNotifications }));
vi.mock('../../app/shell/running', () => ({ confirmAndStopSession: mocks.confirmAndStopSession, updateRunningIndicators: mocks.updateRunningIndicators }));
vi.mock('../../terminal/terminal-manager', () => ({ fitAndScroll: mocks.fitAndScroll, platformIsMac: mocks.platformIsMac, showSession: mocks.showSession }));
vi.mock('../commands/page-calls', () => ({
  commandPaletteOpenAt: mocks.commandPaletteOpenAt,
  closeCommandPalette: mocks.closeCommandPalette,
  openCommandPalette: mocks.openCommandPalette,
  openPromptImprover: mocks.openPromptImprover,
  sessionHasCommandCatalog: mocks.sessionHasCommandCatalog,
  promptImproverMade: mocks.promptImproverMade,
  sessionCanImprove: mocks.sessionCanImprove,
}));
vi.mock('../overview/overview', () => ({ overviewToggle: () => mocks.overview }));
vi.mock('../projects/drawers-render', () => ({ projectsTabNavRows: mocks.navRows }));
vi.mock('../transcript/viewer', () => ({ getJsonlSearch: () => mocks.jsonlSearch }));

import { app, openSessions } from '../../app/shell/state';
import { gridCalls, gridCards, gridPageVariables, hideGridView, initGridObservers, showGridView, toggleGridView, unwrapGridCards, updateGridColumns } from './grid-view';
import { byId, layout, open, resetGridPage } from './grid-view.scenarios';

beforeEach(() => {
  resetGridPage();
  mocks.overview.toggleSessionOverview = undefined;
  mocks.jsonlSearch = null;
  Element.prototype.scrollIntoView = vi.fn();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const fn of Object.values(mocks)) if (typeof fn === 'function' && 'mockReset' in fn) (fn as ReturnType<typeof vi.fn>).mockClear();
  mocks.platformIsMac.mockReturnValue(true);
  mocks.commandPaletteOpenAt.mockReturnValue(false);
  mocks.sessionHasCommandCatalog.mockReturnValue(false);
  mocks.promptImproverMade.mockReturnValue(false);
  mocks.sessionCanImprove.mockReturnValue(false);
  mocks.navRows.mockReturnValue([]);
  document.body.innerHTML = '';
});
describe('showGridView and hideGridView', () => {
  test('shows the cards of the open sessions in the order of the sidebar, grouped by project, and focuses one', () => {
    app.sortedOrder = [
      { projectPath: '/w/b', itemIds: [] },
      { projectPath: '/w/a', itemIds: [] },
    ];
    app.cachedProjects = [
      { projectPath: '/w/a', sessions: [] },
      { projectPath: '/w/b', sessions: [] },
      { projectPath: '/w/c', sessions: [] },
      { projectPath: '/w/d', sessions: [] },
    ];
    const close = vi.fn();
    mocks.jsonlSearch = { close };
    open('a1', { name: 'a1', projectPath: '/w/a' });
    open('a2', { name: 'a2', projectPath: '/w/a' });
    open('b1', { name: 'b1', projectPath: '/w/b' });
    open('np', { name: 'np' });
    open('nosession', null);
    open('shut', { name: 'shut', projectPath: '/w/a' }, { closed: true });
    open('norow', { name: 'norow', projectPath: '/w/a' }, { row: false });
    const sidebarRow = document.createElement('div');
    sidebarRow.className = 'session-item';
    sidebarRow.dataset.sessionId = 'closed-elsewhere';
    byId('sidebar-content').appendChild(sidebarRow);
    app.activeSessionId = 'b1';
    const focus = vi.spyOn(gridCalls, 'focusGridCard').mockImplementation(() => undefined);
    showGridView();
    expect(app.gridViewActive).toBe(true);
    expect(localStorage.getItem('gridViewActive')).toBe('1');
    expect(byId('placeholder').style.display).toBe('none');
    expect(byId('terminal-header').style.display).toBe('none');
    for (const id of ['plan-viewer', 'stats-viewer', 'memory-viewer', 'settings-viewer', 'process-viewer', 'jsonl-viewer']) expect(byId(id).style.display).toBe('none');
    expect(close).toHaveBeenCalledWith(false);
    expect(byId('terminal-area').style.display).toBe('');
    expect(byId('terminals').classList.contains('grid-layout')).toBe(true);
    expect(byId('grid-viewer').style.display).toBe('block');
    expect(byId('grid-viewer-count').textContent).toBe('5 sessions');
    expect(layout().filter((item) => !item.startsWith('T:'))).toEqual(['H:w/a', 'C:a1', 'C:a2', 'H:w/b', 'C:b1', 'H:Other', 'C:np']);
    expect(mocks.fitAndScroll).toHaveBeenCalledTimes(5);
    expect(focus).not.toHaveBeenCalled();
    vi.runAllTimers();
    vi.advanceTimersByTime(20);
    expect(focus).toHaveBeenCalledWith('b1');
  });

  test('one session reads "1 session", focuses the first card when the active one is not shown, and nothing when there are none', () => {
    open('only', { name: 'only', projectPath: '/w/only' });
    app.activeSessionId = 'elsewhere';
    const focus = vi.spyOn(gridCalls, 'focusGridCard').mockImplementation(() => undefined);
    showGridView();
    expect(byId('grid-viewer-count').textContent).toBe('1 session');
    vi.advanceTimersByTime(50);
    expect(focus).toHaveBeenCalledWith('only');
    focus.mockClear();
    unwrapGridCards();
    openSessions.clear();
    byId('sidebar-content').replaceChildren();
    showGridView();
    expect(byId('grid-viewer-count').textContent).toBe('0 sessions');
    vi.advanceTimersByTime(50);
    expect(focus).not.toHaveBeenCalled();
  });

  test('a session whose terminal went away while the cards were made is not fitted', () => {
    open('a', { name: 'a' });
    vi.spyOn(gridCalls, 'wrapInGridCard').mockImplementation((sid) => {
      openSessions.delete(sid);
    });
    showGridView();
    expect(byId('grid-viewer-count').textContent).toBe('1 session');
    expect(mocks.fitAndScroll).not.toHaveBeenCalled();
  });

  test('hiding takes the cards down, remembers it, and leaves the layout', () => {
    open('a', { name: 'A' });
    showGridView();
    byId('terminals').style.gridTemplateColumns = 'repeat(2, 1fr)';
    hideGridView();
    expect(app.gridViewActive).toBe(false);
    expect(localStorage.getItem('gridViewActive')).toBe('0');
    expect(byId('terminals').classList.contains('grid-layout')).toBe(false);
    expect(byId('terminals').style.gridTemplateColumns).toBe('');
    expect(byId('grid-viewer').style.display).toBe('none');
    expect(gridCards().size).toBe(0);
  });
});

describe('toggleGridView', () => {
  test('leaves the toggle to the Session Overview when the page has it', () => {
    const overview = vi.fn(() => 'overview');
    mocks.overview.toggleSessionOverview = overview;
    expect(toggleGridView()).toBe('overview');
    expect(overview).toHaveBeenCalledTimes(1);
    expect(app.gridViewActive).toBe(false);
  });

  test('opens the grid when it is closed', () => {
    const show = vi.spyOn(gridCalls, 'showGridView').mockImplementation(() => undefined);
    byId('terminal-header').style.display = '';
    expect(toggleGridView()).toBeUndefined();
    expect(byId('terminal-header').style.display).toBe('none');
    expect(show).toHaveBeenCalledTimes(1);
  });

  test('closes the grid back to the focused session, else the active one, else the placeholder', () => {
    open('a', { name: 'A' });
    open('b', { name: 'B' });
    const hide = vi.spyOn(gridCalls, 'hideGridView').mockImplementation(() => undefined);
    app.gridViewActive = true;
    gridPageVariables.gridFocusedSessionId.set('a');
    toggleGridView();
    expect(hide).toHaveBeenCalledTimes(1);
    expect(mocks.showSession).toHaveBeenLastCalledWith('a');
    expect(gridPageVariables.gridFocusedSessionId.get()).toBeNull();
    app.activeSessionId = 'b';
    toggleGridView();
    expect(mocks.showSession).toHaveBeenLastCalledWith('b');
    app.activeSessionId = 'gone';
    byId('placeholder').style.display = 'none';
    toggleGridView();
    expect(mocks.showSession).toHaveBeenCalledTimes(2);
    expect(byId('placeholder').style.display).toBe('');
    app.activeSessionId = null;
    byId('placeholder').style.display = 'none';
    toggleGridView();
    expect(byId('placeholder').style.display).toBe('');
  });
});

describe('the columns', () => {
  const widthOf = (px: number) => Object.defineProperty(byId('terminals'), 'clientWidth', { configurable: true, value: px });
  const cardsOf = (n: number) => {
    for (let i = 0; i < n; i++) {
      const c = document.createElement('div');
      c.className = 'grid-card';
      byId('terminals').appendChild(c);
    }
  };

  test("the module's variables are read through gridPageVariables", () => {
    const map = new Map<string, HTMLElement>();
    gridPageVariables.gridCards.set(map);
    expect(gridPageVariables.gridCards.get()).toBe(map);
    expect(gridCards()).toBe(map);
  });

  test('does nothing outside the grid', () => {
    updateGridColumns();
    expect(byId('terminals').style.gridTemplateColumns).toBe('');
  });

  test('as many columns as fit 560px cards, never more than the cards, at least one', () => {
    app.gridViewActive = true;
    widthOf(2000);
    cardsOf(2);
    updateGridColumns();
    expect(byId('terminals').style.gridTemplateColumns).toBe('repeat(2, 1fr)');
    cardsOf(4);
    updateGridColumns();
    expect(byId('terminals').style.gridTemplateColumns).toBe('repeat(3, 1fr)');
    widthOf(100);
    updateGridColumns();
    expect(byId('terminals').style.gridTemplateColumns).toBe('repeat(1, 1fr)');
    byId('terminals').replaceChildren();
    widthOf(2000);
    updateGridColumns();
    expect(byId('terminals').style.gridTemplateColumns).toBe('repeat(1, 1fr)');
  });

  test('the observers redraw the columns when #terminals resizes or changes', () => {
    const seen: string[] = [];
    class FakeResize {
      readonly cb: () => void;
      constructor(cb: () => void) {
        this.cb = cb;
        seen.push('resize');
      }
      observe(): void {
        this.cb();
      }
    }
    vi.stubGlobal('ResizeObserver', FakeResize);
    const update = vi.spyOn(gridCalls, 'updateGridColumns').mockImplementation(() => undefined);
    initGridObservers();
    expect(seen).toEqual(['resize']);
    expect(update).toHaveBeenCalledTimes(1);
    byId('terminals').appendChild(document.createElement('div'));
    return Promise.resolve().then(() => {
      expect(update.mock.calls.length).toBeGreaterThanOrEqual(2);
      vi.unstubAllGlobals();
    });
  });
});
