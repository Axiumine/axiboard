// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Plans tab's controller, page.ts and plan-key.ts on their own (no golden harness): the saved choices, the Filter
// menu and its summary, the controls before the page is parsed or without their elements, adopting a plan and opening
// one of another Claude account. Run: npx vitest run src/renderer/views/plans/controller.coverage.test.tsx
import { query, setHtml } from '../../../../testing/test-dom';
import { must, instance, callsOf } from '../../../../testing/must';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

interface ShellApp {
  cachedPlans: unknown[] | undefined;
  cachedProjectTreeAll: unknown;
  activeTab: string | undefined;
}
const h = vi.hoisted(() => {
  const app: ShellApp = { cachedPlans: [], cachedProjectTreeAll: undefined, activeTab: 'plans' };
  const jsonl: { search: { close: (arg?: boolean) => void } | null } = { search: null };
  return {
    app,
    panel: { filePath: '', confirmLeave: vi.fn(), open: vi.fn() },
    jsonl,
    menu: { remove: vi.fn() },
    showContextMenu: vi.fn(),
    hideProjectChrome: vi.fn(),
    noteScreen: vi.fn(),
    closeSessionOverview: vi.fn(),
    selectProject: vi.fn(),
    alertOnTarget: vi.fn(),
    confirmOnTarget: vi.fn(),
  };
});

vi.mock('../../app/shell/state', async (actual) => ({ ...(await actual()), app: h.app }));
vi.mock('../../app/shell/core', async (actual) => ({ ...(await actual()), planPanel: () => h.panel }));
vi.mock('../transcript/jsonl-search', async (actual) => ({ ...(await actual()), getJsonlSearch: () => h.jsonl.search }));
vi.mock('../../ui/icons', async (actual) => {
  const icons = await actual<typeof import('../../ui/icons')>();
  return { ...icons, PICONS: { ...icons.PICONS, check: (size: number) => `<i class="check-${size}"></i>` } };
});
vi.mock('../../ui/context-menu', async (actual) => ({ ...(await actual()), showContextMenu: h.showContextMenu }));
vi.mock('../project-page/routing', async (actual) => ({ ...(await actual()), hideProjectChrome: h.hideProjectChrome }));
vi.mock('../projects/drawers-render', async (actual) => ({ ...(await actual()), selectProject: h.selectProject }));
vi.mock('../../app/nav/note-screen', async (actual) => ({ ...(await actual()), noteScreen: h.noteScreen }));
vi.mock('../overview/overview', async (actual) => ({ ...(await actual()), closeSessionOverview: h.closeSessionOverview }));
vi.mock('../../ui/overlay-target', async (actual) => ({ ...(await actual()), alertOnTarget: h.alertOnTarget, confirmOnTarget: h.confirmOnTarget }));
vi.mock('./plans-list', async (actual) => {
  const mod = await actual<typeof import('./plans-list')>();
  return { ...mod, loadPlanListPrefs: vi.fn(mod.loadPlanListPrefs) };
});

import { adoptPlanInto, clearPlanFilters, currentPlan, hideAllViewers, hidePlanViewer, hideViewerPanels, initPlans, loadPlans, markActivePlan, openPlan, planFilterMenuItems, planFilterSummary, renderPlans, setPlanListPref, setPlansSearchMatch, showPlanFilterMenu, syncPlanListControls } from './controller';
import { loadPlanListPrefs, PLAN_LIST_DEFAULTS } from './plans-list';
import type { Plan } from './plans-list';
import { planKey } from './plans-list';
import { replaceCachedPlans } from './page';
import { unchecked } from '../../../../testing/stand-in';
import { fieldsOf } from '../../../common/unknown-values';

const VIEWERS = ['placeholder', 'terminal-area', 'stats-viewer', 'memory-viewer', 'settings-viewer', 'process-viewer', 'jsonl-viewer', 'plan-viewer'];
const PAGE = [
  '<div class="sidebar-tab" data-tab="projects">Projects</div>',
  '<div id="plans-filters">',
  '  <select id="plans-group-select"></select>',
  '  <button id="plans-filter-btn" type="button">All plans</button>',
  '  <select id="plans-sort-select"></select>',
  '</div>',
  '<div id="plans-content"></div>',
  ...VIEWERS.map((id) => '<div id="' + id + '" style="display:block"></div>'),
].join('\n');

const NOW = Date.now();
const plan = (filename: string, extra: Partial<Plan> = {}): Plan => ({ filename, title: `Title ${filename}`, modified: new Date(NOW - 3600_000).toISOString(), ...extra });
const api = { getPlans: vi.fn(), adoptPlan: vi.fn(), readPlan: vi.fn() };
const setApi = (): void => {
  Object.assign(window, { api: api });
};
const shown = (id: string): string => must(document.getElementById(id)).style.display;
const text = (): string => must(document.getElementById('plans-content')).textContent;

beforeEach(() => {
  localStorage.clear();
  setHtml(document.body, PAGE);
  vi.clearAllMocks();
  h.app.cachedPlans = [];
  h.app.cachedProjectTreeAll = undefined;
  h.app.activeTab = 'plans';
  h.panel.filePath = '';
  h.panel.confirmLeave.mockResolvedValue(true);
  h.jsonl.search = null;
  h.menu = { remove: vi.fn() };
  h.showContextMenu.mockReturnValue(h.menu);
  h.confirmOnTarget.mockReturnValue(true);
  api.getPlans.mockResolvedValue([]);
  api.adoptPlan.mockResolvedValue({ ok: true, phases: 2 });
  api.readPlan.mockResolvedValue({ content: 'body', filePath: '/p/file.md' });
  setApi();
  initPlans();
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'api');
});

describe('plan-key and the page lookups', () => {
  test('a plan of another account is told by its folder', () => {
    expect(planKey({ filename: 'a.md' })).toBe('a.md');
    expect(planKey({ filename: 'a.md', dir: '/acct/plans' })).toBe('/acct/plans/a.md');
  });

  test('replaceCachedPlans fills the shell array in place and ignores a missing one', () => {
    const list = must(h.app.cachedPlans);
    replaceCachedPlans([plan('x.md'), plan('y.md')]);
    expect(h.app.cachedPlans).toBe(list);
    expect(list.map((p) => fieldsOf(p).filename)).toEqual(['x.md', 'y.md']);
    h.app.cachedPlans = undefined;
    expect(() => replaceCachedPlans([plan('z.md')])).not.toThrow();
    expect(h.app.cachedPlans).toBeUndefined();
  });
});

describe('the shown plan', () => {
  test('the accessors keep what is set, and initPlans clears it', () => {
    currentPlan.filename = 'f.md';
    currentPlan.filePath = '/p/f.md';
    currentPlan.content = 'text';
    expect([currentPlan.filename, currentPlan.filePath, currentPlan.content]).toEqual(['f.md', '/p/f.md', 'text']);
    initPlans();
    expect([currentPlan.filename, currentPlan.filePath, currentPlan.content]).toEqual(['', '', '']);
  });
});

describe('loading and drawing', () => {
  test('no plans from main shows the empty state', async () => {
    api.getPlans.mockResolvedValue(null);
    await loadPlans();
    expect(text()).toContain('No plans found in ~/.claude/plans/');
    expect(h.app.cachedPlans).toEqual([]);
  });

  test('a folder filter that names no plan any more is dropped and saved', async () => {
    localStorage.setItem('plans.filter.folder', '/gone/dir');
    initPlans();
    api.getPlans.mockResolvedValue([plan('a.md', { projectPath: '/work/a' })]);
    await loadPlans();
    expect(localStorage.getItem('plans.filter.folder')).toBe('all');
    expect(text()).toContain('Title a.md');
  });

  test('a draw before the shell has any plans, and a mark before any draw, do nothing wrong', () => {
    h.app.cachedPlans = undefined;
    h.app.cachedProjectTreeAll = {};
    renderPlans();
    expect(text()).toContain('No plans found');
    initPlans();
    must(document.getElementById('plans-content')).replaceChildren();
    markActivePlan('a.md');
    expect(text()).toBe('');
  });

  test('a search with no filter, then with filters, says why nothing shows', () => {
    h.app.cachedPlans = [plan('a.md')];
    setPlansSearchMatch(new Set(['other.md']));
    expect(text()).toContain('No plans match the search.');
    setPlanListPref('session', 'archived');
    expect(text()).toContain('No plan matches the search and these filters.');
    setPlansSearchMatch(null);
    expect(text()).toContain('No plan matches these filters.');
    clearPlanFilters();
    expect(text()).toContain('Title a.md');
  });

  test('the adopt targets are the active projects only, and none without a project tree', () => {
    h.app.cachedPlans = [plan('a.md', { projectId: 'p1' })];
    h.app.cachedProjectTreeAll = { projects: [{ id: 'p1', name: 'One', status: 'done' }] };
    renderPlans();
    expect(document.querySelector('.session-move-btn')).toBeNull();
    h.app.cachedProjectTreeAll = { projects: [{ id: 'p1', name: 'One', status: 'active' }] };
    renderPlans();
    expect(document.querySelector('.session-move-btn')).not.toBeNull();
  });

  test('a plan of another account shows its created date when sorted by it', () => {
    h.app.cachedPlans = [plan('a.md', { dir: '/acct', created: new Date(NOW - 86400_000).toISOString() })];
    setPlanListPref('sort', 'created');
    expect(must(document.querySelector('.session-meta')).textContent).toMatch(/^created /);
  });
});

describe('the Filter menu', () => {
  const find = (items: ReturnType<typeof planFilterMenuItems>, label: string) => must(items.find((i) => i.label === label));

  test('its submenus tick the current choice and pick through setPlanListPref', () => {
    h.app.cachedPlans = [plan('a.md', { projectId: 'p1', projectName: 'One', projectPath: '/w/one' })];
    setPlanListPref('project', 'p1');
    const items = planFilterMenuItems();
    const project = find(items, 'Project');
    expect(project.hint).toBe('One');
    expect(must(must(project.submenu).at(0)).icon).toBe('');
    expect(must(must(project.submenu).at(2)).icon).toContain('check-13');
    must(must(must(project.submenu).at(0)).onClick)();
    expect(localStorage.getItem('plans.filter.project')).toBe('all');
    must(must(must(find(planFilterMenuItems(), 'Date').submenu).at(1)).onClick)();
    expect(localStorage.getItem('plans.filter.date')).toBe('today');
    expect(find(planFilterMenuItems(), 'Date').hint).toBe('Today');
    expect(find(planFilterMenuItems(), 'Clear filters').disabled).toBe(false);
    must(find(planFilterMenuItems(), 'Clear filters').onClick)();
    expect(localStorage.getItem('plans.filter.date')).toBe('all');
    expect(find(planFilterMenuItems(), 'Clear filters').disabled).toBe(true);
  });

  test('a choice the lists no longer hold falls back to blank or to the raw value', () => {
    vi.mocked(loadPlanListPrefs).mockReturnValueOnce({ ...PLAN_LIST_DEFAULTS, project: 'ghost', folder: 'ghost', date: 'odd', session: 'odd' });
    initPlans();
    h.app.cachedPlans = [plan('a.md')];
    const items = planFilterMenuItems();
    expect(find(items, 'Project').hint).toBe('');
    expect(find(items, 'Folder').hint).toBe('');
    expect(find(items, 'Date').hint).toBe('');
    expect(find(items, 'Session').hint).toBe('');
    expect(planFilterSummary()).toBe('Project: ghost · Folder: ghost · odd · odd');
  });

  test('the summary lists each active filter by its label', () => {
    h.app.cachedPlans = [plan('a.md', { projectId: 'p1', projectName: 'One', projectPath: '/w/one' })];
    setPlanListPref('project', 'p1');
    setPlanListPref('folder', '/w/one');
    setPlanListPref('date', 'week');
    setPlanListPref('session', 'none');
    expect(planFilterSummary()).toBe('Project: One · Folder: w/one · Last 7 days · No session found');
    expect(must(document.getElementById('plans-filter-btn')).title).toBe(`Filtered by ${planFilterSummary()}`);
    expect(must(document.getElementById('plans-filter-btn')).textContent).toBe('Filters · 4');
  });

  test('the summary reads a shell without plans as empty', () => {
    h.app.cachedPlans = undefined;
    expect(planFilterSummary()).toBe('');
  });

  test('showing it marks the button open, closing it marks it closed and a quick click does not reopen it', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
    const button = must(document.getElementById('plans-filter-btn'));
    const removed = h.menu.remove;
    button.click();
    expect(h.showContextMenu).toHaveBeenCalledTimes(1);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const handle = unchecked<{ remove: () => void }>(Reflect.get(must(h.showContextMenu.mock.results.at(0)), 'value'));
    handle.remove();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(removed).toHaveBeenCalledTimes(1);
    button.click();
    expect(h.showContextMenu).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date(NOW + 400));
    button.click();
    expect(h.showContextMenu).toHaveBeenCalledTimes(2);
  });

  test('without the button nothing opens', () => {
    must(document.getElementById('plans-filter-btn')).remove();
    showPlanFilterMenu();
    expect(h.showContextMenu).not.toHaveBeenCalled();
  });
});

describe('the controls', () => {
  test('the Group and Sort selects save their choice', () => {
    const group = instance(document.getElementById('plans-group-select'), HTMLSelectElement);
    const sort = instance(document.getElementById('plans-sort-select'), HTMLSelectElement);
    expect(group.options).toHaveLength(4);
    group.value = 'date';
    group.dispatchEvent(new Event('change'));
    sort.value = 'title';
    sort.dispatchEvent(new Event('change'));
    expect(localStorage.getItem('plans.group')).toBe('date');
    expect(localStorage.getItem('plans.sort')).toBe('title');
    syncPlanListControls();
    expect(group.options).toHaveLength(4);
  });

  test('a page without the controls starts and syncs without them', () => {
    setHtml(document.body, '<div id="plans-content"></div>');
    expect(() => {
      initPlans();
      syncPlanListControls();
    }).not.toThrow();
  });

  test('before the document is parsed the controls wait for DOMContentLoaded', () => {
    Object.defineProperty(document, 'readyState', { value: 'loading', configurable: true });
    try {
      setHtml(document.body, PAGE);
      initPlans();
      const button = must(document.getElementById('plans-filter-btn'));
      expect(button.getAttribute('aria-expanded')).toBeNull();
      document.dispatchEvent(new Event('DOMContentLoaded'));
      expect(button.getAttribute('aria-expanded')).toBe('false');
    } finally {
      Reflect.deleteProperty(document, 'readyState');
    }
  });
});

describe('adopting and opening plans', () => {
  const project = { id: 'p1', name: 'Alpha' };

  test('a plan of another account is adopted with its folder, and the phases are told', async () => {
    h.app.activeTab = 'plans';
    await adoptPlanInto(project, plan('a.md', { dir: '/acct' }));
    expect(api.adoptPlan).toHaveBeenCalledWith('p1', 'a.md', { dir: '/acct' });
    expect(h.confirmOnTarget).toHaveBeenCalledWith('Adopted into Alpha: 2 phases added to its plan.\n\nOpen the project?');
    expect(h.selectProject).toHaveBeenCalledWith('p1', { tab: 'plan' });
  });

  test('one phase is singular, and a reply without a count says 0; the tab is clicked only when not on it', async () => {
    const tab = query(document, '.sidebar-tab');
    const clicked = vi.fn();
    tab.addEventListener('click', clicked);
    api.adoptPlan.mockResolvedValueOnce({ ok: true, phases: 1 });
    await adoptPlanInto(project, plan('a.md'));
    expect(api.adoptPlan).toHaveBeenLastCalledWith('p1', 'a.md');
    expect(h.confirmOnTarget).toHaveBeenLastCalledWith(expect.stringContaining('1 phase added'));
    expect(clicked).toHaveBeenCalledTimes(1);
    h.app.activeTab = 'projects';
    api.adoptPlan.mockResolvedValueOnce(undefined);
    await adoptPlanInto(project, plan('a.md'));
    expect(h.confirmOnTarget).toHaveBeenLastCalledWith(expect.stringContaining('0 phases added'));
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  test('an error is shown and a refused confirm opens nothing', async () => {
    api.adoptPlan.mockResolvedValueOnce({ error: 'no plan mode' });
    await adoptPlanInto(project, plan('a.md'));
    expect(h.alertOnTarget).toHaveBeenCalledWith('no plan mode');
    expect(h.confirmOnTarget).not.toHaveBeenCalled();
    h.confirmOnTarget.mockReturnValueOnce(false);
    await adoptPlanInto(project, plan('a.md'));
    expect(h.selectProject).not.toHaveBeenCalled();
  });

  test('without the sidebar tab the project is still opened', async () => {
    must(document.querySelector('.sidebar-tab')).remove();
    await adoptPlanInto(project, plan('a.md'));
    expect(h.selectProject).toHaveBeenCalledTimes(1);
  });

  test('the Adopt button of a row opens a menu of the active projects', () => {
    h.app.cachedPlans = [plan('a.md')];
    h.app.cachedProjectTreeAll = { projects: [{ id: 'p1', name: 'Alpha', status: 'active' }] };
    renderPlans();
    query(document, '.session-move-btn').click();
    const items = unchecked<{ head?: string; label?: string; onClick?: () => void }[]>(callsOf(h.showContextMenu)[0]?.[0]);
    expect(items.map((i) => i.head ?? i.label)).toEqual(['Adopt into project', 'Alpha']);
    must(must(items.at(1)).onClick)();
    expect(api.adoptPlan).toHaveBeenCalledWith('p1', 'a.md');
  });

  test('opening a plan of another account reads it by its folder and shows the viewer', async () => {
    h.app.cachedPlans = [plan('a.md', { dir: '/acct' })];
    renderPlans();
    query(document, '.plan-item').click();
    await vi.waitFor(() => expect(h.panel.open).toHaveBeenCalled());
    expect(api.readPlan).toHaveBeenCalledWith('a.md', '/acct');
    expect(h.panel.open).toHaveBeenCalledWith('Title a.md', '/p/file.md', 'body');
    expect(currentPlan.filename).toBe('/acct/a.md');
    expect(shown('plan-viewer')).toBe('flex');
    expect(shown('terminal-area')).toBe('none');
    expect(h.noteScreen).toHaveBeenCalledTimes(1);
  });

  test('the version read goes to the viewer, which holds a save to it', async () => {
    api.readPlan.mockResolvedValueOnce({ content: 'body', filePath: '/p/file.md', version: 'v1' });
    await openPlan(plan('a.md'));
    expect(h.panel.open).toHaveBeenCalledWith('Title a.md', '/p/file.md', 'body', { version: 'v1' });
  });

  test('leaving a plan with unsaved changes can be refused', async () => {
    h.panel.filePath = '/p/other.md';
    h.panel.confirmLeave.mockResolvedValueOnce(false);
    currentPlan.filename = 'other.md';
    await openPlan(plan('a.md'));
    expect(api.readPlan).not.toHaveBeenCalled();
    h.panel.confirmLeave.mockResolvedValueOnce(true);
    await openPlan(plan('a.md'));
    expect(api.readPlan).toHaveBeenCalledWith('a.md');
  });
});

describe('hiding the viewers', () => {
  test('the full-page viewers go, the terminal area comes back and the search closes', () => {
    const close = vi.fn();
    h.jsonl.search = { close };
    hideViewerPanels();
    expect(h.closeSessionOverview).toHaveBeenCalledWith('page');
    expect(close).toHaveBeenCalledWith(false);
    expect(shown('plan-viewer')).toBe('none');
    expect(shown('terminal-area')).toBe('');
    hideAllViewers();
    hidePlanViewer();
    expect(h.hideProjectChrome).toHaveBeenCalledTimes(2);
  });

  test('without a message search nothing is closed', () => {
    h.jsonl.search = null;
    expect(() => hideViewerPanels()).not.toThrow();
  });
});
