// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's dock: a card's Split puts its session beside the cards, in a tile layout saved with the page's
// choices (the page's own, or a project's in its Cards); Remove from split puts it back; a docked pane's own splits
// start a new session beside it; and the menus that offer all that.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { demoSessions, installBrowserParts, makeSession, mocks, resetOverviewModules, resetWorld } from '../../../../testing/overview-kit';
import { must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { app, openSessions } from '../../app/shell/state';
import { splitSession } from '../split/session-split';
import * as dock from './dock';
import * as ov from './overview';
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
const savedPrefs = (key = 'overview.prefs.v1'): { dock?: unknown } => JSON.parse(localStorage.getItem(key) ?? '{}') as { dock?: unknown };
const cardIds = (): (string | undefined)[] => [...document.querySelectorAll<HTMLElement>('.ov-cards .ov-card')].map((card) => card.dataset.sessionId);
/** A dock tree with `id` beside the cards. */
const docked = (id: string): { split: 'row'; ratio: number; a: { session: string }; b: { cards: true } } => ({ split: 'row', ratio: 0.5, a: { session: id }, b: { cards: true } });
/** The `place` the last split was given: what puts the session it started in the dock. */
const lastPlace = (): ((newId: string) => void) => must(must(vi.mocked(splitSession).mock.calls.at(-1))[1]?.place, 'the place of the last split');
const paneIds = (): string[] => [...dock.ovDock.panes.keys()];

beforeEach(() => {
  installBrowserParts();
  resetWorld();
  resetOverviewModules();
  mocks.splitKindItems.mockImplementation((_session, start) => [{ label: 'Like this one', onClick: () => start('same') }]);
});
afterEach(() => {
  ov.closeSessionOverview();
  resetOverviewModules();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('what is docked', () => {
  test('nothing at first, and only a non-empty string is a session id', () => {
    expect(dock.overviewDockValue()).toBeNull();
    expect(dock.overviewDock()).toBeNull();
    expect(dock.isOverviewDocked('S1-0000')).toBe(false);
    expect(dock.isOverviewDocked(null)).toBe(false);
    expect([dock.isOverviewDockId(''), dock.isOverviewDockId(4), dock.isOverviewDockId('S1')]).toEqual([false, false, true]);
  });

  test("a project's Cards keep one dock per project", () => {
    demoSessions(3);
    ov.openSessionOverview({ projectId: 'p1' });
    expect(dock.overviewDockValue()).toBeNull();
    expect(dock.saveOverviewDock(docked('S1-0000'))).toEqual(docked('S1-0000'));
    expect(savedPrefs('overview.prefs.project.v1').dock).toEqual({ projects: { p1: docked('S1-0000') } });
    expect(dock.isOverviewDocked('S1-0000')).toBe(true);
    expect(dock.saveOverviewDock(docked('S3-0000'))).toEqual(docked('S3-0000'));
    expect(dock.overviewDockValue()).toEqual(docked('S3-0000'));
    // The same dock saved again changes nothing; none removes the project's.
    dock.saveOverviewDock(docked('S3-0000'));
    expect(dock.saveOverviewDock(null)).toBeNull();
    expect(savedPrefs('overview.prefs.project.v1').dock).toBeNull();
    dock.saveOverviewDock(docked('S3-0000'));
    ov.ensureOverviewPrefs().dock = { projects: { p2: docked('S2-0000') } };
    expect(dock.overviewDockValue()).toBeNull();
    dock.saveOverviewDock(docked('S1-0000'));
    expect(ov.ensureOverviewPrefs().dock).toEqual({ projects: { p2: docked('S2-0000'), p1: docked('S1-0000') } });
  });

  test('a dock that is no tree is no dock', () => {
    demoSessions(1);
    ov.openSessionOverview({ projectId: 'p1' });
    ov.ensureOverviewPrefs().dock = 'junk';
    expect(dock.overviewDockValue()).toBeNull();
    dock.saveOverviewDock(docked('S1-0000'));
    expect(dock.overviewDockValue()).toEqual(docked('S1-0000'));
    ov.ensureOverviewPrefs().dock = { projects: 7 };
    expect(dock.overviewDockValue()).toBeNull();
    dock.saveOverviewDock(docked('S1-0000'));
    expect(dock.overviewDockValue()).toEqual(docked('S1-0000'));
  });
});

describe('Split on a card', () => {
  test('puts the session beside the cards, in focus, with its terminal in a pane', () => {
    demoSessions(3);
    ov.openSessionOverview();
    expect(dock.dockInOverview('S2-0000')).toBe(true);
    expect(dock.isOverviewDocked('S2-0000')).toBe(true);
    expect(paneIds()).toEqual(['S2-0000']);
    expect(cardIds()).toEqual(['S1-0000', 'S3-0000']);
    const terminal = openSessions.get('S2-0000')?.element;
    expect(terminal?.closest('.ov-dock-pane')).toBe(dock.ovDock.panes.get('S2-0000'));
    expect(terminal?.classList.contains('tile-mode')).toBe(true);
    expect(mocks.setActiveSession).toHaveBeenCalledWith('S2-0000');
    expect(savedPrefs().dock).toMatchObject({ a: { session: 'S2-0000' }, b: { cards: true } });
    expect(dock.overviewDockPaneOf('S2-0000')).toBe(dock.ovDock.panes.get('S2-0000'));
    expect(dock.overviewDockPaneOf('S1-0000')).toBeNull();
  });

  test('refuses an id that is not an open session, or is docked already', () => {
    demoSessions(2);
    ov.openSessionOverview();
    expect(dock.dockInOverview('nope')).toBe(false);
    expect(dock.dockInOverview(null)).toBe(false);
    expect(dock.dockInOverview('S1-0000')).toBe(true);
    expect(dock.dockInOverview('S1-0000')).toBe(false);
  });

  test('a second session docks beside the cards too, and the header counts both', () => {
    demoSessions(3);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    dock.dockInOverview('S2-0000');
    expect(paneIds().sort((a, b) => a.localeCompare(b))).toEqual(['S1-0000', 'S2-0000']);
    expect(document.querySelector('.ov-count')?.textContent).toBe('3 sessions · 3 running');
  });

  test('Remove from split puts the session back among the cards, in focus', () => {
    demoSessions(3);
    ov.openSessionOverview();
    dock.dockInOverview('S2-0000');
    expect(dock.undockFromOverview('S1-0000')).toBe(false);
    expect(dock.undockFromOverview('S2-0000')).toBe(true);
    expect(paneIds()).toEqual([]);
    expect(cardIds()).toContain('S2-0000');
    expect(savedPrefs().dock).toBeNull();
    expect(openSessions.get('S2-0000')?.element.closest('.ov-card')).not.toBeNull();
  });

  test('closing the page sends the docked terminals back to #terminals', () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S2-0000');
    ov.closeSessionOverview();
    expect(openSessions.get('S2-0000')?.element.parentElement?.id).toBe('terminals');
    expect(paneIds()).toEqual([]);
    expect(dock.overviewDockZoomedId()).toBeNull();
  });

  test('a session that stops being open leaves the dock at the next render, one resuming for the page stays', () => {
    demoSessions(3);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    dock.dockInOverview('S2-0000');
    openSessions.delete('S1-0000');
    ov.overviewAdopt('S3-0000');
    dock.saveOverviewDock({ split: 'row', ratio: 0.5, a: { session: 'S2-0000' }, b: { split: 'row', ratio: 0.5, a: { session: 'S3-0000' }, b: { cards: true } } });
    expect(dock.pruneOverviewDock().sort((a, b) => a.localeCompare(b))).toEqual(['S2-0000', 'S3-0000']);
    dock.saveOverviewDock(docked('S1-0000'));
    expect(dock.pruneOverviewDock()).toEqual([]);
  });
});

describe("a docked pane's splits", () => {
  test('a new session starts beside the pane, in the dock and in focus', async () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    dock.splitOverviewDockPane('S1-0000', 'right', 'same');
    await flush();
    expect(mocks.splitSession).toHaveBeenCalledWith('S1-0000', expect.objectContaining({ direction: 'right', scope: 'overview', kind: 'same' }));
    const place = lastPlace();
    openSessions.set('N1', must(openSessions.get('S2-0000')));
    app.activePtyIds.add('N1');
    place('N1');
    expect(dock.isOverviewDocked('N1')).toBe(true);
    expect(mocks.setActiveSession).toHaveBeenLastCalledWith('N1');
    // Not twice, and not an id that is no id.
    place('N1');
    place(unchecked<string>(5));
    expect(paneIds().sort((a, b) => a.localeCompare(b))).toEqual(['N1', 'S1-0000']);
  });

  test('if the pane left meanwhile the new session docks beside the cards instead', () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.placeInOverviewDock('gone')('S2-0000');
    expect(paneIds()).toEqual(['S2-0000']);
  });

  test('the default direction is automatic, and a failing split is only logged', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    demoSessions(1);
    ov.openSessionOverview();
    mocks.splitSession.mockRejectedValueOnce(new Error('no'));
    dock.splitOverviewDockPane('S1-0000');
    await flush();
    await flush();
    expect(mocks.splitSession).toHaveBeenCalledWith('S1-0000', expect.objectContaining({ direction: 'auto', kind: null }));
    expect(warn).toHaveBeenCalledWith('[tiles] Split failed:', expect.any(Error));
  });
});

describe('the menus', () => {
  test('a docked session has Remove from split, an undocked one nothing', () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    expect(dock.overviewDockMenuItems(makeSession(1))).toEqual([]);
    expect(dock.overviewDockMenuItems(undefined)).toEqual([]);
    const items = dock.overviewDockMenuItems(makeSession(0));
    expect(items.map((item) => item.label)).toEqual(['Remove from split']);
    items[0]?.onClick?.();
    expect(dock.isOverviewDocked('S1-0000')).toBe(false);
  });

  test('a card offers Split, which docks it, and a New split session submenu that starts a docked one', async () => {
    demoSessions(2);
    ov.openSessionOverview();
    const items = dock.overviewSplitMenuItems(makeSession(1));
    expect(items.map((item) => item.label)).toEqual(['Split', 'New split session', undefined]);
    items[0]?.onClick?.();
    expect(dock.isOverviewDocked('S2-0000')).toBe(true);
    const fresh = dock.overviewSplitMenuItems(makeSession(0));
    must(fresh[1]?.submenu?.[0]).onClick?.();
    await flush();
    expect(mocks.splitSession).toHaveBeenCalledWith('S1-0000', expect.objectContaining({ scope: 'overview', kind: 'same' }));
    openSessions.set('N2', must(openSessions.get('S1-0000')));
    lastPlace()('N2');
    expect(dock.isOverviewDocked('N2')).toBe(true);
  });

  test('a docked pane offers Split, Split right and Split down, each starting a session beside it', async () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S1-0000');
    const items = dock.overviewSplitMenuItems(makeSession(0));
    expect(items.map((item) => item.label)).toEqual(['Split', 'Split right', 'Split down', undefined]);
    for (const [i, direction] of (['auto', 'right', 'down'] as const).entries()) {
      must(items[i]?.submenu?.[0]).onClick?.();
      await flush();
      expect(mocks.splitSession).toHaveBeenLastCalledWith('S1-0000', expect.objectContaining({ direction }));
    }
  });

  test('a closed, archived or unknown session has no splits', () => {
    demoSessions(1);
    ov.openSessionOverview();
    expect(dock.overviewSplitMenuItems(makeSession(5))).toEqual([]);
    expect(dock.overviewSplitMenuItems(makeSession(0, { archived: true }))).toEqual([]);
    expect(dock.overviewSplitMenuItems(null)).toEqual([]);
  });
});
