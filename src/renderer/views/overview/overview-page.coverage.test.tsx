// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview page, opened and drawn: its sessions as cards, grouped and paged, its header, and what a
// session's terminal does when the page takes it and gives it back. The page's neighbours are stand-ins
// (testing/overview-kit.ts); the model, the closed cards, the dock, the hand tool and the panel are real.
import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { demoSessions, installBrowserParts, mocks, resetOverviewModules, resetWorld } from '../../../../testing/overview-kit';
import { byId, must } from '../../../../testing/must';
import { app, openSessions } from '../../app/shell/state';
import * as ov from './overview';
import { wireSessions } from '../../app/wire/sessions';
import { wireShell } from '../../app/wire/shell';

wireSessions();
wireShell();

beforeAll(installBrowserParts);
beforeEach(() => {
  resetWorld();
  resetOverviewModules();
});
afterEach(() => {
  ov.closeSessionOverview();
  resetOverviewModules();
});

const firstCard = (): HTMLElement => {
  const found = cards().at(0);
  if (!found) throw new Error('No card on the page');
  return found;
};
const cards = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('#session-overview .ov-card')];
const idsOf = (list: HTMLElement[]): string[] => list.map((card) => card.dataset.sessionId ?? '').sort((a, b) => a.localeCompare(b));

describe('opening the page', () => {
  test('every open session gets a card holding its terminal, and the page hides the terminal area', () => {
    demoSessions(3);
    ov.openSessionOverview();
    expect(ov.isSessionOverviewOpen()).toBe(true);
    expect(idsOf(cards())).toEqual(['S1-0000', 'S2-0000', 'S3-0000']);
    expect(document.getElementById('terminal-area')?.style.display).toBe('none');
    expect(document.getElementById('placeholder')?.style.display).toBe('none');
    for (const card of cards()) {
      const container = card.querySelector('.terminal-container');
      expect(container?.classList.contains('ov-mode')).toBe(true);
      expect(container?.nextElementSibling?.classList.contains('grid-card-footer')).toBe(true);
    }
    expect(mocks.hideAllViewers).toHaveBeenCalledTimes(1);
    expect(mocks.leaveTaskLogView).toHaveBeenCalled();
    expect(document.querySelector('.ov-count')?.textContent).toBe('3 sessions · 3 running');
  });

  test('closing it gives every terminal back to #terminals and takes the page away', () => {
    demoSessions(3);
    ov.openSessionOverview();
    ov.closeSessionOverview();
    expect(ov.isSessionOverviewOpen()).toBe(false);
    expect(document.getElementById('session-overview')).toBeNull();
    const terminals = byId('terminals');
    expect([...openSessions.values()].every((entry) => entry.element.parentNode === terminals)).toBe(true);
    expect(document.getElementById('terminal-area')?.style.display).toBe('none');
    expect(ov.overviewLastResults()).toBeNull();
  });

  test('it does not open in a project window or a session window, and opening twice changes nothing', async () => {
    demoSessions(1);
    const { setProjectWindowInfo } = await import('../../app/shell/window-mode');
    setProjectWindowInfo({ projectId: 'p1' });
    ov.openSessionOverview();
    expect(ov.isSessionOverviewOpen()).toBe(false);
    expect(ov.sessionOverviewUnavailable()).toBe(true);
    setProjectWindowInfo(null);
    ov.openSessionOverview();
    const root = document.getElementById('session-overview');
    ov.openSessionOverview();
    expect(document.getElementById('session-overview')).toBe(root);
  });

  test('a project scope opens the page inside the terminal area, with its own prefs and no title', () => {
    demoSessions(4);
    ov.openSessionOverview({ projectId: 'p1' });
    const root = byId('session-overview');
    expect(root.classList.contains('ov-in-project')).toBe(true);
    expect(root.parentElement?.id).toBe('terminal-area');
    expect(document.getElementById('terminal-area')?.classList.contains('sessions-cards')).toBe(true);
    expect(document.getElementById('jsonl-viewer')?.style.display).toBe('none');
    expect(ov.overviewProjectScope()).toBe('p1');
    expect(ov.overviewPrefsKey()).toBe('overview.prefs.project.v1');
    expect(idsOf(cards())).toEqual(['S1-0000', 'S3-0000']);
    expect(root.querySelector<HTMLElement>('.ov-title')?.hidden).toBe(true);
    expect(root.querySelector('.ov-pan-btn')).toBeNull();
    // Another project closes this one and opens its own.
    ov.openSessionOverview({ projectId: 'p2' });
    expect(ov.overviewProjectScope()).toBe('p2');
    expect(idsOf(cards())).toEqual(['S2-0000']);
    // Closed, the page is every session's again.
    ov.closeSessionOverview();
    expect(ov.overviewProjectScope()).toBeNull();
    expect(document.getElementById('terminal-area')?.classList.contains('sessions-cards')).toBe(false);
    expect(mocks.refreshSessionsBar).toHaveBeenCalled();
  });

  test('the same scope opened again is left as it is', () => {
    demoSessions(2);
    ov.openSessionOverview({ projectId: 'p1' });
    const root = document.getElementById('session-overview');
    ov.openSessionOverview({ projectId: 'p1' });
    expect(document.getElementById('session-overview')).toBe(root);
  });
});

describe('the cards', () => {
  test('a card shows the title, the folder and the project of its session, and the footer its time', () => {
    demoSessions(1);
    ov.openSessionOverview();
    const card = firstCard();
    expect(card.querySelector('.grid-card-name')?.textContent).toBe('Session 1');
    expect(card.querySelector('.ov-chip-folder')?.textContent).toBe('demo/alpha');
    expect(card.querySelector<HTMLElement>('.ov-chip-folder')?.title).toBe('/demo/alpha');
    expect(card.querySelector('.ov-chip-project')?.textContent).toBe('Alpha app');
    expect(card.querySelector<HTMLElement>('.ov-chip-project')?.hidden).toBe(false);
    expect(card.querySelector('.grid-card-footer')?.children[1]?.textContent).not.toBe('');
    expect(card.querySelector<HTMLElement>('.grid-card-stop-btn')?.style.display).toBe('');
  });

  test('a launch chip shows who launched the session', () => {
    mocks.launchChip.mockReturnValue({ text: 'by S9', title: 'Launched by S9' });
    demoSessions(1);
    ov.openSessionOverview();
    const chip = document.querySelector<HTMLElement>('.ov-chip-launch');
    expect([chip?.textContent, chip?.title, chip?.hidden]).toEqual(['by S9', 'Launched by S9', false]);
  });

  test('a stopped session has no Stop button showing; a terminal has no Improve button', () => {
    demoSessions(1, () => 'stopped');
    mocks.sessionHasCommandCatalog.mockReturnValue(false);
    mocks.promptImproverMade.mockReturnValue(false);
    ov.openSessionOverview();
    const card = firstCard();
    expect(card.querySelector<HTMLElement>('.grid-card-stop-btn')?.style.display).toBe('none');
    expect(card.querySelector('.grid-card-commands-btn')).toBeNull();
    expect(card.querySelector('.grid-card-improve-btn')).toBeNull();
  });

  test('a session that is re-keyed keeps its card under the new id', () => {
    const [session] = demoSessions(1);
    ov.openSessionOverview();
    const card = firstCard();
    const entry = must(openSessions.get('S1-0000'));
    openSessions.delete('S1-0000');
    openSessions.set('S1-new', entry);
    entry.session = { ...session, sessionId: 'S1-new' };
    app.cachedAllProjects = [];
    ov.renderSessionOverview();
    expect(cards()[0]).toBe(card);
    expect(card.dataset.sessionId).toBe('S1-new');
    expect(card.querySelector<HTMLElement>('.grid-card-improve-btn')?.dataset.sessionId).toBe('S1-new');
  });

  test('a card whose session is gone leaves, and its terminal goes back to #terminals', () => {
    demoSessions(2);
    ov.openSessionOverview();
    const gone = must(openSessions.get('S2-0000')?.element);
    openSessions.delete('S2-0000');
    ov.renderSessionOverview();
    expect(idsOf(cards())).toEqual(['S1-0000']);
    expect(gone.parentElement?.id).toBe('terminals');
    expect(gone.classList.contains('ov-mode')).toBe(false);
  });
});
