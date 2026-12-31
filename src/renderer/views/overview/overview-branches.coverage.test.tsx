// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview page's less usual paths: a page that is asked to draw or close when it is not there, sessions
// the app does not fully know, a re-keyed card whose neighbours changed, "+ N older" cards, and a key that leads to
// nothing.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { demoSessions, installBrowserParts, makeSession, mocks, openTerminal, resetOverviewModules, resetWorld } from '../../../../testing/overview-kit';
import { app, openSessions, pendingSessions, sessionMap } from '../../app/shell/state';
import { gridCards } from '../grid/grid-view';
import * as dock from './dock';
import * as ov from './overview';
import { headerActions } from './overview-data';
import { callsOf, first, must } from '../../../../testing/must';
import { mutation, overviewEntry } from '../../../../testing/overview-stand-ins';
import type { OverviewEntry } from '../../../../testing/overview-stand-ins';
import { partly, unchecked } from '../../../../testing/stand-in';
import { wrapShowSession } from '../../terminal/terminal-manager';
import type { PendingSession } from '../../app/shell/state';
import { wireSessions } from '../../app/wire/sessions';
import { wireShell } from '../../app/wire/shell';

wireSessions();
wireShell();

const cardIds = (): string[] => [...document.querySelectorAll<HTMLElement>('#session-overview .ov-card')].map((card) => card.dataset.sessionId ?? '');
const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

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

describe('a page that is not there', () => {
  test('is not drawn, has no header to count in, and closing it again is harmless', () => {
    demoSessions(1);
    ov.renderSessionOverview();
    ov.drawOverviewHeader({ total: 1, running: 1 }, false);
    expect(document.getElementById('session-overview')).toBeNull();
    expect(() => ov.unmountSessionOverview()).not.toThrow();
    ov.refreshSessionOverview();
    expect(ov.overviewLastResults()).toBeNull();
  });

  test('draws without watching the terminals when its observer is gone', () => {
    demoSessions(2);
    ov.openSessionOverview();
    ov.ovState.terminalsObserver?.disconnect();
    ov.ovState.terminalsObserver = null;
    ov.renderSessionOverview();
    expect(cardIds()).toHaveLength(2);
  });

  test('closed with no timer left, or a group without its header, it still closes', () => {
    demoSessions(2);
    ov.setOverviewPrefs({ group: { by: 'folder' } });
    ov.openSessionOverview();
    clearInterval(ov.ovState.timer ?? undefined);
    ov.ovState.timer = null;
    ov.ovState.groupEls.get('/demo/alpha')?.querySelector('.ov-group-header')?.remove();
    ov.closeSessionOverview();
    expect(ov.isSessionOverviewOpen()).toBe(false);
  });

  test('a group that left the page without its header is forgotten all the same', () => {
    demoSessions(1);
    ov.openSessionOverview();
    ov.ovState.groupEls.set('lost', document.createElement('div'));
    ov.renderSessionOverview();
    expect(ov.ovState.groupEls.has('lost')).toBe(false);
  });

  test('a card that left with something else in it takes that away too', () => {
    demoSessions(2);
    ov.openSessionOverview();
    const card = first(document, '#session-overview .ov-card[data-session-id="S2-0000"]');
    card.appendChild(document.createElement('span'));
    openSessions.get('S2-0000')?.element.remove();
    openSessions.delete('S2-0000');
    ov.renderSessionOverview();
    expect(card.isConnected).toBe(false);
  });

  test('a maximized card whose session closed is no longer maximized', () => {
    demoSessions(2);
    ov.openSessionOverview();
    ov.toggleOverviewMaximize('S2-0000');
    expect(ov.overviewMaximizedId()).toBe('S2-0000');
    openSessions.delete('S2-0000');
    ov.renderSessionOverview();
    expect(ov.overviewMaximizedId()).toBeNull();
  });

  test('an entry maximized that no card holds is put back at the next draw', () => {
    demoSessions(1);
    ov.openSessionOverview();
    ov.ovState.maximized = overviewEntry({ session: makeSession(5), element: document.createElement('div') });
    ov.renderSessionOverview();
    expect(ov.ovState.maximized).toBeNull();
  });

  test('a project page without the viewer element still opens', () => {
    demoSessions(1);
    document.getElementById('jsonl-viewer')?.remove();
    ov.openSessionOverview({ projectId: 'p1' });
    expect(ov.isSessionOverviewOpen()).toBe(true);
  });
});

describe('releasing a card', () => {
  test('one that is not a real element (a stand-in with no children) is taken away all the same', () => {
    demoSessions(1);
    ov.openSessionOverview();
    const entry = must(openSessions.get('S1-0000'));
    const card = document.createElement('div');
    card.dataset.sessionId = 'S1-0000';
    Object.defineProperty(card, 'children', { value: undefined });
    const remove = vi.spyOn(card, 'remove');
    ov.releaseOverviewCard(entry, card);
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

describe('a page without the panel', () => {
  test('keeps no search for its scopes, and leaves nothing out', async () => {
    const panel = await import('./panel');
    vi.spyOn(panel, 'overviewPanel').mockReturnValue(partly<ReturnType<typeof panel.overviewPanel>>({}));
    demoSessions(2);
    ov.setOverviewScope({ projectId: 'p1' });
    ov.setOverviewScope({ projectId: 'p2' });
    ov.setOverviewScope(null);
    expect(ov.ovScopes.key).toBe('all');
    expect(ov.overviewContext({ resort: false }).leftOut).toEqual(new Set());
    ov.openSessionOverview();
    expect(cardIds()).toHaveLength(2);
    expect(document.querySelector<HTMLElement>('.ov-new-btn')?.hidden).toBe(true);
  });
});

describe('what the observers hear', () => {
  test('terminals that are no terminal containers, or cards that are not cards, are no news', async () => {
    demoSessions(1);
    ov.openSessionOverview();
    ov.ovState.frame = 0;
    document.getElementById('terminals')?.appendChild(document.createElement('div'));
    await flush();
    expect(ov.ovState.frame).toBe(0);
    const list = first(document, '#session-overview .ov-group-cards');
    list.appendChild(document.createElement('span')).remove();
    await flush();
    expect(ov.ovState.frame).toBe(0);
    const entry = overviewEntry({ session: partly<OverviewEntry['session']>({}), element: document.createElement('div') });
    openSessions.set('anon', entry);
    expect(ov.noteNewTerminals([mutation([entry.element])])).toBe(false);
    entry.element.className = 'terminal-container';
    expect(ov.noteNewTerminals([mutation([entry.element])])).toBe(true);
    expect(ov.ovState.newIds.size).toBe(0);
    pendingSessions.set('S9', partly<PendingSession>({}));
    expect(ov.ovState.bornHere.has(entry)).toBe(true);
  });
});

describe('sessions the app does not fully know', () => {
  test('one known by its terminal only opens normally; an id nobody knows opens with no project', () => {
    const session = makeSession(0);
    openTerminal(session);
    sessionMap().delete(session.sessionId);
    app.cachedAllProjects = [];
    ov.openSessionOverview();
    ov.openSessionNormally('S1-0000');
    expect(mocks.helpers.rememberProjectSession).toHaveBeenCalledWith('p1', 'S1-0000');
    ov.openSessionOverview();
    ov.openSessionNormally('nobody');
    expect(mocks.showSession).toHaveBeenCalledWith('nobody');
  });

  test('a session with no folder is "No folder", with nothing on its card\'s title', () => {
    openTerminal(makeSession(0, { projectPath: undefined }));
    app.cachedAllProjects = [];
    ov.openSessionOverview();
    const card = first(document, '#session-overview .ov-card');
    expect(card.querySelector('.ov-chip-folder')?.textContent).toBe('No folder');
    expect(card.querySelector<HTMLElement>('.ov-chip-folder')?.title).toBe('');
  });

  test('a folder with nothing to say for itself is labelled by its path', () => {
    expect(ov.overviewFolderLabel('/')).toBe('/');
  });

  test('a session is dated by its `modified` when the app gave it no time', () => {
    demoSessions(1);
    sessionMap().set('S1-0000', makeSession(0, { modified: '1970-01-01T00:00:00.000Z' }));
    app.cachedAllProjects = [{ projectPath: '/demo/alpha', sessions: [makeSession(0, { modified: '1970-01-01T00:00:00.000Z' })] }];
    ov.openSessionOverview();
    expect(document.querySelector('.grid-card-footer')?.children[1]?.textContent).not.toBe('');
  });
});

describe('a card that changes id', () => {
  function rekey(): HTMLElement {
    const [session] = demoSessions(1);
    ov.openSessionOverview();
    const card = first(document, '#session-overview .ov-card');
    const entry = must(openSessions.get('S1-0000'));
    openSessions.delete('S1-0000');
    openSessions.set('S1-new', entry);
    entry.session = { ...session, sessionId: 'S1-new' };
    app.cachedAllProjects = [];
    return card;
  }

  test('leaves a card another session now holds under the old id alone', () => {
    const card = rekey();
    const other = document.createElement('div');
    gridCards().set('S1-0000', other);
    ov.renderSessionOverview();
    expect(card.dataset.sessionId).toBe('S1-new');
    expect(gridCards().get('S1-0000')).toBe(other);
  });

  test('a card with no improver has none to follow', () => {
    mocks.promptImproverMade.mockReturnValue(false);
    const card = rekey();
    ov.renderSessionOverview();
    expect(card.dataset.sessionId).toBe('S1-new');
    expect(card.querySelector('.grid-card-improve-btn')).toBeNull();
  });
});

describe('"+ N older"', () => {
  test('a group that holds closed sessions back ends with a card for them, and a click shows them', () => {
    app.visibleSessionCount = 1;
    demoSessions(4, (i) => (i === 0 ? 'running' : 'closed'));
    ov.setOverviewPrefs({ includeClosed: true });
    ov.openSessionOverview();
    const older = document.querySelector<HTMLElement>('#session-overview .ov-older-card');
    expect(older?.textContent).toBe('+ 2 older');
    expect(document.querySelector('.ov-count')?.textContent).toBe('4 sessions · 1 running');
    expect(ov.ovState.order).toEqual(['S1-0000', 'S2-0000']);
    // Popping out what the page shows takes the live cards, not the "+ N older" one.
    headerActions.onPopOut();
    expect(callsOf(mocks.popOutSession)).toEqual([['S1-0000']]);
    older?.click();
    expect(document.querySelector('#session-overview .ov-older-card')).toBeNull();
    expect(document.querySelectorAll('#session-overview .ov-card.closed')).toHaveLength(3);
  });

  test('a folded group of them, on a page that is not paged, shows its header only', () => {
    demoSessions(3);
    ov.setOverviewPrefs({ group: { by: 'folder', collapsed: ['/demo/alpha'] }, layout: { mode: 'grid-down' } });
    ov.openSessionOverview();
    expect(ov.ovState.layout?.shown.filter((shown) => shown.collapsed)).toHaveLength(1);
    expect(cardIds()).toEqual(['S2-0000', 'S3-0000']);
  });
});

describe('the chips and the sizes of choices the page was not made for', () => {
  test('a choice no list offers is shown as it is', () => {
    demoSessions(1);
    ov.openSessionOverview();
    const filters = ov.ensureOverviewPrefs().filters;
    Reflect.set(filters, 'status', 'bogus');
    Reflect.set(filters, 'clis', ['martian']);
    ov.renderSessionOverview();
    expect([...document.querySelectorAll('.ov-filter-chip')].map((chip) => chip.firstChild?.textContent)).toEqual(['bogus', 'martian']);
  });

  test('a grouped page with nothing on it still has a size', () => {
    ov.setOverviewPrefs({ group: { by: 'folder' } });
    ov.openSessionOverview();
    expect(ov.ovState.layout?.shown).toEqual([]);
    expect(ov.ovState.cardsEl?.style.getPropertyValue('--ov-cards')).toBe('');
  });
});

describe('the chip of the agent filter', () => {
  const agentChip = (): HTMLElement => must(document.querySelector<HTMLElement>('.ov-filter-chip'), 'chip');

  test('is named after the agent of its sessions, and taking it off shows them all', () => {
    const sessions = demoSessions(2);
    Object.assign(must(sessions[0], 'session'), { agentId: 'a1', agentName: 'Reviewer' });
    ov.setOverviewPrefs({ filters: { agent: 'a1' } });
    ov.openSessionOverview();
    expect(agentChip().firstChild?.textContent).toBe('Reviewer');
    expect(cardIds()).toEqual(['S1-0000']);
    must(agentChip().querySelector('button'), 'clear').click();
    expect(ov.ensureOverviewPrefs().filters.agent ?? '').toBe('');
    expect(cardIds()).toHaveLength(2);
  });

  test('says "Agent" when no session on the page is of it', () => {
    demoSessions(1);
    ov.setOverviewPrefs({ filters: { agent: 'gone' } });
    ov.openSessionOverview();
    expect(agentChip().firstChild?.textContent).toBe('Agent');
  });
});

describe('popping out what the page shows', () => {
  test('takes nothing before the page has laid out its cards', () => {
    demoSessions(2);
    headerActions.onPopOut();
    expect(mocks.popOutSession).not.toHaveBeenCalled();
  });
});

describe('the docked session Maximize', () => {
  test("goes to the dock's pane first", () => {
    demoSessions(2);
    ov.openSessionOverview();
    dock.dockInOverview('S2-0000');
    ov.toggleOverviewMaximize('S2-0000');
    expect(ov.overviewMaximizedId()).toBe('S2-0000');
    expect(ov.ovState.maximized).toBeNull();
  });
});

describe('keys that lead to nothing', () => {
  test('past the edge a turn that leaves no card has none to focus', () => {
    demoSessions(2);
    ov.openSessionOverview();
    app.activeSessionId = 'S2-0000';
    ov.overviewPage.calls.turnOverviewPage = () => {
      document.querySelectorAll('#session-overview .ov-card').forEach((card) => card.remove());
      return true;
    };
    mocks.setActiveSession.mockClear();
    try {
      ov.navigateOverview('down');
    } finally {
      ov.overviewPage.calls.turnOverviewPage = ov.turnOverviewPage;
    }
    expect(mocks.setActiveSession).not.toHaveBeenCalled();
  });

  test("a session shown with no id while the page is open opens the Projects tab's own page", () => {
    demoSessions(1);
    ov.openSessionOverview();
    ov.onOverviewPageReady();
    const wrap = must(vi.mocked(wrapShowSession).mock.calls.at(-1)?.[0], 'the wrapper of showSession');
    wrap(vi.fn())(unchecked<string>(null));
    expect(ov.isSessionOverviewOpen()).toBe(false);
  });
});

describe("a project's Cards remembering the session in focus", () => {
  test('without the tab to save the choice still remembers it', () => {
    demoSessions(3);
    ov.openSessionOverview({ projectId: 'p1' });
    mocks.helpers.saveProjectsUi.mockClear();
    const helpers = mocks.helpers as Record<string, unknown>;
    const kept = helpers.saveProjectsUi;
    helpers.saveProjectsUi = undefined;
    try {
      ov.selectOverviewCard('S3-0000');
    } finally {
      helpers.saveProjectsUi = kept;
    }
    expect(mocks.helpers.rememberProjectSession).toHaveBeenCalledWith('p1', 'S3-0000');
  });
});
