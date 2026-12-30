// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's keys: Cmd/Ctrl+Arrows between cards (and past the edge to the next page), Cmd/Ctrl+Shift+[ ]
// through them in order, and Esc to put a maximized card back; and the page variables the tests' worlds read.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { demoSessions, installBrowserParts, mocks, pageVariable, resetOverviewModules, resetWorld } from '../../../../testing/overview-kit';
import { app } from '../../app/shell/state';
import * as ov from './overview';
import { first, instance, must } from '../../../../testing/must';
import { setActiveSession } from '../../app/shell/core';
import { wireSessions } from '../../app/wire/sessions';
import { wireShell } from '../../app/wire/shell';

wireSessions();
wireShell();

const lastFocus = (): string | null | undefined => vi.mocked(setActiveSession).mock.calls.at(-1)?.[0];
/** The key as the page hears it: on the window, in the capture phase. */
function press(init: KeyboardEventInit, target: EventTarget = document.body): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}
const arrow = (name: string, more: KeyboardEventInit = {}): KeyboardEvent => press({ key: name, ctrlKey: true, ...more });
const bracket = (code: string, more: KeyboardEventInit = {}): KeyboardEvent => press({ key: code === 'BracketLeft' ? '[' : ']', code, ctrlKey: true, shiftKey: true, ...more });
/** Four cards, two to a row, the first one in focus. */
function fourCards(): void {
  demoSessions(4);
  ov.openSessionOverview();
  app.activeSessionId = 'S1-0000';
  mocks.setActiveSession.mockClear();
}

beforeEach(() => {
  installBrowserParts();
  resetWorld();
  resetOverviewModules();
});
afterEach(() => {
  ov.closeSessionOverview();
  resetOverviewModules();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the arrows', () => {
  test('go to the nearest card that way, and past the edge stay where they are on a page that has all of them', () => {
    fourCards();
    expect(arrow('ArrowRight').defaultPrevented).toBe(true);
    expect(lastFocus()).toBe('S2-0000');
    app.activeSessionId = 'S2-0000';
    arrow('ArrowDown');
    expect(lastFocus()).toBe('S4-0000');
    app.activeSessionId = 'S4-0000';
    arrow('ArrowLeft');
    expect(lastFocus()).toBe('S3-0000');
    app.activeSessionId = 'S3-0000';
    arrow('ArrowUp');
    expect(lastFocus()).toBe('S1-0000');
    mocks.setActiveSession.mockClear();
    app.activeSessionId = 'S1-0000';
    arrow('ArrowLeft');
    arrow('ArrowUp');
    expect(mocks.setActiveSession).not.toHaveBeenCalled();
  });

  test('past the last card of a page they turn to the next, and back to the previous', () => {
    demoSessions(3);
    ov.setOverviewPrefs({ layout: { mode: 'grid-fit', cols: 1, rows: 1 } });
    ov.openSessionOverview();
    app.activeSessionId = 'S1-0000';
    arrow('ArrowRight');
    expect(ov.ovState.page).toBe(1);
    expect(lastFocus()).toBe('S2-0000');
    app.activeSessionId = 'S2-0000';
    arrow('ArrowLeft');
    expect(ov.ovState.page).toBe(0);
    expect(lastFocus()).toBe('S1-0000');
  });

  test('with no card in focus they go to the first one, and with no cards nowhere', () => {
    fourCards();
    app.activeSessionId = null;
    arrow('ArrowDown');
    expect(lastFocus()).toBe('S1-0000');
    ov.ovState.cardsEl?.replaceChildren();
    ov.ovState.root?.querySelectorAll('.ov-card').forEach((card) => card.remove());
    mocks.setActiveSession.mockClear();
    ov.navigateOverview('left');
    expect(mocks.setActiveSession).not.toHaveBeenCalled();
  });

  test('a maximized card keeps the keys to itself, and so do text fields, other modifiers and no modifier', () => {
    fourCards();
    ov.toggleOverviewMaximize('S1-0000');
    mocks.setActiveSession.mockClear();
    expect(arrow('ArrowRight').defaultPrevented).toBe(true);
    expect(bracket('BracketRight').defaultPrevented).toBe(true);
    expect(mocks.setActiveSession).not.toHaveBeenCalled();
    ov.toggleOverviewMaximize('S1-0000');
    const field = document.createElement('input');
    document.body.appendChild(field);
    expect(arrow('ArrowRight', {}).defaultPrevented).toBe(true);
    expect(press({ key: 'ArrowRight', ctrlKey: true }, field).defaultPrevented).toBe(false);
    expect(press({ key: 'ArrowRight', ctrlKey: true, altKey: true }).defaultPrevented).toBe(false);
    expect(press({ key: 'ArrowRight' }).defaultPrevented).toBe(false);
    expect(press({ key: 'a', ctrlKey: true }).defaultPrevented).toBe(false);
    expect(press({ key: 'x', code: 'KeyX', ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false);
    const terminalInput = first(document, '.xterm-helper-textarea');
    expect(press({ key: 'ArrowRight', ctrlKey: true }, terminalInput).defaultPrevented).toBe(true);
  });

  test('on a Mac the Command key is the one', () => {
    fourCards();
    mocks.platformIsMac.mockReturnValue(true);
    expect(arrow('ArrowRight').defaultPrevented).toBe(false);
    expect(press({ key: 'ArrowRight', metaKey: true }).defaultPrevented).toBe(true);
    expect(lastFocus()).toBe('S2-0000');
  });

  test('a closed page hears nothing', () => {
    fourCards();
    ov.closeSessionOverview();
    expect(arrow('ArrowRight').defaultPrevented).toBe(false);
    ov.onOverviewKeydown(new KeyboardEvent('keydown', { key: 'ArrowRight', ctrlKey: true }));
    expect(mocks.setActiveSession).not.toHaveBeenCalled();
  });
});

describe('the brackets', () => {
  test('go through the cards in order, round the ends', () => {
    fourCards();
    /** The card a key leaves in focus, with the keyboard back on the page. */
    const from = (id: string, run: () => unknown): string | null | undefined => {
      instance(document.activeElement, HTMLElement).blur();
      app.activeSessionId = id;
      run();
      return lastFocus();
    };
    expect(from('S1-0000', () => bracket('BracketRight'))).toBe('S2-0000');
    expect(from('S1-0000', () => bracket('BracketLeft'))).toBe('S4-0000');
    expect(from('S4-0000', () => bracket('BracketRight'))).toBe('S1-0000');
    expect(from('unknown', () => bracket('BracketRight'))).toBe('S1-0000');
  });

  test('with no cards they go nowhere', () => {
    ov.openSessionOverview();
    expect(bracket('BracketRight').defaultPrevented).toBe(true);
    ov.cycleOverview(1);
    expect(mocks.setActiveSession).not.toHaveBeenCalled();
  });
});

describe('Esc', () => {
  test('puts a maximized card back, from the page', () => {
    fourCards();
    ov.toggleOverviewMaximize('S2-0000');
    const event = press({ key: 'Escape' });
    expect(event.defaultPrevented).toBe(true);
    expect(ov.overviewMaximizedId()).toBeNull();
  });

  test('is left to a terminal, a text field, an open menu, and to whatever is outside the page', () => {
    fourCards();
    ov.toggleOverviewMaximize('S2-0000');
    const outside = document.createElement('div');
    document.body.appendChild(outside);
    expect(press({ key: 'Escape' }, first(document, '.xterm-helper-textarea')).defaultPrevented).toBe(false);
    const field = document.createElement('input');
    document.body.appendChild(field);
    expect(press({ key: 'Escape' }, field).defaultPrevented).toBe(false);
    expect(press({ key: 'Escape' }, outside).defaultPrevented).toBe(false);
    mocks.openContextMenu.mockReturnValue({});
    expect(press({ key: 'Escape' }).defaultPrevented).toBe(false);
    mocks.openContextMenu.mockReturnValue(null);
    expect(press({ key: 'Escape' }, must(ov.ovState.cardsEl)).defaultPrevented).toBe(true);
    expect(ov.overviewMaximizedId()).toBeNull();
  });

  test('does nothing when nothing is maximized', () => {
    fourCards();
    expect(press({ key: 'Escape' }).defaultPrevented).toBe(false);
  });
});

describe("the page variables of the tests' worlds", () => {
  test("read and write the module's own variables", () => {
    const overviewPrefs = pageVariable('overviewPrefs');
    const overviewScope = pageVariable('overviewScope');
    const sessionOverviewReady = pageVariable('sessionOverviewReady');
    const overviewLifecycle = pageVariable('overviewLifecycle');
    expect(overviewPrefs.get()).toBeNull();
    expect(overviewScope.get()).toBeNull();
    expect(sessionOverviewReady.get()).toBe(false);
    expect(overviewLifecycle.get()).toBeNull();
    overviewScope.set({ projectId: 'p1' });
    expect(ov.overviewProjectScope()).toBe('p1');
    sessionOverviewReady.set(true);
    expect(ov.isSessionOverviewReady()).toBe(true);
    ov.ensureOverviewPrefs();
    expect(overviewPrefs.get()).not.toBeNull();
    overviewPrefs.set(null);
    expect(overviewPrefs.get()).toBeNull();
    overviewLifecycle.set({ isOpen: () => true, open: vi.fn(), close: vi.fn() });
    expect(ov.isSessionOverviewOpen()).toBe(true);
    ov.closeSessionOverview('x');
    overviewLifecycle.set(null);
  });
});
