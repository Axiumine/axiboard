// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session grid (grid-view.ts) on a made-up page, part 3: the session navigation keys and the 2D move between cards.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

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
// The shortcuts (app/shortcuts/bindings.ts) read the platform here, the grid's own keys from the terminal manager's double.
vi.mock('../../terminal/platform', async (original) => ({ ...(await original<object>()), platformIsMac: mocks.platformIsMac }));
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
import { getOrderedOpenSessionIds, gridCalls, gridCards, gridPageVariables, handleSessionNavKey, isLineJumpKey, isSessionNavKey, isTextEditingTarget, navigateGrid, navigateSession, sessionNavRows, wrapInGridCard, wrapNavigateSession } from './grid-view';
import { byId, open, resetGridPage } from './grid-view.scenarios';
import { must, instance } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';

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
describe('session navigation', () => {
  const key = (init: KeyboardEventInit & { type?: string }): KeyboardEvent => new KeyboardEvent(init.type ?? 'keydown', { cancelable: true, ...init });

  test("the rows are the sidebar's, or the Projects tab's own list there", () => {
    open('a', { name: 'A' });
    expect(Array.from(sessionNavRows(), (r) => instance(r, HTMLElement).dataset.sessionId)).toEqual(['a']);
    app.activeTab = 'projects';
    mocks.navRows.mockReturnValue(['from-projects']);
    expect(sessionNavRows()).toEqual(['from-projects']);
    app.gridViewActive = true;
    expect(sessionNavRows()).toHaveLength(1);
  });

  test('the open ids follow the visible rows, once each, leaving out closed and unknown sessions', () => {
    open('a', { name: 'A' });
    open('shut', { name: 'S' }, { closed: true });
    open('b', { name: 'B' });
    const dup = document.createElement('div');
    dup.className = 'session-item';
    dup.dataset.sessionId = 'a';
    byId('sidebar-content').appendChild(dup);
    const stray = document.createElement('div');
    stray.className = 'session-item';
    stray.dataset.sessionId = 'unknown';
    byId('sidebar-content').appendChild(stray);
    expect(getOrderedOpenSessionIds()).toEqual(['a', 'b']);
  });

  test('next and previous wrap around; a session that is not listed starts from the first', () => {
    open('a', { name: 'A' });
    open('b', { name: 'B' });
    open('c', { name: 'C' });
    app.activeSessionId = 'a';
    navigateSession(-1);
    expect(mocks.showSession).toHaveBeenLastCalledWith('c');
    app.activeSessionId = 'c';
    navigateSession(1);
    expect(mocks.showSession).toHaveBeenLastCalledWith('a');
    app.activeSessionId = 'zzz';
    navigateSession(1);
    expect(mocks.showSession).toHaveBeenLastCalledWith('a');
    expect(mocks.showSession).toHaveBeenCalledTimes(3);
  });

  test('in the grid it moves the focus of the cards, and with no open session it does nothing', () => {
    open('a', { name: 'A' });
    open('b', { name: 'B' });
    app.gridViewActive = true;
    gridPageVariables.gridFocusedSessionId.set('a');
    const focus = vi.spyOn(gridCalls, 'focusGridCard').mockImplementation(() => undefined);
    navigateSession(1);
    expect(focus).toHaveBeenCalledWith('b');
    openSessions.clear();
    navigateSession(1);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(mocks.showSession).not.toHaveBeenCalled();
  });

  test('a wrapper replaces what navigateSession does', () => {
    const calls: number[] = [];
    wrapNavigateSession((current) => (direction) => {
      calls.push(direction);
      if (direction > 0) current(direction);
    });
    open('a', { name: 'A' });
    app.activeSessionId = 'a';
    navigateSession(-1);
    expect(calls).toEqual([-1]);
    expect(mocks.showSession).not.toHaveBeenCalled();
    navigateSession(1);
    expect(calls).toEqual([-1, 1]);
    expect(mocks.showSession).toHaveBeenCalledWith('a');
  });

  describe('navigateGrid goes to the nearest card in the direction asked', () => {
    // Four cards on a 2 x 2 board, plus a fifth far to the right.
    const POS: Record<string, [number, number]> = { a: [0, 0], b: [600, 0], c: [0, 400], d: [600, 400], e: [1200, 20] };
    let focus: MockInstance<(typeof gridCalls)['focusGridCard']>;
    beforeEach(() => {
      app.gridViewActive = true;
      for (const id of Object.keys(POS)) {
        open(id, { name: id });
        wrapInGridCard(id);
      }
      for (const [id, [x, y]] of Object.entries(POS)) {
        vi.spyOn(must(gridCards().get(id)), 'getBoundingClientRect').mockReturnValue(partly<DOMRect>({ left: x, top: y, width: 100, height: 100 }));
      }
      gridPageVariables.gridFocusedSessionId.set('a');
      focus = vi.spyOn(gridCalls, 'focusGridCard').mockImplementation(() => undefined);
    });

    test.each([
      ['right', 'b'],
      ['down', 'c'],
    ])('from a, %s is %s', (direction, expected) => {
      navigateGrid(direction);
      expect(focus).toHaveBeenCalledWith(expected);
    });

    test.each([
      ['left', 'b', 'a'],
      ['up', 'c', 'a'],
      ['left', 'e', 'b'],
      ['up', 'd', 'b'],
    ])('%s of the card the focus is on (%s) is %s', (direction, from, expected) => {
      gridPageVariables.gridFocusedSessionId.set(from);
      navigateGrid(direction);
      expect(focus).toHaveBeenCalledWith(expected);
    });

    test('the focus stays when no card lies in that direction or the direction is unknown', () => {
      navigateGrid('left');
      navigateGrid('up');
      navigateGrid('sideways');
      expect(focus).not.toHaveBeenCalled();
    });

    test('falls back to the active session, and to the first card when the current one is not a card', () => {
      gridPageVariables.gridFocusedSessionId.set(null);
      app.activeSessionId = 'c';
      navigateGrid('right');
      expect(focus).toHaveBeenLastCalledWith('d');
      app.activeSessionId = 'nobody';
      navigateGrid('right');
      expect(focus).toHaveBeenLastCalledWith('a');
    });

    test('does nothing outside the grid or without cards', () => {
      app.gridViewActive = false;
      navigateGrid('right');
      app.gridViewActive = true;
      byId('terminals')
        .querySelectorAll('.grid-card')
        .forEach((card) => card.classList.remove('grid-card'));
      navigateGrid('right');
      expect(focus).not.toHaveBeenCalled();
    });

    test('with a current card that is not shown in the grid and a map with no entry for the first card, nothing moves', () => {
      gridPageVariables.gridCards.set(new Map([['stray', document.createElement('div')]]));
      gridPageVariables.gridFocusedSessionId.set('stray');
      navigateGrid('right');
      expect(focus).not.toHaveBeenCalled();
    });

    test('a card the map does not know cannot take the focus', () => {
      const map = gridCards();
      map.delete('b');
      navigateGrid('right');
      expect(focus).not.toHaveBeenCalled();
    });
  });

  test('line-jump keys are Cmd (Ctrl off the Mac) with an arrow left or right, alone', () => {
    expect(isLineJumpKey(key({ key: 'ArrowLeft', metaKey: true }))).toBe(true);
    expect(isLineJumpKey(key({ key: 'ArrowRight', metaKey: true }))).toBe(true);
    expect(isLineJumpKey(key({ key: 'ArrowUp', metaKey: true }))).toBe(false);
    expect(isLineJumpKey(key({ key: 'ArrowLeft', metaKey: true, altKey: true }))).toBe(false);
    expect(isLineJumpKey(key({ key: 'ArrowLeft', metaKey: true, shiftKey: true }))).toBe(false);
    expect(isLineJumpKey(key({ key: 'ArrowLeft', ctrlKey: true }))).toBe(false);
    mocks.platformIsMac.mockReturnValue(false);
    expect(isLineJumpKey(key({ key: 'ArrowLeft', ctrlKey: true }))).toBe(true);
    expect(isLineJumpKey(key({ key: 'ArrowLeft', metaKey: true }))).toBe(false);
  });

  test('text fields, selects, text areas and editable elements keep the arrows', () => {
    expect(isTextEditingTarget(null)).toBe(false);
    expect(isTextEditingTarget(undefined)).toBe(false);
    for (const tag of ['input', 'textarea', 'select']) expect(isTextEditingTarget(document.createElement(tag))).toBe(true);
    const editable = document.createElement('div');
    Object.defineProperty(editable, 'isContentEditable', { value: true });
    expect(isTextEditingTarget(editable)).toBe(true);
    expect(isTextEditingTarget(document.createElement('div'))).toBeFalsy(); // jsdom has no isContentEditable
  });

  test('which key combinations are session navigation', () => {
    expect(isSessionNavKey(key({ key: 'ArrowDown', metaKey: true }))).toBe(true);
    expect(isSessionNavKey(key({ key: '{', code: 'BracketLeft', metaKey: true, shiftKey: true }))).toBe(true);
    expect(isSessionNavKey(key({ key: 'ArrowDown', metaKey: true, shiftKey: true }))).toBe(false);
    expect(isSessionNavKey(key({ key: 'ArrowDown', metaKey: true, altKey: true }))).toBe(false);
    expect(isSessionNavKey(key({ key: 'ArrowDown' }))).toBe(false);
    expect(isSessionNavKey(key({ key: 'a', metaKey: true }))).toBe(false);
  });

  test('off the Mac the modifier is Ctrl', () => {
    mocks.platformIsMac.mockReturnValue(false);
    expect(isSessionNavKey(key({ key: 'ArrowDown', ctrlKey: true }))).toBe(true);
    expect(isSessionNavKey(key({ key: 'ArrowDown', metaKey: true }))).toBe(false);
    expect(isSessionNavKey(key({ key: '{', code: 'BracketLeft', ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(isSessionNavKey(key({ key: '{', code: 'BracketLeft', metaKey: true, shiftKey: true }))).toBe(false);
    const go = vi.spyOn(gridCalls, 'navigateSession').mockImplementation(() => undefined);
    expect(handleSessionNavKey(key({ key: 'ArrowRight', ctrlKey: true }))).toBe(true);
    expect(go).toHaveBeenCalledWith(1);
    expect(handleSessionNavKey(key({ key: 'ArrowRight', metaKey: true }))).toBe(false);
  });

  describe('handleSessionNavKey', () => {
    test('Cmd+Shift+[ and ] (Ctrl off the Mac) go to the previous and next session, on keydown only', () => {
      const go = vi.spyOn(gridCalls, 'navigateSession').mockImplementation(() => undefined);
      const left = key({ key: '{', code: 'BracketLeft', metaKey: true, shiftKey: true });
      expect(handleSessionNavKey(left)).toBe(true);
      expect(left.defaultPrevented).toBe(true);
      expect(go).toHaveBeenLastCalledWith(-1);
      expect(handleSessionNavKey(key({ key: '}', code: 'BracketRight', metaKey: true, shiftKey: true }))).toBe(true);
      expect(go).toHaveBeenLastCalledWith(1);
      mocks.platformIsMac.mockReturnValue(false);
      expect(handleSessionNavKey(key({ key: '{', code: 'BracketLeft', ctrlKey: true, shiftKey: true }))).toBe(true);
      expect(go).toHaveBeenLastCalledWith(-1);
      expect(handleSessionNavKey(key({ key: '{', code: 'BracketLeft', metaKey: true, shiftKey: true }))).toBe(false);
      mocks.platformIsMac.mockReturnValue(true);
      expect(handleSessionNavKey(key({ type: 'keyup', key: '}', code: 'BracketRight', metaKey: true, shiftKey: true }))).toBe(true);
      expect(go).toHaveBeenCalledTimes(3);
    });

    test('Cmd+Arrow cycles the sessions in the single view and moves in two dimensions in the grid', () => {
      const go = vi.spyOn(gridCalls, 'navigateSession').mockImplementation(() => undefined);
      const grid = vi.spyOn(gridCalls, 'navigateGrid').mockImplementation(() => undefined);
      for (const [name, dir] of [
        ['ArrowLeft', -1],
        ['ArrowUp', -1],
        ['ArrowRight', 1],
        ['ArrowDown', 1],
      ] as const) {
        expect(handleSessionNavKey(key({ key: name, metaKey: true }))).toBe(true);
        expect(go).toHaveBeenLastCalledWith(dir);
      }
      app.gridViewActive = true;
      for (const [name, dir] of [
        ['ArrowLeft', 'left'],
        ['ArrowUp', 'up'],
        ['ArrowRight', 'right'],
        ['ArrowDown', 'down'],
      ] as const) {
        handleSessionNavKey(key({ key: name, metaKey: true }));
        expect(grid).toHaveBeenLastCalledWith(dir);
      }
      expect(handleSessionNavKey(key({ type: 'keyup', key: 'ArrowLeft', metaKey: true }))).toBe(true);
      expect(go).toHaveBeenCalledTimes(4);
      expect(grid).toHaveBeenCalledTimes(4);
    });

    test('anything else is left alone', () => {
      const ev = key({ key: 'a', metaKey: true });
      expect(handleSessionNavKey(ev)).toBe(false);
      expect(ev.defaultPrevented).toBe(false);
      expect(handleSessionNavKey(key({ key: 'ArrowLeft' }))).toBe(false);
      expect(handleSessionNavKey(key({ key: 'ArrowLeft', metaKey: true, altKey: true }))).toBe(false);
      expect(handleSessionNavKey(key({ key: 'ArrowLeft', metaKey: true, shiftKey: true }))).toBe(false);
    });
  });
});
