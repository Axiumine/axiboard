// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session grid (grid-view.ts) on a made-up page, part 1: the cards it wraps around the open terminals, their
// buttons and mouse handling, their project headings, and how they are taken down and focused. The shell's other
// modules are stubs; the terminal registry, the state and the React pieces of a card are the real ones.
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

import { app, openSessions, sessionMap } from '../../app/shell/state';
import { focusGridCard, gridCalls, gridCards, gridPageVariables, unwrapGridCards, wrapInGridCard } from './grid-view';
import { byId, layout, open, resetGridPage, terminalOf } from './grid-view.scenarios';
import { must } from '../../../../testing/must';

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
describe('wrapInGridCard', () => {
  test('does nothing for a session without a row or without a terminal', () => {
    sessionMap().set('ghost', { sessionId: 'ghost', name: 'g' });
    wrapInGridCard('ghost');
    open('bare', null);
    wrapInGridCard('bare');
    expect(gridCards().size).toBe(0);
    expect(byId('terminals').querySelector('.grid-card')).toBeNull();
  });

  test('a card has the header, the terminal and the footer, in that order, and the terminal shows in grid mode', () => {
    app.activePtyIds = new Set(['a']);
    const element = open('a', { name: 'Implement the following plan: <b>Fix</b> the bug', projectPath: '/w/team/api', modified: new Date().toISOString() });
    wrapInGridCard('a');
    const card = must(gridCards().get('a'));
    expect([...card.children].map((c) => c.className)).toEqual(['grid-card-header', 'terminal-container visible grid-mode', 'grid-card-footer']);
    expect(card.children[1]).toBe(element);
    expect(card.querySelector('.grid-card-name')?.textContent).toBe('Fix the bug');
    expect(card.querySelector('.grid-card-project')?.textContent).toBe('team/api');
    expect(card.querySelector<HTMLElement>('.grid-card-stop-btn')?.style.display).toBe('');
    expect(card.querySelector('.grid-card-footer')?.textContent).toBe('just now');
    expect(byId('terminals').lastElementChild).toBe(card);
    expect(mocks.updateRunningIndicators).toHaveBeenCalledTimes(1);
    expect(mocks.commandPaletteOpenAt).not.toHaveBeenCalled();
  });

  test('the name falls back to the title, the summary and the id; a session of the entry is used when the map has none', () => {
    open('t', { aiTitle: 'Title' });
    open('s', { summary: 'Summary' });
    open('i', {});
    open('own', { name: 'Own' }, { own: true });
    for (const id of ['t', 's', 'i', 'own']) wrapInGridCard(id);
    const name = (id: string) => gridCards().get(id)?.querySelector('.grid-card-name')?.textContent;
    expect([name('t'), name('s'), name('i'), name('own')]).toEqual(['Title', 'Summary', 'i', 'Own']);
    expect(gridCards().get('i')?.querySelector<HTMLElement>('.grid-card-stop-btn')?.style.display).toBe('none');
  });

  test('the Stop, Commands and Improve buttons call the shell and focus the card', () => {
    mocks.sessionHasCommandCatalog.mockReturnValue(true);
    mocks.promptImproverMade.mockReturnValue(true);
    mocks.sessionCanImprove.mockReturnValue(true);
    open('a', { name: 'A', projectPath: '/p' });
    wrapInGridCard('a');
    const card = must(gridCards().get('a'));
    const focus = vi.spyOn(gridCalls, 'focusGridCard').mockImplementation(() => undefined);
    const commands = must(card.querySelector<HTMLButtonElement>('.grid-card-commands-btn'));
    const improve = must(card.querySelector<HTMLButtonElement>('.grid-card-improve-btn'));
    expect(improve.style.display).toBe('');
    commands.click();
    expect(focus).toHaveBeenCalledWith('a');
    expect(mocks.openCommandPalette).toHaveBeenCalledWith({ anchor: commands });
    mocks.commandPaletteOpenAt.mockReturnValue(true);
    commands.click();
    expect(mocks.closeCommandPalette).toHaveBeenCalledTimes(1);
    expect(mocks.openCommandPalette).toHaveBeenCalledTimes(1);
    improve.click();
    expect(mocks.openPromptImprover).toHaveBeenCalledWith({ anchor: improve });
    card.querySelector<HTMLButtonElement>('.grid-card-stop-btn')?.click();
    expect(mocks.confirmAndStopSession).toHaveBeenCalledWith('a');
  });

  test('the Improve button is hidden when the improver will not take the session, and absent for a terminal', () => {
    mocks.promptImproverMade.mockReturnValue(true);
    open('cli', { name: 'Cli' });
    open('term', { name: 'Term', type: 'terminal' });
    wrapInGridCard('cli');
    wrapInGridCard('term');
    expect(gridCards().get('cli')?.querySelector<HTMLElement>('.grid-card-improve-btn')?.style.display).toBe('none');
    expect(gridCards().get('term')?.querySelector('.grid-card-improve-btn')).toBeNull();
    expect(gridCards().get('term')?.querySelector('.grid-card-commands-btn')).toBeNull();
  });

  test('a mouse down on the header or the footer focuses the card, a double click on the header leaves the grid', () => {
    open('a', { name: 'A' });
    wrapInGridCard('a');
    const card = must(gridCards().get('a'));
    const focus = vi.spyOn(gridCalls, 'focusGridCard').mockImplementation(() => undefined);
    const toggle = vi.spyOn(gridCalls, 'toggleGridView').mockImplementation(() => undefined);
    const outer = vi.fn();
    document.body.addEventListener('mousedown', outer);
    card.querySelector('.grid-card-header')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    card.querySelector('.grid-card-footer')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(focus).toHaveBeenCalledTimes(2);
    expect(outer).not.toHaveBeenCalled();
    card.querySelector('.grid-card-header')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(gridPageVariables.gridFocusedSessionId.get()).toBe('a');
  });

  test('focus in the terminal selects its card, only in the grid and only when it is not the focused one', () => {
    const element = open('a', { name: 'A' });
    wrapInGridCard('a');
    const focus = vi.spyOn(gridCalls, 'focusGridCard').mockImplementation(() => undefined);
    element.dispatchEvent(new FocusEvent('focusin'));
    expect(focus).not.toHaveBeenCalled();
    app.gridViewActive = true;
    element.dispatchEvent(new FocusEvent('focusin'));
    expect(focus).toHaveBeenCalledTimes(1);
    gridPageVariables.gridFocusedSessionId.set('a');
    element.dispatchEvent(new FocusEvent('focusin'));
    expect(focus).toHaveBeenCalledTimes(1);
  });
});

describe('cards in the grid are grouped under their project heading', () => {
  test('a new project gets a heading in the order of the sidebar, an existing one keeps its cards together', () => {
    app.gridViewActive = true;
    app.sortedOrder = [
      { projectPath: '/w/one', itemIds: [] },
      { projectPath: '/w/two', itemIds: [] },
      { projectPath: '/w/three', itemIds: [] },
    ];
    open('two1', { name: 'two1', projectPath: '/w/two' });
    open('one1', { name: 'one1', projectPath: '/w/one' });
    open('two2', { name: 'two2', projectPath: '/w/two' });
    open('none', { name: 'none' });
    open('lost', { name: 'lost', projectPath: '/w/lost' });
    for (const id of ['two1', 'one1', 'two2', 'none', 'lost']) wrapInGridCard(id);
    expect(layout().filter((item) => !item.startsWith('T:'))).toEqual(['H:w/one', 'C:one1', 'H:w/two', 'C:two1', 'C:two2', 'H:Other', 'C:none', 'H:w/lost', 'C:lost']);
  });

  test('a project the order does not know gets its heading at the end', () => {
    app.gridViewActive = true;
    app.sortedOrder = [{ projectPath: '/w/one', itemIds: [] }];
    open('x', { name: 'x', projectPath: '/w/x' });
    open('one', { name: 'one', projectPath: '/w/one' });
    wrapInGridCard('x');
    wrapInGridCard('one');
    expect(layout().filter((item) => item.startsWith('H:'))).toEqual(['H:w/x', 'H:w/one']);
  });
});

describe('unwrapGridCards and focusGridCard', () => {
  test('the terminals go back where the cards were and the headings and cards are gone', () => {
    app.gridViewActive = true;
    const a = open('a', { name: 'A', projectPath: '/w/p' });
    open('gone', { name: 'G' });
    wrapInGridCard('a');
    wrapInGridCard('gone');
    openSessions.delete('gone');
    unwrapGridCards();
    expect(gridCards().size).toBe(0);
    expect(byId('terminals').querySelector('.grid-card, .grid-project-heading')).toBeNull();
    expect(a.parentElement).toBe(byId('terminals'));
    expect(a.classList.contains('grid-mode') || a.classList.contains('visible')).toBe(false);
  });

  test('focusing marks the card and the sidebar row, activates the session and focuses its terminal', () => {
    open('a', { name: 'A' });
    open('b', { name: 'B' });
    wrapInGridCard('a');
    wrapInGridCard('b');
    byId('sidebar-content').querySelector('[data-session-id="b"]')?.classList.add('active');
    focusGridCard('a');
    expect(mocks.setActiveSession).toHaveBeenCalledWith('a');
    expect(mocks.clearNotifications).toHaveBeenCalledWith('a');
    expect(byId('sidebar-content').querySelector('[data-session-id="a"]')?.classList.contains('active')).toBe(true);
    expect(byId('sidebar-content').querySelector('[data-session-id="b"]')?.classList.contains('active')).toBe(false);
    expect(gridCards().get('a')?.classList.contains('focused')).toBe(true);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'nearest' });
    expect(terminalOf('a').focus).toHaveBeenCalledTimes(1);
    focusGridCard('b');
    expect(gridCards().get('a')?.classList.contains('focused')).toBe(false);
    focusGridCard('unknown');
    expect(gridPageVariables.gridFocusedSessionId.get()).toBe('unknown');
    expect(document.querySelector('.grid-card.focused')).toBeNull();
  });
});
