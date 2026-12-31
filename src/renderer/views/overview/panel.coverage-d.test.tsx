// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview panel (panel.ts), fourth part: how each control shows the prefs (what is hidden, switched off
// or pressed), the lists it offers, the CLIs and places, and the results bar. The modules it imports are stand-ins
// (testing/overview-panel-world.ts). Run: npx vitest run src/renderer/views/overview/panel.coverage-d.test.tsx
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { instance, must } from '../../../../testing/must';
import { fieldsIn } from '../../../common/unknown-values';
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

import { overviewLeftOut, overviewPanelPage, overviewSearchKept, setOverviewSearch, showOverviewPanelIn } from './panel';

const own = overviewPanelPage.functions;
const state = ovPanelOf(overviewPanelPage.globals());
const api = { getHarnesses: vi.fn() };
const session = (id: string, extra: Partial<WorldSession> = {}): WorldSession => ({ sessionId: id, projectPath: `/work/${id}`, ...extra });

const root = (): HTMLElement => must(document.getElementById('overview-panel'));
const input = (selector: string): HTMLInputElement => queryOf(root(), selector, HTMLInputElement);
const select = (selector: string): HTMLSelectElement => queryOf(root(), selector, HTMLSelectElement);
const button = (selector: string): HTMLButtonElement => queryOf(root(), selector, HTMLButtonElement);
const element = (selector: string): HTMLElement => queryOf(root(), selector, HTMLElement);
type Prefs = typeof world.prefs;
/** The prefs with `patch` laid over them one level deep, as a test's starting point. */
const prefs = (patch: Record<string, Record<string, unknown> | boolean> = {}): Prefs => {
  const base = world.prefs;
  const merged: Prefs = { ...base };
  for (const [key, value] of Object.entries(patch)) merged[key] = typeof value === 'object' ? { ...fieldsIn(base[key]), ...value } : value;
  return merged;
};
const draw = (patch?: Record<string, Record<string, unknown> | boolean>): void => {
  world.prefs = prefs(patch);
  showOverviewPanelIn(root());
};

beforeEach(() => {
  resetWorld();
  setHtml(document.body, '<div id="main"></div><div id="overview-panel"></div>');
  Object.assign(state, { el: null, timer: 0, seq: 0, clis: null, listsKey: '', frame: 0, sliders: {}, popover: null });
  setOverviewSearch(null);
  overviewLeftOut.clear();
  overviewSearchKept.clear();
  api.getHarnesses.mockReset().mockResolvedValue(null);
  window.api = partly<typeof window.api>(api);
});

afterEach(() => {
  Reflect.deleteProperty(window, 'api');
});

describe('search and sessions', () => {
  test('the message options wait for Search in messages, and N for First or Last', () => {
    draw();
    expect(input('.ovp-in-messages').checked).toBe(false);
    expect(select('.ovp-which').hidden).toBe(true);
    expect(input('.ovp-n').hidden).toBe(true);
    draw({ search: { inMessages: true, which: 'last', n: 3 } });
    expect(input('.ovp-in-messages').checked).toBe(true);
    expect(select('.ovp-which').value).toBe('last');
    expect(select('.ovp-which').hidden).toBe(false);
    expect(input('.ovp-n').hidden).toBe(false);
    expect(input('.ovp-n').value).toBe('3');
    draw({ search: { inMessages: true, which: 'all', n: 3 } });
    expect(input('.ovp-n').hidden).toBe(true);
  });

  test('Show archived waits for closed sessions, and Closed includes them', () => {
    draw();
    expect(input('.ovp-include-closed').checked).toBe(false);
    expect(input('.ovp-show-archived').disabled).toBe(true);
    expect(element('.ovp-archived-check').classList.contains('disabled')).toBe(true);
    expect(input('.ovp-include-closed').title).toBe('');
    draw({ includeClosed: true, showArchived: true });
    expect(input('.ovp-include-closed').checked).toBe(true);
    expect(input('.ovp-show-archived').checked).toBe(true);
    expect(input('.ovp-show-archived').disabled).toBe(false);
    draw({ filters: { status: 'stopped' } });
    expect(input('.ovp-include-closed').checked).toBe(true);
    expect(input('.ovp-include-closed').disabled).toBe(true);
    expect(input('.ovp-include-closed').title).toBe('The "Closed" status lists closed sessions');
  });

  test('a field being typed in keeps what it holds', () => {
    draw({ search: { inMessages: true, which: 'first', n: 3 } });
    const n = input('.ovp-n');
    n.focus();
    world.prefs = prefs({ search: { n: 7 } });
    own.syncOverviewPanel();
    expect(n.value).toBe('3');
    n.blur();
    own.syncOverviewPanel();
    expect(n.value).toBe('7');
  });
});

describe('the Agent filter', () => {
  const labels = (): (string | null)[] => [...select('.ovp-agent').options].map((option) => option.textContent);

  test('there is no select without a session of an agent', () => {
    world.sessions = [session('s1')];
    draw();
    expect(root().querySelector('.ovp-agent')).toBeNull();
  });

  test('Reset filters takes off the agent chosen too', () => {
    world.sessions = [session('s1', { agentId: 'a1' })];
    draw({ filters: { agent: 'a1' } });
    element('.ovp-reset-filters').click();
    expect(must(fns.setOverviewPrefs.mock.calls.at(-1))[0]).toMatchObject({ filters: { agent: '' } });
  });

  test('offers the agents by name, shows the one chosen, and a choice filters by it', () => {
    world.sessions = [session('s1', { agentId: 'a2', agentName: 'Writer' }), session('s2', { agentId: 'a1' })];
    draw({ filters: { agent: 'a2' } });
    expect(labels()).toEqual(['All agents', 'Agent', 'Writer']);
    expect(select('.ovp-agent').value).toBe('a2');
    select('.ovp-agent').value = 'a1';
    select('.ovp-agent').dispatchEvent(new Event('change', { bubbles: true }));
    expect(fns.setOverviewPrefs).toHaveBeenLastCalledWith({ filters: { agent: 'a1' } });
  });
});

describe('filters', () => {
  test('a filter that is set lights its select, and Reset filters is on only then', () => {
    draw();
    expect(button('.ovp-reset-filters').disabled).toBe(true);
    expect(select('.ovp-status').classList.contains('is-on')).toBe(false);
    draw({ filters: { status: 'attention', pinned: 'pinned', period: 'today', clis: ['codex'] } });
    expect(button('.ovp-reset-filters').disabled).toBe(false);
    for (const selector of ['.ovp-status', '.ovp-pinned', '.ovp-period']) expect(select(selector).classList.contains('is-on')).toBe(true);
    expect(select('.ovp-status').value).toBe('attention');
    expect(input('.ovp-clis input[value="codex"]').checked).toBe(true);
    expect(input('.ovp-clis input[value="claude"]').checked).toBe(false);
  });

  test('the CLIs main reports are the boxes on offer, and a CLI already chosen stays', async () => {
    api.getHarnesses.mockResolvedValue([
      { id: 'claude', enabled: true },
      { id: 'codex', enabled: false },
    ]);
    draw({ filters: { clis: ['opencode'] } });
    await vi.waitFor(() => expect([...root().querySelectorAll('.ovp-clis input')].map((box) => instance(box, HTMLInputElement).value)).toEqual(['claude', 'opencode', 'terminal']));
  });

  test('the Place select lists the folders and projects, and shows the chosen place', () => {
    world.sessions = [session('a', { projectPath: '/work/alpha', project: { id: 'p1', name: 'Alpha' } }), session('b', { projectPath: '/work/beta' })];
    draw({ filters: { place: { kind: 'folder', path: '/work/beta' } } });
    expect(select('.ovp-place').value).toBe('folder:/work/beta');
    expect(select('.ovp-place').classList.contains('is-on')).toBe(true);
    expect([...select('.ovp-place').options].map((o) => o.value)).toEqual(['all', 'project:p1', 'folder:/work/alpha', 'folder:/work/beta']);
    expect(element('.ovp-place-field span').textContent).toBe('Place');
    draw({ filters: { place: null } });
    expect(select('.ovp-place').value).toBe('all');
    expect(select('.ovp-place').classList.contains('is-on')).toBe(false);
  });

  test("in a project's Cards the place is a folder, offered only with several, and no project is listed", () => {
    world.scope = 'p1';
    world.sessions = [session('a', { projectPath: '/work/alpha', project: { id: 'p1', name: 'Alpha' } })];
    draw();
    expect(element('.ovp-place-field').hidden).toBe(true);
    expect(element('.ovp-place-field span').textContent).toBe('Folder');
    expect(select('.ovp-place').options.item(0)?.textContent).toBe('All folders');
    expect([...select('.ovp-place').options].some((o) => o.value.startsWith('project:'))).toBe(false);
    world.sessions = [...world.sessions, session('b', { projectPath: '/work/beta' })];
    own.syncOverviewPanel();
    expect(element('.ovp-place-field').hidden).toBe(false);
    world.sessions = [session('a', { projectPath: '/work/alpha' })];
    world.applied = prefs({ filters: { place: { kind: 'folder', path: '/work/alpha' } } });
    own.syncOverviewPanel();
    expect(element('.ovp-place-field').hidden).toBe(false);
  });
});

describe('sort, groups and layout', () => {
  test('the sort and its direction', () => {
    draw({ sort: { by: 'name', dir: 'asc' } });
    expect(select('.ovp-sort').value).toBe('name');
    expect(button('.ovp-dir').getAttribute('aria-pressed')).toBe('true');
    expect(button('.ovp-dir').classList.contains('active')).toBe(true);
    draw({ sort: { by: 'name', dir: 'desc' } });
    expect(button('.ovp-dir').getAttribute('aria-pressed')).toBe('false');
  });

  test('how groups look only matters with groups, axis and fit only for carousels', () => {
    const seg = (pref: string): HTMLElement => element(`.ovp-seg[data-pref="${pref}"]`);
    const pressed = (pref: string): string[] => [...seg(pref).querySelectorAll('button')].filter((b) => b.classList.contains('active')).map((b) => b.dataset.value ?? '');
    draw();
    expect([seg('display').hidden, seg('axis').hidden, seg('fit').hidden]).toEqual([true, true, true]);
    draw({ group: { by: 'folder', display: 'sections' } });
    expect([seg('display').hidden, seg('axis').hidden, seg('fit').hidden]).toEqual([false, true, true]);
    expect(pressed('display')).toEqual(['sections']);
    draw({ group: { by: 'folder', display: 'carousels', axis: 'down', fit: true } });
    expect([seg('display').hidden, seg('axis').hidden, seg('fit').hidden]).toEqual([false, false, false]);
    expect(pressed('display')).toEqual(['carousels']);
    expect(pressed('axis')).toEqual(['down']);
    expect(pressed('fit')).toEqual(['fit']);
    draw({ group: { by: 'folder', display: 'carousels', axis: 'across', fit: false } });
    expect(pressed('fit')).toEqual(['scroll']);
    expect(select('.ovp-group').value).toBe('folder');
  });

  test('each layout shows the numbers it uses, and a card size the layout sets itself is switched off', () => {
    const sizes = (): boolean[] => [input('.ovp-card-width').disabled, input('.ovp-card-height').disabled];
    const fields = (): unknown[] => [element('.ovp-cols-field').hidden, element('.ovp-rows-field').hidden];
    draw({ layout: { mode: 'grid-fit' } });
    expect(fields()).toEqual([false, false]);
    expect(sizes()).toEqual([true, true]);
    expect(input('.ovp-card-width').title).toBe('This layout sizes the cards to the page');
    draw({ layout: { mode: 'grid-down' } });
    expect(fields()).toEqual([false, true]);
    expect(sizes()).toEqual([true, false]);
    expect(input('.ovp-card-height').title).toBe('');
    draw({ layout: { mode: 'grid-across' } });
    expect(fields()).toEqual([true, false]);
    expect(sizes()).toEqual([false, true]);
    draw({ layout: { mode: 'rows' } });
    expect(sizes()).toEqual([true, false]);
    draw({ layout: { mode: 'columns' } });
    expect(sizes()).toEqual([false, true]);
    draw({ layout: { mode: 'grid-fit' }, group: { by: 'folder', display: 'carousels' } });
    expect(sizes()).toEqual([false, false]);
    expect(element('.ovp-card-width').closest('.ovp-field')?.classList.contains('disabled')).toBe(false);
  });

  test('numbers and sliders show the layout, but not while one is being used', () => {
    draw({ layout: { mode: 'columns', cols: 3, rows: 4, cardWidth: 640, cardHeight: 480 } });
    expect(input('.ovp-cols').value).toBe('3');
    expect(input('.ovp-rows').value).toBe('4');
    expect(input('.ovp-card-width').value).toBe('640');
    expect(must(input('.ovp-card-width').parentElement?.querySelector('output')).textContent).toBe('640 px');
    const slider = input('.ovp-card-width');
    slider.disabled = false;
    slider.focus();
    world.prefs = prefs({ layout: { cardWidth: 900 } });
    own.syncOverviewPanel();
    expect(slider.value).toBe('640');
    slider.blur();
    own.syncOverviewPanel();
    expect(slider.value).toBe('900');
  });
});

describe('drawing the panel again', () => {
  test('is made only when what its lists offer changed, and a panel not built yet is left alone', () => {
    own.syncOverviewPanel();
    expect(state.el).toBeNull();
    world.sessions = [session('a')];
    draw();
    const first = select('.ovp-place');
    own.syncOverviewPanel();
    expect(select('.ovp-place')).toBe(first);
    world.sessions = [session('a'), session('b')];
    own.syncOverviewPanel();
    expect(select('.ovp-place').options).toHaveLength(3);
  });

  test('a panel built before is built anew when it moves to another element', () => {
    draw();
    const popover = document.createElement('div');
    document.body.append(popover);
    overviewPanelPage.functions.showOverviewPanelIn(popover);
    expect(popover.querySelector('.ovp-search-input')).not.toBeNull();
    expect(state.el).toBe(popover);
  });
});

describe('the results bar', () => {
  const bar = () => ({
    hidden: element('.ovp-results').hidden,
    count: element('.ovp-results-count'),
    restore: element('.ovp-restore'),
    stop: element('.ovp-stop'),
  });

  test('is hidden without a search, or with a search and nothing to say', () => {
    draw();
    expect(bar().hidden).toBe(true);
    setOverviewSearch({ query: 'q', ids: new Set() });
    own.syncOverviewResults();
    expect(bar().hidden).toBe(true);
  });

  test('counts the results, and the running cards to stop, one result in the singular', () => {
    draw();
    setOverviewSearch({ query: 'q', ids: new Set() });
    world.results = { total: 1, runningIds: ['a', 'a'] };
    own.syncOverviewResults();
    const shown = bar();
    expect(shown.hidden).toBe(false);
    expect(shown.count.hidden).toBe(false);
    expect(shown.count.textContent).toBe('1 result');
    expect(shown.stop.hidden).toBe(false);
    expect(shown.stop.textContent).toBe('Stop 1 running');
    expect(shown.restore.hidden).toBe(true);
    world.results = { total: 5, runningIds: [] };
    own.syncOverviewResults();
    expect(bar().count.textContent).toBe('5 results');
    expect(bar().stop.hidden).toBe(true);
  });

  test('offers to restore what was left out, even with no render to count', () => {
    draw();
    setOverviewSearch({ query: 'q', ids: new Set() });
    overviewLeftOut.add('x');
    overviewLeftOut.add('y');
    own.syncOverviewResults();
    const shown = bar();
    expect(shown.hidden).toBe(false);
    expect(shown.count.hidden).toBe(true);
    expect(shown.count.textContent).toBe('');
    expect(shown.restore.hidden).toBe(false);
    expect(shown.restore.textContent).toBe('Restore 2 left out');
    expect(shown.stop.hidden).toBe(true);
    expect(shown.stop.textContent).toBe('Stop 0 running');
  });
});
