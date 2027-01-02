// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The three ways to open a card of the session map, its menus, and what a project's window is opened on from it.
import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => scenarios.helpers }));
vi.mock('../project-page/project-window', () => ({ isMapOwnWindow: () => scenarios.pages.isMapOwnWindow(), projectWindow: () => scenarios.pages.projectWindow(), showProjectHere: (...args: []) => scenarios.pages.showProjectHere(...args) }));
vi.mock('../stopped-session/stopped-session', () => ({ selectSession: (...args: []) => scenarios.pages.selectSession(...args) }));
vi.mock('../agent-profiles/agents-page', () => ({ openAgentPage: (...args: []) => void scenarios.pages.openAgentPage(...args) }));
vi.mock('../session-changes/SessionChangesDialog', () => ({ showSessionChanges: (...args: []) => void scenarios.pages.showSessionChanges(...args) }));
vi.mock('../project-files/files-reveal', () => ({ revealInProjectTree: (...args: []) => scenarios.pages.revealInProjectTree(...args) }));
vi.mock('../project-files/files-menu', () => ({ explorerMenuItems: (...args: Parameters<typeof scenarios.menus.explorerMenuItems>) => scenarios.menus.explorerMenuItems(...args) }));
vi.mock('../projects/menus-items', () => ({ sessionMenuItems: (one: Parameters<typeof scenarios.menus.sessionMenuItems>[0]) => scenarios.menus.sessionMenuItems(one), projectMenuItems: (one: Parameters<typeof scenarios.menus.projectMenuItems>[0]) => scenarios.menus.projectMenuItems(one) }));
vi.mock('../agent-profiles/agent-page-menu', () => ({ agentMenuItems: (id: string | null) => scenarios.menus.agentMenuItems(id) }));

import { must } from '../../../../testing/page-doubles/cov12-dom';
import { allOf, mapRoots } from '../../../../shared/src/session-map/tree';
import type { MapNode } from '../../../../shared/src/session-map/types';
import type { TabWindowAction } from '../../../common/ipc/overview-api';
import { app, sessionMap } from '../../app/shell/state';
import { closeContextMenu, openContextMenu } from '../../ui/context-menu';
import { cardMenu, showCardMenu, showMenuAt, waysToOpen } from './map-menu';
import { closeBeside, followBeside, folderOfFile, goTo, goToMapTarget, openBeside, openInWindow, opensBeside, showTarget, targetOf } from './map-open';
import { mapPlace, openSessionMap, setMapPlace } from './map-place';
import * as scenarios from './session-map.scenarios';
import { showHere } from './show-here';

const { API_PROJECT, FACTS, LISTED, SHOP_PROJECT, api, pages } = scenarios;
const nodes = new Map(mapRoots(FACTS).flatMap(({ node }) => allOf(node).map((one): [string, MapNode] => [one.id, one])));
const card = (id: string): MapNode => must(nodes.get(id));
const listed = (id: string) => must(LISTED.find(({ sessionId }) => sessionId === id));
/** What is done goes on after an answer. */
const settled = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

beforeEach(() => {
  scenarios.startAgain();
  closeContextMenu();
  sessionMap().clear();
  for (const one of LISTED) sessionMap().set(one.sessionId, one);
  app.cachedProjectTreeAll = { projects: [SHOP_PROJECT, API_PROJECT] };
  openSessionMap();
});

describe('what a card stands for', () => {
  test('a session, an agent, a file, a page, or the changes of a session', () => {
    expect(['lead', 'ask', 'wait', 'cart', 'site', 'more'].map((id) => targetOf(card(id)))).toEqual([
      { kind: 'session', id: 'lead' },
      { kind: 'agent', id: 'dba' },
      { kind: 'agent', id: null },
      { kind: 'file', sessionId: 'lead', path: '/work/shop/src/cart.ts' },
      { kind: 'page', url: 'http://localhost:4780' },
      { kind: 'changes', sessionId: 'lead', title: 'Title of lead' },
    ]);
  });

  test('a file is looked for in the project of its session, then in the others', () => {
    expect(folderOfFile('lead', '/work/shop/a.ts')).toEqual({ project: SHOP_PROJECT, root: '/work/shop' });
    expect(folderOfFile('lead', '/work/api/a.ts')).toEqual({ project: API_PROJECT, root: '/work/api' });
    expect(folderOfFile('alone', '/work/api/a.ts')?.project).toBe(API_PROJECT);
    expect(folderOfFile('lead', '/elsewhere/a.ts')).toBeNull();
  });
});

describe('beside the map', () => {
  test('a session opens there as it does in the list, and the map stays', () => {
    openBeside(card('lead'));
    expect(mapPlace.get()).toMatchObject({ isOpen: true, isBeside: true, chosen: 'lead', page: null });
    expect(pages.selectSession).toHaveBeenCalledWith(listed('lead'));
  });

  test("in the map's own window, which has no terminals, a session is a conversation of its project; one of no project, as elsewhere", () => {
    pages.isMapOwnWindow.mockReturnValue(true);
    openBeside(card('helper'));
    expect(pages.showProjectHere).toHaveBeenCalledWith(API_PROJECT, 'sessions', 'helper');
    openBeside(card('alone'));
    expect(pages.selectSession).toHaveBeenCalledWith(listed('alone'));
  });

  test('a session that is in the lists no more opens nothing', () => {
    sessionMap().delete('lead');
    openBeside(card('lead'));
    expect(pages.selectSession).not.toHaveBeenCalled();
  });

  test('a file opens in the tree of its project, an agent on its page, and a page of a session in the place of the project’s', async () => {
    openBeside(card('cart'));
    await settled();
    expect(pages.showProjectHere).toHaveBeenCalledWith(SHOP_PROJECT, 'files');
    expect(pages.revealInProjectTree).toHaveBeenCalledWith(SHOP_PROJECT, '/work/shop', 'src/cart.ts');
    openBeside(card('ask'));
    expect(pages.openAgentPage).toHaveBeenCalledWith('dba');
    openBeside(card('site'));
    expect(mapPlace.get()).toMatchObject({ isBeside: true, page: 'http://localhost:4780', chosen: 'site' });
    expect(api.openExternal).not.toHaveBeenCalled();
    closeBeside();
    expect(mapPlace.get()).toMatchObject({ isOpen: true, isBeside: false, page: null, chosen: 'site' });
  });

  test('what no page can show opens its own way: the changes are a dialog, a file of no project has a window', async () => {
    openBeside(card('more'));
    expect(pages.showSessionChanges).toHaveBeenCalledWith('lead', 'Title of lead');
    openBeside(card('notes'));
    await settled();
    expect(api.openFileWindow).toHaveBeenCalledWith('/elsewhere/notes.md');
    expect(mapPlace.get().isBeside).toBe(false);
    pages.isMapOwnWindow.mockReturnValue(true);
    expect([opensBeside(targetOf(card('ask'))), opensBeside(targetOf(card('lead')))]).toEqual([false, true]);
  });

  test('the next card chosen takes its place there, when it can', () => {
    followBeside(card('lead'));
    expect(pages.selectSession).not.toHaveBeenCalled();
    setMapPlace({ isBeside: true });
    followBeside(card('lead'));
    expect(pages.selectSession).toHaveBeenCalledTimes(1);
    followBeside(card('more'));
    expect(pages.showSessionChanges).not.toHaveBeenCalled();
  });
});

describe('going to it', () => {
  test('leaves the map, but for a page, which the browser shows, and for the changes, which are over it', () => {
    goTo(card('site'));
    expect(api.openExternal).toHaveBeenCalledWith('http://localhost:4780');
    goTo(card('more'));
    expect(pages.showSessionChanges).toHaveBeenCalledTimes(1);
    expect(mapPlace.get().isOpen).toBe(true);
    goTo(card('lead'));
    expect(mapPlace.get().isOpen).toBe(false);
    expect(pages.selectSession).toHaveBeenCalledWith(listed('lead'));
  });

  test("from the map's own window the main one does it, and the map stays", () => {
    pages.isMapOwnWindow.mockReturnValue(true);
    goTo(card('lead'));
    expect(api.runInMainWindow).toHaveBeenCalledWith('goToMapTarget', [{ kind: 'session', id: 'lead' }]);
    expect(mapPlace.get().isOpen).toBe(true);
    goTo(card('site'));
    expect(api.openExternal).toHaveBeenCalledTimes(1);
    pages.isMapOwnWindow.mockReturnValue(false);
    goToMapTarget({ kind: 'agent', id: 'dba' });
    expect(mapPlace.get().isOpen).toBe(false);
    expect(pages.openAgentPage).toHaveBeenCalledWith('dba');
  });
});

describe('in a window of its own', () => {
  test('the project of a session on that session, of a question the one that asked, of a file the file', () => {
    openInWindow(card('lead'));
    openInWindow(card('wait'));
    openInWindow(card('cart'));
    openInWindow(card('more'));
    expect(api.openProjectWindow.mock.calls).toEqual([
      ['shop', 'sessions', { session: 'lead' }],
      ['api', 'sessions', { session: 'helper' }],
      ['shop', 'files', { file: '/work/shop/src/cart.ts' }],
      ['shop', 'sessions', { session: 'lead' }],
    ]);
  });

  test('a page with its address, a file of no project, a session of no project', () => {
    openInWindow(card('site'));
    expect(api.openWebWindow).toHaveBeenCalledWith('http://localhost:4780', 'Title of lead');
    openInWindow(card('notes'));
    expect(api.openFileWindow).toHaveBeenCalledWith('/elsewhere/notes.md');
    openInWindow(card('alone'));
    expect(api.openSessionWindow).toHaveBeenCalledWith('alone');
    expect(api.openProjectWindow).not.toHaveBeenCalled();
  });
});

describe('the menus', () => {
  const labels = (items: ReturnType<typeof cardMenu>): string[] => items.map((item) => (item && item.label ? item.label : '—'));
  const WAYS = ['Open in a new window', 'Open beside the map', 'Go to it'];

  test('a card has the ways to open it that there are, then the menu that it has in the rest of the app', () => {
    expect(labels(cardMenu(card('lead')))).toEqual([...WAYS, '—', 'menu of session lead']);
    expect(labels(cardMenu(card('ask')))).toEqual([...WAYS, '—', 'menu of agent dba']);
    expect(labels(cardMenu(card('wait')))).toEqual(WAYS);
    expect(labels(cardMenu(card('cart')))).toEqual([...WAYS, '—', 'menu of file src/cart.ts (cart.ts) in /work/shop of shop']);
    expect(labels(cardMenu(card('notes')))).toEqual(['Open in a new window', '—', 'Copy path']);
    expect(labels(cardMenu(card('site')))).toEqual([...WAYS, '—', 'Copy the address']);
    expect(labels(cardMenu(card('more')))).toEqual(['Go to it']);
    sessionMap().delete('lead');
    expect(labels(cardMenu(card('lead')))).toEqual(WAYS);
    pages.isMapOwnWindow.mockReturnValue(true);
    expect(waysToOpen(card('ask')).map(({ key }) => key)).toEqual(['window', 'go']);
  });

  /** Clicks a row of the menu that is open. */
  const pick = (label: string): void => {
    const row = [...must(openContextMenu()).querySelectorAll<HTMLElement>('.ctx-item')].find((one) => one.textContent.includes(label));
    must(row).click();
  };

  test('its rows do what they say', () => {
    const at = { x: 1, y: 1 };
    showCardMenu(card('lead'), at);
    pick('Open beside the map');
    expect(mapPlace.get().isBeside).toBe(true);
    showCardMenu(card('site'), at);
    pick('Copy the address');
    showCardMenu(card('notes'), at);
    pick('Copy path');
    expect(api.writeClipboard.mock.calls).toEqual([['http://localhost:4780'], ['/elsewhere/notes.md']]);
  });

  test('under the pointer the agent comes first, then the project, then the card, and nothing where there is none', () => {
    const map = document.createElement('div');
    map.innerHTML = '<div data-card="helper"><i data-project="api"></i><b data-agent="dba"></b><s></s></div><div data-card="wait"><u data-project="unknown"></u></div><p></p>';
    const under = (selector: string): string | null => {
      closeContextMenu();
      const isShown = showMenuAt(must(map.querySelector(selector)), { x: 1, y: 1 }, (id) => nodes.get(id));
      return isShown ? (openContextMenu()?.textContent ?? null) : null;
    };
    expect(under('b')).toBe('menu of agent dba');
    expect(under('i')).toBe('menu of project api');
    expect(under('s')).toContain('menu of session helper');
    expect(under('u')).toContain('Go to it');
    expect(under('p')).toBeNull();
  });
});

describe('what the window of a project is opened on', () => {
  const show = (action: TabWindowAction): void => showHere(action);

  test('a session in its Sessions tab, or a file in the tree', () => {
    pages.projectWindow.mockReturnValue({ projectId: 'shop' });
    show({ op: 'show-here', session: 'lead' });
    expect(pages.showProjectHere).toHaveBeenCalledWith(SHOP_PROJECT, 'sessions', 'lead');
    show({ op: 'show-here', file: '/work/shop/src/cart.ts' });
    expect(pages.revealInProjectTree).toHaveBeenCalledWith(SHOP_PROJECT, '/work/shop', 'src/cart.ts');
    show({ op: 'show-here', file: '/elsewhere/notes.md' });
    expect(pages.revealInProjectTree).toHaveBeenCalledTimes(1);
  });

  test('what is asked of an Overview is not its, and neither is anything of a project that is gone', () => {
    pages.projectWindow.mockReturnValue({ projectId: 'shop' });
    show({ op: 'edit-overview' });
    pages.projectWindow.mockReturnValue({ projectId: 'gone' });
    show({ op: 'show-here', session: 'lead' });
    pages.projectWindow.mockReturnValue(null);
    show({ op: 'show-here', session: 'lead' });
    expect(pages.showProjectHere).not.toHaveBeenCalled();
  });
});

test('a target shown from another window is the same as from this one', () => {
  showTarget({ kind: 'page', url: 'http://localhost:1' });
  expect(api.openExternal).toHaveBeenCalledWith('http://localhost:1');
});
