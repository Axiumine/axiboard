// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview panel (panel.ts), third part: the controls the panel builds and what each one does when it is
// used (buttons, search field, which sessions, filters, sort, groups, layout and the sliders), and how each control
// shows the prefs. The modules it imports are stand-ins (testing/overview-panel-world.ts).
// Run: npx vitest run src/renderer/views/overview/panel.coverage-c.test.tsx
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';
import { ovPanelOf } from '../../../../testing/overview-stand-ins';
import { partly } from '../../../../testing/stand-in';
import { fns, resetWorld, world } from '../../../../testing/overview-panel-world';
import type { WorldSession } from '../../../../testing/overview-panel-world';
import { queryOf, setHtml } from '../../../../testing/test-dom';

vi.mock('./overview', async () => (await import('../../../../testing/overview-panel-world')).overviewMock());
vi.mock('../../app/shell/state', async () => (await import('../../../../testing/overview-panel-world')).stateMock());
vi.mock('../../app/shell/activity', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.activity());
vi.mock('../../app/shell/sidebar-controls', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.sidebarControls());
vi.mock('../../app/shell/terminal-area', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.tabs());
vi.mock('../../app/shell/tabs', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.tabs());
vi.mock('../../ui/context-menu', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.contextMenu());
vi.mock('../../ui/icons', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.icons());
vi.mock('../dialogs/dialogs', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.dialogs());
vi.mock('../dialogs/new-session-popover', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.newSessionPopover());
vi.mock('../project-flows/island', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.flows());
vi.mock('../projects/menus-items', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.menusItems());
vi.mock('../projects/list-rows', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.listRows());

import { getOverviewSearch, overviewLeftOut, overviewPanelPage, overviewSearchKept, setOverviewSearch, showOverviewTab } from './panel';
import { wireSessions } from '../../app/wire/sessions';

wireSessions();

const state = ovPanelOf(overviewPanelPage.globals());
const api = { getHarnesses: vi.fn(), searchSessions: vi.fn() };
const session = (id: string, extra: Partial<WorldSession> = {}): WorldSession => ({ sessionId: id, projectPath: `/work/${id}`, ...extra });

const root = (): HTMLElement => must(document.getElementById('overview-panel'));
const input = (selector: string): HTMLInputElement => queryOf(root(), selector, HTMLInputElement);
const select = (selector: string): HTMLSelectElement => queryOf(root(), selector, HTMLSelectElement);
const button = (selector: string): HTMLButtonElement => queryOf(root(), selector, HTMLButtonElement);
const lastPatch = (): unknown => must(fns.setOverviewPrefs.mock.calls.at(-1))[0];
const build = (): void => {
  showOverviewTab();
};

beforeEach(() => {
  resetWorld();
  setHtml(document.body, '<div id="main"></div><div id="overview-panel" hidden></div>');
  Object.assign(state, { el: null, timer: 0, seq: 0, clis: null, listsKey: '', frame: 0, sliders: {}, popover: null });
  setOverviewSearch(null);
  overviewLeftOut.clear();
  overviewSearchKept.clear();
  api.getHarnesses.mockReset().mockResolvedValue(null);
  api.searchSessions.mockReset().mockResolvedValue([]);
  window.api = partly<typeof window.api>(api);
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'api');
});

describe('the buttons and the search field', () => {
  test('+ New session opens the menu at the button, Re-sort puts the cards in the chosen order', () => {
    build();
    fireEvent.click(button('.ovp-new'));
    expect(must(fns.showContextMenu.mock.calls.at(0))[1]).toEqual({ anchor: button('.ovp-new') });
    fireEvent.click(button('.ovp-resort'));
    expect(fns.refreshSessionOverview).toHaveBeenCalledWith({ resort: true });
  });

  test('the field shows the search of the page, and typing searches once the typing pauses', () => {
    vi.useFakeTimers();
    world.sessions = [session('a', { name: 'alpha' })];
    setOverviewSearch({ query: 'old', ids: new Set() });
    build();
    expect(input('.ovp-search-input').value).toBe('old');
    expect(button('.ovp-search-clear').hidden).toBe(false);
    fireEvent.input(input('.ovp-search-input'), { target: { value: 'al' } });
    fireEvent.input(input('.ovp-search-input'), { target: { value: 'alp' } });
    expect(getOverviewSearch()?.query).toBe('old');
    return vi.advanceTimersByTimeAsync(200).then(() => {
      expect(getOverviewSearch()?.query).toBe('alp');
      fireEvent.input(input('.ovp-search-input'), { target: { value: '' } });
      expect(button('.ovp-search-clear').hidden).toBe(true);
    });
  });

  test('Enter searches at once, Escape clears a filled field (and does not reach the page), a click on × clears and focuses it', async () => {
    world.sessions = [session('a', { name: 'alpha' })];
    build();
    const field = input('.ovp-search-input');
    field.value = 'alpha';
    fireEvent.keyDown(field, { key: 'Enter' });
    await vi.waitFor(() => expect(getOverviewSearch()?.query).toBe('alpha'));
    fireEvent.keyDown(field, { key: 'a' });
    const reached = vi.fn();
    document.addEventListener('keydown', reached);
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(field.value).toBe('');
    expect(reached).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(getOverviewSearch()).toBeNull());
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(reached).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', reached);
    field.value = 'alpha';
    fireEvent.click(button('.ovp-search-clear'));
    expect(field.value).toBe('');
    expect(document.activeElement).toBe(field);
  });

  test('Search in messages, First / Last / All and N save their choice and run the search again', async () => {
    world.sessions = [session('a', { name: 'alpha' })];
    world.prefs.search = { inMessages: true, which: 'first', n: 2 };
    build();
    input('.ovp-search-input').value = 'alpha';
    fireEvent.click(input('.ovp-in-messages'));
    expect(lastPatch()).toEqual({ search: { inMessages: false } });
    fireEvent.change(select('.ovp-which'), { target: { value: 'last' } });
    expect(lastPatch()).toEqual({ search: { which: 'last' } });
    await vi.waitFor(() => expect(api.searchSessions).toHaveBeenCalled());
    const n = input('.ovp-n');
    fireEvent.change(n, { target: { value: '5' } });
    expect(lastPatch()).toEqual({ search: { n: 5 } });
    expect(n.value).toBe('2');
    fns.setOverviewPrefs.mockClear();
    fireEvent.change(n, { target: { value: '' } });
    fireEvent.change(n, { target: { value: '   ' } });
    expect(fns.setOverviewPrefs).not.toHaveBeenCalled();
    expect(n.value).toBe('2');
  });

  test('Restore brings back what was left out, Stop stops the running results', async () => {
    setOverviewSearch({ query: 'q', ids: new Set() });
    overviewLeftOut.add('x');
    world.results = { total: 2, runningIds: ['r'] };
    world.sessionById.set('r', session('r'));
    build();
    fireEvent.click(button('.ovp-restore'));
    expect(overviewLeftOut.size).toBe(0);
    expect(fns.refreshSessionOverview).toHaveBeenCalledTimes(1);
    fireEvent.click(button('.ovp-stop'));
    await vi.waitFor(() => expect(fns.stopRunningWork).toHaveBeenCalledTimes(1));
  });
});

describe('the choices', () => {
  test('which sessions, and each filter, pass their value to the prefs', () => {
    build();
    fireEvent.click(input('.ovp-include-closed'));
    expect(lastPatch()).toEqual({ includeClosed: true });
    fireEvent.click(input('.ovp-show-archived'));
    expect(lastPatch()).toEqual({ showArchived: true });
    fireEvent.change(select('.ovp-status'), { target: { value: 'attention' } });
    expect(lastPatch()).toEqual({ filters: { status: 'attention' } });
    fireEvent.change(select('.ovp-pinned'), { target: { value: 'pinned' } });
    expect(lastPatch()).toEqual({ filters: { pinned: 'pinned' } });
    fireEvent.change(select('.ovp-period'), { target: { value: 'today' } });
    expect(lastPatch()).toEqual({ filters: { period: 'today' } });
    fireEvent.click(must(root().querySelector('.ovp-clis input[value="codex"]')));
    expect(lastPatch()).toEqual({ filters: { clis: ['codex'] } });
    fireEvent.click(button('.ovp-reset-filters'));
    expect(lastPatch()).toEqual({ filters: world.prefs.filters });
  });

  test('a place is turned into a folder or project filter, and All places into none', () => {
    world.sessions = [session('a', { projectPath: '/work/alpha', project: { id: 'p1', name: 'Alpha' } })];
    build();
    fireEvent.change(select('.ovp-place'), { target: { value: 'folder:/work/alpha' } });
    expect(lastPatch()).toEqual({ filters: { place: { kind: 'folder', path: '/work/alpha' } } });
    fireEvent.change(select('.ovp-place'), { target: { value: 'project:p1' } });
    expect(lastPatch()).toEqual({ filters: { place: { kind: 'project', id: 'p1' } } });
    fireEvent.change(select('.ovp-place'), { target: { value: 'all' } });
    expect(lastPatch()).toEqual({ filters: { place: null } });
  });

  test('sort and its direction, grouping and how groups look', () => {
    build();
    fireEvent.change(select('.ovp-sort'), { target: { value: 'name' } });
    expect(lastPatch()).toEqual({ sort: { by: 'name' } });
    fireEvent.click(button('.ovp-dir'));
    expect(lastPatch()).toEqual({ sort: { dir: 'asc' } });
    world.prefs.sort = { by: 'activity', dir: 'asc' };
    fireEvent.click(button('.ovp-dir'));
    expect(lastPatch()).toEqual({ sort: { dir: 'desc' } });
    fireEvent.change(select('.ovp-group'), { target: { value: 'folder' } });
    expect(lastPatch()).toEqual({ group: { by: 'folder' } });
    const seg = (pref: string, value: string): HTMLElement => queryOf(root(), `.ovp-seg[data-pref="${pref}"] button[data-value="${value}"]`, HTMLElement);
    fireEvent.click(seg('display', 'carousels'));
    expect(lastPatch()).toEqual({ group: { display: 'carousels' } });
    fireEvent.click(seg('axis', 'down'));
    expect(lastPatch()).toEqual({ group: { axis: 'down' } });
    fireEvent.click(seg('fit', 'fit'));
    expect(lastPatch()).toEqual({ group: { fit: true } });
    fireEvent.click(seg('fit', 'scroll'));
    expect(lastPatch()).toEqual({ group: { fit: false } });
    fns.setOverviewPrefs.mockClear();
    fireEvent.click(must(root().querySelector('.ovp-seg[data-pref="axis"]')));
    expect(fns.setOverviewPrefs).not.toHaveBeenCalled();
  });

  test('the layout, its numbers and Reset view', () => {
    build();
    fireEvent.change(select('.ovp-layout'), { target: { value: 'rows' } });
    expect(lastPatch()).toEqual({ layout: { mode: 'rows' } });
    fireEvent.change(input('.ovp-cols'), { target: { value: '3' } });
    expect(lastPatch()).toEqual({ layout: { cols: 3 } });
    fireEvent.change(input('.ovp-rows'), { target: { value: '4' } });
    expect(lastPatch()).toEqual({ layout: { rows: 4 } });
    fireEvent.change(input('.ovp-rows'), { target: { value: 'many' } });
    expect(input('.ovp-rows').value).toBe('2');
    fireEvent.click(button('.ovp-reset-view'));
    expect(lastPatch()).toEqual({ layout: world.prefs.layout });
  });

  test('a card size slider shows its number at once and the page follows once a frame, both sliders together', () => {
    vi.useFakeTimers();
    build();
    const output = (selector: string): string => must(input(selector).parentElement?.querySelector('output')).textContent;
    fireEvent.input(input('.ovp-card-width'), { target: { value: '700' } });
    fireEvent.input(input('.ovp-card-width'), { target: { value: '710' } });
    fireEvent.input(input('.ovp-card-height'), { target: { value: '500' } });
    expect(output('.ovp-card-width')).toBe('710 px');
    expect(output('.ovp-card-height')).toBe('500 px');
    expect(fns.setOverviewPrefs).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(40);
    });
    expect(fns.setOverviewPrefs).toHaveBeenCalledTimes(1);
    expect(lastPatch()).toEqual({ layout: { cardWidth: 710, cardHeight: 500 } });
    expect(state.frame).toBe(0);
    fireEvent.input(input('.ovp-card-width'), { target: { value: '720' } });
    act(() => {
      vi.advanceTimersByTime(40);
    });
    expect(lastPatch()).toEqual({ layout: { cardWidth: 720 } });
  });
});
