// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's dock, drawn: a docked pane's buttons, Maximize on a pane, the keys that move between panes,
// a session that changes id, the listeners installed for the window's events, and what the dock does when its
// terminal or its pane is not there.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { demoSessions, installBrowserParts, mocks, resetOverviewModules, resetWorld } from '../../../../testing/overview-kit';
import { app, openSessions, sessionMap, setProjectWindowInfo, setSessionWindowInfo } from '../../app/shell/state';
import * as dock from './dock';
import * as ov from './overview';
import { first } from '../../../../testing/must';
import { menuRow } from '../../../../testing/overview-stand-ins';
import { partly } from '../../../../testing/stand-in';
import { showContextMenu } from '../../ui/context-menu';
import { popOutSession, sessionWindowsHere } from '../session-window/host';
import { wireProjects } from '../../app/wire/projects';
import { wireSessions } from '../../app/wire/sessions';
import { wireShell } from '../../app/wire/shell';

wireProjects();
wireSessions();
wireShell();

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};
const pane = (id: string): NonNullable<ReturnType<typeof dock.overviewDockPaneOf>> => {
  const found = dock.ovDock.panes.get(id);
  if (!found) throw new Error(`No pane for ${id}`);
  return found;
};
const press = (id: string, name: string): void => {
  pane(id).querySelector<HTMLElement>(`.tile-btn-${name}`)?.click();
};
/** Two sessions docked side by side, S3 among the cards. */
function sideBySide(): void {
  demoSessions(3);
  ov.openSessionOverview();
  dock.saveOverviewDock({ split: 'row', ratio: 0.3, a: { session: 'S1-0000' }, b: { split: 'row', ratio: 0.5, a: { session: 'S2-0000' }, b: { cards: true } } });
  ov.renderSessionOverview();
}
const key = (name: string, init: KeyboardEventInit = {}): KeyboardEvent => new KeyboardEvent('keydown', { key: name, ctrlKey: true, altKey: true, bubbles: true, cancelable: true, ...init });

beforeEach(() => {
  installBrowserParts();
  resetWorld();
  resetOverviewModules();
  mocks.splitKindItems.mockReturnValue([]);
});
afterEach(() => {
  ov.closeSessionOverview();
  resetOverviewModules();
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'api');
});

test('the button beside New session opens each session on screen in a window of its own, a filled page its one', () => {
  vi.mocked(sessionWindowsHere).mockReturnValue(true);
  sideBySide();
  for (const entry of openSessions.values()) Object.assign(entry, { closed: false });
  ov.renderSessionOverview();
  const all = document.querySelector<HTMLButtonElement>('.ov-pop-out-all');
  expect(all?.hidden).toBe(false);
  all?.click();
  const asked = (): string[] =>
    vi
      .mocked(popOutSession)
      .mock.calls.map(([id]) => id)
      .sort((a, b) => a.localeCompare(b));
  expect(asked()).toEqual(['S1-0000', 'S2-0000', 'S3-0000']);
  mocks.popOutSession.mockClear();
  press('S2-0000', 'max');
  document.querySelector<HTMLButtonElement>('.ov-pop-out-all')?.click();
  expect(asked()).toEqual(['S2-0000']);
  vi.mocked(sessionWindowsHere).mockReset();
});

describe('a docked pane', () => {
  test('Split starts a new session beside it, straight away when the session has no kinds to choose from', async () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    app.activeSessionId = 'S1-0000';
    press('S1-0000', 'split');
    await flush();
    expect(mocks.showContextMenu).not.toHaveBeenCalled();
    expect(mocks.splitSession).toHaveBeenCalledWith('S1-0000', expect.objectContaining({ direction: 'auto', scope: 'overview' }));
  });

  test('Split lists the kinds the session can start, each starting one beside the pane', async () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    app.activeSessionId = 'S1-0000';
    mocks.splitKindItems.mockImplementation((_session, start) => [{ label: 'Terminal', onClick: () => start('terminal') }]);
    press('S1-0000', 'split');
    const menu = vi.mocked(showContextMenu).mock.calls.at(-1)?.[0];
    expect(menu).toHaveLength(1);
    menuRow(menu, 0).onClick?.();
    await flush();
    expect(mocks.splitSession).toHaveBeenCalledWith('S1-0000', expect.objectContaining({ kind: 'terminal' }));
  });

  test('Maximize fills the page with the pane, and again puts it back; Remove from split undocks it', () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    app.activeSessionId = 'S1-0000';
    press('S1-0000', 'max');
    expect(dock.overviewDockZoomedId()).toBe('S1-0000');
    expect(ov.overviewMaximizedId()).toBe('S1-0000');
    press('S1-0000', 'max');
    expect(dock.overviewDockZoomedId()).toBeNull();
    press('S1-0000', 'remove');
    expect(dock.isOverviewDocked('S1-0000')).toBe(false);
  });

  test('removing the maximized pane from the split puts the page back', () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    dock.toggleOverviewDockZoom('S1-0000');
    expect(dock.undockFromOverview('S1-0000')).toBe(true);
    expect(dock.ovDock.zoomedId).toBeNull();
  });

  test('a docked session whose pane is not drawn yet has no pane', () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.saveOverviewDock({ split: 'row', ratio: 0.5, a: { session: 'S2-0000' }, b: { cards: true } });
    expect(dock.overviewDockPaneOf('S2-0000')).toBeNull();
  });

  test("⋯ and a right click on its header show the session's menu", () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    app.activeSessionId = 'S1-0000';
    press('S1-0000', 'more');
    expect(mocks.showContextMenu).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ label: 'Remove from split' })]), expect.anything());
    pane('S1-0000')
      .querySelector('.tile-pane-header')
      ?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 6 }));
    expect(mocks.showContextMenu).toHaveBeenLastCalledWith(expect.any(Array), { x: 5, y: 6 });
  });

  test("the menu of a docked session that the lists no longer hold is the one of its terminal's session", () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    sessionMap().delete('S1-0000');
    press('S1-0000', 'more');
    expect(mocks.showContextMenu).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ label: 'Remove from split' })]), expect.anything());
  });

  test('a press in it makes its session the one in focus, and the pane is the same one while it stays docked', () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    dock.dockInOverview('S2-0000');
    mocks.setActiveSession.mockClear();
    pane('S1-0000')
      .querySelector('.tile-pane-body')
      ?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    expect(mocks.setActiveSession).toHaveBeenCalledWith('S1-0000');
    const same = pane('S1-0000');
    ov.renderSessionOverview();
    expect(pane('S1-0000')).toBe(same);
    expect(dock.overviewDockLeaf('S1-0000')).toBe(same);
    expect(dock.overviewDockLeaf('cards')).toBe(dock.ovDock.cardsLeaf);
  });

  test('its dot and name follow the session on a timer, which stops with the last pane', () => {
    vi.useFakeTimers();
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    expect(dock.ovDock.timer).not.toBe(0);
    app.activePtyIds.delete('S1-0000');
    vi.advanceTimersByTime(2000);
    expect(pane('S1-0000').querySelector('.tile-pane-dot')?.classList.contains('stopped')).toBe(true);
    dock.undockFromOverview('S1-0000');
    expect(dock.ovDock.timer).toBe(0);
  });

  test('a terminal taken out of its pane (the session closed) draws the page again', async () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S2-0000');
    ov.ovState.frame = 0;
    openSessions.get('S2-0000')?.element.remove();
    await flush();
    expect(ov.ovState.frame).not.toBe(0);
  });

  test('anything else that leaves a pane (a text, a note) is no reason to draw the page again', async () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S2-0000');
    const body = first(pane('S2-0000'), '.tile-pane-body');
    ov.ovState.frame = 0;
    const note = document.createElement('span');
    body.append(note, document.createTextNode('x'));
    await flush();
    note.remove();
    body.lastChild?.remove();
    await flush();
    expect(ov.ovState.frame).toBe(0);
  });
});

describe('Maximize', () => {
  test('a docked pane is maximized, taking a maximized card back first; a session that is not docked is not its to maximize', () => {
    demoSessions(3);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    expect(dock.toggleOverviewDockZoom('S3-0000')).toBe(false);
    ov.toggleOverviewMaximize('S3-0000');
    expect(ov.overviewMaximizedId()).toBe('S3-0000');
    expect(dock.toggleOverviewDockZoom('S1-0000')).toBe(true);
    expect(ov.ovState.maximized).toBeNull();
    expect(dock.overviewDockZoomedId()).toBe('S1-0000');
    dock.paintOverviewDock();
    expect(dock.overviewDockZoomedId()).toBe('S1-0000');
    ov.toggleOverviewMaximize('S3-0000');
    expect(dock.overviewDockZoomedId()).toBeNull();
  });

  test('with no page open there is nothing to maximize', () => {
    expect(dock.toggleOverviewDockZoom('S1-0000')).toBe(false);
    expect(dock.overviewDockZoomedId()).toBeNull();
    expect(() => dock.paintOverviewDock()).not.toThrow();
    expect(() => dock.drawOverviewDock()).not.toThrow();
  });
});

describe('the keys', () => {
  test('Ctrl+Alt+an arrow moves to the pane next to the one in focus, and takes Maximize off', () => {
    sideBySide();
    app.activeSessionId = 'S2-0000';
    dock.toggleOverviewDockZoom('S2-0000');
    const event = key('ArrowLeft');
    document.body.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(dock.overviewDockZoomedId()).toBeNull();
    expect(mocks.setActiveSession).toHaveBeenLastCalledWith('S1-0000');
  });

  test('a key from inside a pane starts from that pane, and one that leads to the cards or nowhere changes nothing', () => {
    sideBySide();
    mocks.setActiveSession.mockClear();
    pane('S2-0000').querySelector('.tile-pane-body')?.dispatchEvent(key('ArrowLeft'));
    expect(mocks.setActiveSession).toHaveBeenLastCalledWith('S1-0000');
    mocks.setActiveSession.mockClear();
    pane('S2-0000').querySelector('.tile-pane-body')?.dispatchEvent(key('ArrowRight'));
    pane('S1-0000').querySelector('.tile-pane-body')?.dispatchEvent(key('ArrowUp'));
    expect(mocks.setActiveSession).not.toHaveBeenCalled();
  });

  test('other keys, keys from outside the panes and keys with no page are left alone', () => {
    sideBySide();
    const plain = key('ArrowLeft', { ctrlKey: false });
    document.body.dispatchEvent(plain);
    const outside = key('ArrowLeft');
    app.activeSessionId = 'S3-0000';
    document.body.dispatchEvent(outside);
    const cards = key('ArrowLeft');
    ov.ovState.cardsEl?.dispatchEvent(cards);
    expect([plain.defaultPrevented, outside.defaultPrevented, cards.defaultPrevented]).toEqual([false, false, false]);
    ov.closeSessionOverview();
    const closed = key('ArrowLeft');
    document.body.dispatchEvent(closed);
    expect(closed.defaultPrevented).toBe(false);
    dock.onOverviewDockKeydown(key('ArrowLeft'));
  });
});

describe('mounting', () => {
  test('mounted again without closing, it takes the keys over from the first time', () => {
    const body = document.createElement('div');
    const cards = document.createElement('div');
    dock.mountOverviewDock(body, cards);
    dock.mountOverviewDock(body, cards);
    expect(dock.ovDock.cardsLeaf?.contains(cards)).toBe(true);
    dock.unmountOverviewDock();
    expect(dock.ovDock.mount).toBeNull();
  });

  test('a docked session whose terminal is not there yet gets an empty pane, and one already in its pane is left', () => {
    demoSessions(2);
    ov.openSessionOverview();
    ov.overviewAdopt('Z9-0000');
    dock.saveOverviewDock({ split: 'row', ratio: 0.5, a: { session: 'Z9-0000' }, b: { cards: true } });
    ov.renderSessionOverview();
    expect(dock.ovDock.panes.has('Z9-0000')).toBe(true);
    expect(pane('Z9-0000').querySelector('.terminal-container')).toBeNull();
    dock.fillOverviewDockPane('nope');
    dock.dockInOverview('S1-0000');
    const terminal = openSessions.get('S1-0000')?.element;
    dock.fillOverviewDockPane('S1-0000');
    expect(terminal?.closest('.ov-dock-pane')).toBe(pane('S1-0000'));
    dock.releaseOverviewDockPane('nope');
  });

  test('a ratio dragged is saved with the dock, and none is saved when nothing is docked', () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.saveOverviewDockRatio([], 0.4);
    expect(dock.overviewDock()).toBeNull();
    dock.dockInOverview('S1-0000');
    dock.saveOverviewDockRatio([], 0.4);
    expect(dock.overviewDock()).toMatchObject({ ratio: 0.4 });
    expect(dock.ovDock.tree).toMatchObject({ ratio: 0.4 });
    dock.saveOverviewDockRatio([], Number.NaN);
    expect(dock.overviewDock()).toMatchObject({ ratio: 0.4 });
  });
});

describe('a session that changes id', () => {
  test('the dock and the pane follow it, and the page is drawn again once the shell has moved it', () => {
    vi.useFakeTimers();
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    dock.toggleOverviewDockZoom('S1-0000');
    const before = pane('S1-0000');
    dock.rekeyOverviewDock('S1-0000', 'S1-real');
    expect(dock.isOverviewDocked('S1-real')).toBe(true);
    expect(dock.ovDock.panes.get('S1-real')).toBe(before);
    expect(before.dataset.sessionId).toBe('S1-real');
    expect(dock.ovDock.zoomedId).toBe('S1-real');
    ov.ovState.frame = 0;
    vi.advanceTimersByTime(0);
    expect(ov.ovState.frame).not.toBe(0);
  });

  test('an id that is no id, the same id or a session not docked changes nothing', () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    const saved = JSON.stringify(dock.overviewDock());
    dock.rekeyOverviewDock('S1-0000', '');
    dock.rekeyOverviewDock('S1-0000', 'S1-0000');
    dock.rekeyOverviewDock('S2-0000', 'S2-real');
    expect(JSON.stringify(dock.overviewDock())).toBe(saved);
  });

  test('a pane that is not drawn, or whose new id is taken, keeps its place; with no page open nothing is redrawn', () => {
    vi.useFakeTimers();
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    dock.ovDock.panes.set('S1-taken', pane('S1-0000'));
    dock.rekeyOverviewDock('S1-0000', 'S1-taken');
    expect(dock.ovDock.panes.has('S1-0000')).toBe(true);
    dock.ovDock.panes.delete('S1-taken');
    dock.ovDock.panes.delete('S1-0000');
    dock.saveOverviewDock({ split: 'row', ratio: 0.5, a: { session: 'S2-0000' }, b: { cards: true } });
    dock.rekeyOverviewDock('S2-0000', 'S2-real');
    ov.closeSessionOverview();
    dock.saveOverviewDock({ split: 'row', ratio: 0.5, a: { session: 'S2-real' }, b: { cards: true } });
    dock.rekeyOverviewDock('S2-real', 'S2-other');
    vi.advanceTimersByTime(0);
    expect(dock.isOverviewDocked('S2-other')).toBe(true);
  });
});

describe("the window's events", () => {
  /** What the dock registered for each of the window's events. */
  interface Heard {
    onSessionDetected: (tempId: string, realId: string) => void;
    onSessionForked: (oldId: string, newId: string) => void;
    onCliBusyState: (sessionId: string, busy: boolean) => void;
  }
  function installApi(): Heard {
    const heard: Heard = { onSessionDetected: () => undefined, onSessionForked: () => undefined, onCliBusyState: () => undefined };
    window.api = partly<typeof window.api>({
      onSessionDetected: (callback) => {
        heard.onSessionDetected = callback;
        return () => undefined;
      },
      onSessionForked: (callback) => {
        heard.onSessionForked = callback;
        return () => undefined;
      },
      onCliBusyState: (callback) => {
        heard.onCliBusyState = callback;
        return () => undefined;
      },
    });
    dock.installOverviewDock();
    return heard;
  }

  test('a session detected under a new id, or forked, is re-keyed in the dock', () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    dock.dockInOverview('S2-0000');
    const events = installApi();
    events.onSessionDetected('S1-0000', 'S1-real');
    events.onSessionForked('S2-0000', 'S2-fork');
    expect([dock.isOverviewDocked('S1-real'), dock.isOverviewDocked('S2-fork')]).toEqual([true, true]);
  });

  test("a docked session's busy state repaints its pane, and another session's does not", () => {
    vi.useFakeTimers();
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    const events = installApi();
    app.activePtyIds.delete('S1-0000');
    events.onCliBusyState('S2-0000', true);
    vi.advanceTimersByTime(0);
    expect(pane('S1-0000').querySelector('.tile-pane-dot')?.classList.contains('stopped')).toBe(false);
    events.onCliBusyState('S1-0000', true);
    vi.advanceTimersByTime(0);
    expect(pane('S1-0000').querySelector('.tile-pane-dot')?.classList.contains('stopped')).toBe(true);
  });

  test('in a project window or a session window the events are ignored, and the listeners are not even installed', () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    const events = installApi();
    setProjectWindowInfo({ projectId: 'p1' });
    events.onSessionDetected('S1-0000', 'S1-real');
    events.onSessionForked('S1-0000', 'S1-fork');
    events.onCliBusyState('S1-0000', true);
    expect(dock.isOverviewDocked('S1-0000')).toBe(true);
    const spy = vi.fn();
    window.api = partly<typeof window.api>({ onSessionDetected: spy });
    dock.installOverviewDock();
    expect(spy).not.toHaveBeenCalled();
    setProjectWindowInfo(null);
    setSessionWindowInfo({ sessionId: 'S1' });
    dock.installOverviewDock();
    expect(spy).not.toHaveBeenCalled();
  });

  test("the address of a project window or a session window says so before the window's own state does", () => {
    const spy = vi.fn();
    window.api = partly<typeof window.api>({ onSessionDetected: spy });
    for (const query of ['?projectWindow=p1', '?sessionWindow=s1']) {
      window.history.pushState({}, '', `/${query}`);
      dock.installOverviewDock();
    }
    window.history.pushState({}, '', '/');
    expect(spy).not.toHaveBeenCalled();
    vi.stubGlobal('location', undefined);
    dock.installOverviewDock();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  test('a window without the events, or without a window, installs nothing', () => {
    expect(() => dock.installOverviewDock()).not.toThrow();
    window.api = partly<typeof window.api>({});
    expect(() => dock.installOverviewDock()).not.toThrow();
    vi.stubGlobal('window', undefined);
    expect(() => dock.installOverviewDock()).not.toThrow();
  });
});
