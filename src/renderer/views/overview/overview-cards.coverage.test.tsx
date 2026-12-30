// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A card of the Session Overview: its buttons, its header's presses and menu, the menu the page offers for a session,
// and how a card becomes the session in focus (the keys, Maximize, the page that holds it).
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { demoSessions, installBrowserParts, makeSession, mocks, resetOverviewModules, resetWorld, withoutHelper } from '../../../../testing/overview-kit';
import { app, openSessions, sessionMap } from '../../app/shell/state';
import * as dock from './dock';
import * as ov from './overview';
import { setOverviewSearch } from './panel';
import { first, instance, must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import type { OverviewMenuItem, OverviewSession } from './overview';
import { wireSessions } from '../../app/wire/sessions';
import { wireShell } from '../../app/wire/shell';

wireSessions();
wireShell();

const card = (id: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`#session-overview .ov-card[data-session-id="${id}"]`);
  if (!found) throw new Error(`No card for ${id}`);
  return found;
};
const press = (id: string, selector: string): HTMLButtonElement => {
  const button = card(id).querySelector<HTMLButtonElement>(selector);
  if (!button) throw new Error(`No ${selector} in ${id}`);
  button.click();
  return button;
};
const labels = (items: OverviewMenuItem[]): (string | undefined)[] => items.map((item) => item.label);

beforeEach(() => {
  installBrowserParts();
  resetWorld();
  resetOverviewModules();
  mocks.sessionWindowMenuItems.mockReturnValue([{ label: 'Open in new window' }]);
});
afterEach(() => {
  ov.closeSessionOverview();
  resetOverviewModules();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the buttons of a card', () => {
  test('Commands opens the palette on the card, and closes it when it is open already', () => {
    demoSessions(2);
    ov.openSessionOverview();
    const button = press('S1-0000', '.grid-card-commands-btn');
    expect(mocks.openCommandPalette).toHaveBeenCalledWith({ anchor: button });
    expect(mocks.setActiveSession).toHaveBeenCalledWith('S1-0000');
    mocks.commandPaletteOpenAt.mockReturnValue(true);
    press('S1-0000', '.grid-card-commands-btn');
    expect(mocks.closeCommandPalette).toHaveBeenCalledTimes(1);
    expect(mocks.openCommandPalette).toHaveBeenCalledTimes(1);
  });

  test('Improve, Open in new window, Split, Stop and ⋯ do what they are named for', () => {
    demoSessions(2);
    ov.openSessionOverview();
    const improve = press('S1-0000', '.grid-card-improve-btn');
    expect(mocks.openPromptImprover).toHaveBeenCalledWith({ anchor: improve });
    press('S1-0000', '.ov-btn-window');
    expect(mocks.popOutSession).toHaveBeenCalledWith('S1-0000');
    press('S1-0000', '.grid-card-stop-btn');
    expect(mocks.confirmAndStopSession).toHaveBeenCalledWith('S1-0000');
    const more = press('S1-0000', '.ov-btn-more');
    expect(mocks.showContextMenu).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ label: 'Maximize' })]), { anchor: more });
    press('S1-0000', '.ov-btn-split');
    expect(dock.isOverviewDocked('S1-0000')).toBe(true);
  });

  test('Maximize fills the page with the card, and again puts it back', () => {
    demoSessions(2);
    ov.openSessionOverview();
    const maximized = card('S1-0000');
    const button = press('S1-0000', '.ov-btn-max');
    expect(maximized.classList.contains('ov-maximized')).toBe(true);
    expect(button.classList.contains('active')).toBe(true);
    expect(ov.overviewMaximizedId()).toBe('S1-0000');
    expect(ov.ovState.maximized?.session.sessionId).toBe('S1-0000');
    press('S2-0000', '.ov-btn-max');
    expect(maximized.classList.contains('ov-maximized')).toBe(false);
    expect(ov.overviewMaximizedId()).toBe('S2-0000');
    press('S2-0000', '.ov-btn-max');
    expect(ov.overviewMaximizedId()).toBeNull();
  });

  test('a session whose card or terminal is not on the page cannot be maximized', () => {
    demoSessions(2);
    ov.openSessionOverview();
    ov.toggleOverviewMaximize('nope');
    const entry = openSessions.get('S2-0000');
    openSessions.delete('S2-0000');
    ov.toggleOverviewMaximize('S2-0000');
    openSessions.set('S2-0000', must(entry));
    expect(ov.overviewMaximizedId()).toBeNull();
  });
});

describe('the header of a card', () => {
  test("a press on it focuses the session, keeping the terminal's keys; a press on a button or with another button does not", () => {
    demoSessions(2);
    ov.openSessionOverview();
    const header = first(card('S1-0000'), '.ov-card-header');
    const footer = first(card('S1-0000'), '.grid-card-footer');
    const down = (target: Element, button = 0): MouseEvent => {
      const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button });
      target.dispatchEvent(event);
      return event;
    };
    expect(down(header).defaultPrevented).toBe(true);
    expect(mocks.setActiveSession).toHaveBeenLastCalledWith('S1-0000');
    mocks.setActiveSession.mockClear();
    expect(down(footer).defaultPrevented).toBe(true);
    mocks.setActiveSession.mockClear();
    expect(down(header, 2).defaultPrevented).toBe(false);
    expect(down(first(header, '.ov-btn-more')).defaultPrevented).toBe(false);
    expect(mocks.setActiveSession).not.toHaveBeenCalled();
  });

  test('a double click opens the session normally, except on a button', () => {
    demoSessions(2);
    ov.openSessionOverview();
    const header = first(card('S1-0000'), '.ov-card-header');
    header.querySelector('.ov-btn-more')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(ov.isSessionOverviewOpen()).toBe(true);
    header.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(ov.isSessionOverviewOpen()).toBe(false);
    expect(mocks.helpers.rememberProjectSession).toHaveBeenCalledWith('p1', 'S1-0000');
  });

  test("a right click shows the session's menu where the pointer is", () => {
    demoSessions(2);
    ov.openSessionOverview();
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 9, clientY: 8 });
    card('S1-0000').querySelector('.ov-card-header')?.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(mocks.showContextMenu).toHaveBeenLastCalledWith(expect.any(Array), { x: 9, y: 8 });
  });

  test("typing into a card's terminal makes it the session in focus, unless it is already", () => {
    demoSessions(2);
    ov.openSessionOverview();
    app.activeSessionId = 'S2-0000';
    const input = first(card('S1-0000'), '.xterm-helper-textarea');
    input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(mocks.setActiveSession).toHaveBeenLastCalledWith('S1-0000');
    expect(openSessions.get('S1-0000')?.terminal.focus).not.toHaveBeenCalled();
    mocks.setActiveSession.mockClear();
    app.activeSessionId = 'S1-0000';
    input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    card('S1-0000').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(mocks.setActiveSession).not.toHaveBeenCalled();
  });

  test("a card of a session the app does not list is built from its terminal's session", () => {
    demoSessions(1);
    sessionMap().delete('S1-0000');
    ov.openSessionOverview();
    expect(card('S1-0000').querySelector('.grid-card-name')?.textContent).toBe('Session 1');
    press('S1-0000', '.ov-btn-more');
    expect(mocks.showContextMenu).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ label: 'Rename S1-0000' })]), expect.anything());
    card('S1-0000')
      .querySelector('.ov-card-header')
      ?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(mocks.showContextMenu).toHaveBeenCalledTimes(2);
  });
});

describe('the menu of a session', () => {
  test("on the page it is Open in project, Maximize, the window, the splits and the session's own items", () => {
    demoSessions(2);
    ov.openSessionOverview();
    const items = ov.overviewCardMenuItems(makeSession(0));
    expect(labels(items)).toEqual(['Open in project', 'Maximize', 'Open in new window', undefined, 'Split', 'New split session', undefined, 'Rename S1-0000', 'Pin session']);
    items[0]?.onClick?.();
    expect(ov.isSessionOverviewOpen()).toBe(false);
  });

  test('Maximize in the menu maximizes the card', () => {
    demoSessions(2);
    ov.openSessionOverview();
    ov.overviewCardMenuItems(makeSession(1))[1]?.onClick?.();
    expect(ov.overviewMaximizedId()).toBe('S2-0000');
  });

  test('a docked session has Remove from split and no leave-out; a search adds the leave-out to the others', () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    expect(labels(ov.overviewCardMenuItems(makeSession(0)))).toContain('Remove from split');
    setOverviewSearch({ query: 'x', ids: new Set(['S1-0000', 'S2-0000']) });
    expect(labels(ov.overviewCardMenuItems(makeSession(0)))).not.toContain('Leave out of this search');
    expect(labels(ov.overviewCardMenuItems(makeSession(1)))).toContain('Leave out of this search');
  });

  test("a project's Cards open the session in its Split, and a session with no id has no menu", () => {
    demoSessions(2);
    ov.openSessionOverview({ projectId: 'p1' });
    const items = ov.overviewCardMenuItems(makeSession(0));
    expect(items[0]?.label).toBe('Show in Split');
    items[0]?.onClick?.();
    expect(mocks.leaveProjectCards).toHaveBeenCalledWith('p1', 'S1-0000');
    expect(ov.overviewCardMenuItems(null)).toEqual([]);
    expect(ov.overviewCardMenuItems(partly<OverviewSession>({ name: 'x' }))).toEqual([]);
  });
});

describe('the session in focus', () => {
  test('a card takes the focus: the others lose theirs, the sidebar row follows, and the terminal gets the keys', () => {
    demoSessions(3);
    ov.openSessionOverview();
    const row = document.createElement('div');
    row.className = 'session-item active';
    row.dataset.sessionId = 'S1-0000';
    const other = document.createElement('div');
    other.className = 'session-item';
    other.dataset.sessionId = 'S2-0000';
    document.body.append(row, other);
    ov.selectOverviewCard('S2-0000');
    expect(mocks.setActiveSession).toHaveBeenCalledWith('S2-0000');
    expect(mocks.clearNotifications).toHaveBeenCalledWith('S2-0000');
    expect([row.classList.contains('active'), other.classList.contains('active')]).toEqual([false, true]);
    expect([card('S1-0000'), card('S2-0000')].map((c) => c.classList.contains('focused'))).toEqual([false, true]);
    expect(card('S2-0000').scrollIntoView).toHaveBeenCalled();
    expect(openSessions.get('S2-0000')?.terminal.focus).toHaveBeenCalled();
    ov.selectOverviewCard('S3-0000', { focusTerminal: false });
    expect(openSessions.get('S3-0000')?.terminal.focus).not.toHaveBeenCalled();
  });

  test('an id with no card on the page, or none, changes nothing', () => {
    demoSessions(1);
    ov.openSessionOverview();
    ov.selectOverviewCard(null);
    ov.selectOverviewCard('nope');
    ov.selectOverviewCard('S1-0000');
    mocks.setActiveSession.mockClear();
    ov.closeSessionOverview();
    ov.selectOverviewCard('S1-0000');
    expect(mocks.setActiveSession).not.toHaveBeenCalled();
  });

  test("a maximized card is not scrolled to, and a project's Cards remember the session for the tab's Split", () => {
    demoSessions(2);
    ov.openSessionOverview({ projectId: 'p1' });
    ov.toggleOverviewMaximize('S1-0000');
    vi.mocked(card('S1-0000').scrollIntoView).mockClear();
    ov.selectOverviewCard('S1-0000');
    expect(card('S1-0000').scrollIntoView).not.toHaveBeenCalled();
    expect(mocks.helpers.rememberProjectSession).toHaveBeenCalledWith('p1', 'S1-0000');
    expect(mocks.helpers.saveProjectsUi).toHaveBeenCalled();
    withoutHelper('saveProjectsUi', () => expect(() => ov.selectOverviewCard('S2-0000')).not.toThrow());
    withoutHelper('rememberProjectSession', () => expect(() => ov.selectOverviewCard('S1-0000')).not.toThrow());
  });

  test('a card is found on the page, or in the dock', () => {
    demoSessions(2);
    ov.openSessionOverview();
    expect(ov.overviewHolderOf('S1-0000')).toBe(card('S1-0000'));
    expect(ov.overviewHolderOf('nope')).toBeNull();
    dock.dockInOverview('S2-0000');
    expect(ov.overviewHolderOf('S2-0000')).toBe(dock.ovDock.panes.get('S2-0000'));
  });

  test("the card holding the keyboard is the current one, else the active session's", () => {
    demoSessions(2);
    ov.openSessionOverview();
    app.activeSessionId = 'S2-0000';
    expect(ov.overviewCurrentCard()).toBe(card('S2-0000'));
    first(card('S1-0000'), '.xterm-helper-textarea').focus();
    expect(ov.overviewCurrentCard()).toBe(card('S1-0000'));
    instance(document.activeElement, HTMLElement).blur();
    app.activeSessionId = null;
    expect(ov.overviewCurrentCard()).toBeUndefined();
  });
});

describe('focusing a session from outside', () => {
  test('does nothing for no id or a closed page', () => {
    ov.overviewFocus('S1-0000');
    demoSessions(1);
    ov.openSessionOverview();
    ov.overviewFocus(null);
    expect(mocks.setActiveSession).not.toHaveBeenCalled();
  });

  test('a card on the page is selected', () => {
    demoSessions(2);
    ov.openSessionOverview();
    ov.overviewFocus('S2-0000');
    expect(mocks.setActiveSession).toHaveBeenCalledWith('S2-0000');
  });

  test('a session just started gets its card first, on the page that holds it', () => {
    demoSessions(3);
    ov.setOverviewPrefs({ layout: { mode: 'grid-fit', cols: 1, rows: 1 } });
    ov.openSessionOverview();
    expect(ov.ovState.pages).toBe(3);
    const late = makeSession(9);
    ov.overviewFocus('S3-0000');
    expect(ov.ovState.page).toBe(ov.ovState.pageOf.get('S3-0000'));
    expect(card('S3-0000')).not.toBeNull();
    expect(mocks.setActiveSession).toHaveBeenLastCalledWith('S3-0000');
    expect(late.sessionId).toBe('S10-0000');
  });

  test('a session that is not on the page at all is still the one in focus', () => {
    demoSessions(2);
    ov.setOverviewPrefs({ filters: { status: 'stopped' } });
    ov.openSessionOverview();
    ov.overviewFocus('S1-0000');
    expect(mocks.setActiveSession).toHaveBeenLastCalledWith('S1-0000');
    expect(mocks.clearNotifications).toHaveBeenCalledWith('S1-0000');
    expect(document.querySelector('#session-overview .ov-card')).toBeNull();
  });

  test("a closed session's card takes the keys, the session in focus staying the one it was", () => {
    demoSessions(2, (i) => (i === 1 ? 'closed' : 'running'));
    ov.setOverviewPrefs({ includeClosed: true });
    ov.openSessionOverview();
    app.activeSessionId = 'S1-0000';
    ov.overviewFocus('S2-0000');
    expect(document.activeElement).toBe(card('S2-0000'));
    expect(mocks.setActiveSession).not.toHaveBeenCalled();
  });
});

describe('the pages', () => {
  test('turning goes one page at a time, never past the first or the last', () => {
    demoSessions(3);
    ov.setOverviewPrefs({ layout: { mode: 'grid-fit', cols: 1, rows: 1 } });
    ov.openSessionOverview();
    expect(ov.turnOverviewPage(-1)).toBe(false);
    expect(ov.turnOverviewPage(1)).toBe(true);
    expect(ov.ovState.page).toBe(1);
    expect(document.querySelector('.ov-pager-label')?.textContent).toBe('2 / 3');
    expect(document.querySelectorAll('#session-overview .ov-card')).toHaveLength(1);
    expect(ov.turnOverviewPage(5)).toBe(true);
    expect(ov.turnOverviewPage(1)).toBe(false);
    expect(ov.ovState.page).toBe(2);
  });

  test("the pager's arrows turn the page", () => {
    demoSessions(3);
    ov.setOverviewPrefs({ layout: { mode: 'grid-fit', cols: 1, rows: 1 } });
    ov.openSessionOverview();
    expect(document.querySelector<HTMLElement>('.ov-pager')?.hidden).toBe(false);
    first(document, '.ov-pager-next').click();
    expect(ov.ovState.page).toBe(1);
    first(document, '.ov-pager-prev').click();
    expect(ov.ovState.page).toBe(0);
  });
});
