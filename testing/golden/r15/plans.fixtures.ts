// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios the Plans tab (legacy/plans-memory-view.js over plans-list.js)
// is captured and compared with: made-up demo plans and the steps to drive the
// tab, written once against an abstract Driver. The legacy capture
// (plans.capture.test.ts) runs them on the legacy scripts and writes the
// goldens; the TypeScript/React twin (src/renderer/views/plans/plans.golden.test.tsx)
// runs the same steps and must match them.
/// <reference lib="dom" />

/** The environment the golden harness gives (createEnv + interactions); only what the steps use. */
export interface Env {
  window: Window & Record<string, unknown>;
  fake: { take(): unknown[] };
  dialogs: unknown[];
  console: unknown[];
  html(selector: string): string;
  eval(code: string): unknown;
  click(selector: string): Promise<unknown>;
  change(selector: string, value: string): Promise<unknown>;
  tick(ms: number): Promise<void>;
  run<T>(fn: (win: Window & Record<string, unknown>) => T): Promise<T>;
}

export interface Driver {
  env: Env;
  /** A page function by its global name, as a legacy caller calls it; awaited. */
  call(name: string, ...args: unknown[]): Promise<unknown>;
  click(selector: string): Promise<void>;
  change(selector: string, value: string): Promise<void>;
  tick(ms: number): Promise<void>;
  /** Assign a lexical global of the page (cachedProjectTreeAll, jsonlSearch...) from JSON. */
  set(name: string, value: unknown): void;
  /** Run code in the page. */
  evalPage(code: string): unknown;
  /** The items the context menu was last shown with. */
  menu(): unknown[];
  /** Click the item at `path` (labels, through submenus) of the last menu. */
  pick(...path: string[]): Promise<void>;
  /** Close the last menu the way the context menu does (calls menu.remove). */
  closeMenu(): Promise<void>;
  /** Record the tab's HTML, the controls, the viewers, storage, effects, api calls and dialogs since the last snap. */
  snap(label: string): void;
  /** Record a value in the steps. */
  record(label: string, value: unknown): void;
}

export interface Scenario {
  results?: Record<string, unknown>;
  localStorage?: Record<string, string>;
  confirm?: boolean;
  run: (d: Driver) => Promise<void>;
}

export const NOW = Date.UTC(2026, 0, 1, 12, 0, 0);
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const ago = (ms: number): string => new Date(NOW - ms).toISOString();

export interface DemoPlan {
  filename: string;
  title: string;
  modified: string;
  created?: string;
  projectId?: string | null;
  projectName?: string | null;
  projectPath?: string | null;
  sessionId?: string | null;
  archived?: boolean;
}

export const PLANS: DemoPlan[] = [
  { filename: 'shop-plan.md', title: 'Checkout <flow> & cart', modified: ago(HOUR), created: ago(3 * DAY), projectId: 'p1', projectName: 'Demo <shop>', projectPath: '/work/demo/shop', sessionId: 's1', archived: false },
  { filename: 'api-plan.md', title: 'API v2 redesign', modified: ago(26 * HOUR), created: ago(10 * DAY), projectId: 'p1', projectName: 'Demo <shop>', projectPath: '/work/demo/shop/api', sessionId: 's2', archived: false },
  { filename: 'blog.md', title: 'Blog outline', modified: ago(3 * DAY), created: ago(40 * DAY), projectId: 'p2', projectName: 'Blog', projectPath: '/work/demo/blog', sessionId: 's3', archived: true },
  { filename: 'zeta.md', title: 'zeta notes', modified: ago(5 * DAY), created: ago(6 * DAY), projectId: 'p2', projectName: 'Blog', projectPath: '/work/demo/blog/docs', sessionId: 's5', archived: false },
  { filename: 'orphan.md', title: 'Orphan idea', modified: ago(20 * DAY), created: ago(21 * DAY), projectId: null, projectName: null, projectPath: '/work/old/idea', sessionId: 's4', archived: false },
  { filename: 'lost.md', title: 'A plan nobody owns', modified: ago(45 * DAY) },
];

export const PROJECTS = {
  projects: [
    { id: 'p1', name: 'Demo <shop>', status: 'active' },
    { id: 'p2', name: 'Blog', status: 'active' },
    { id: 'p3', name: 'Old one', status: 'done' },
  ],
};

/** The tab's markup of index.html (the part the scripts look up), with the other viewers of the main area. */
export function pageHtml(scripts: string[] = []): string {
  return `<!doctype html><html><body>
<div id="sidebar-tabs"><button class="sidebar-tab" data-tab="sessions">Sessions</button><button class="sidebar-tab" data-tab="projects">Projects</button></div>
<div id="plans-filters" style="display:none;">
  <select id="plans-group-select" class="session-filter-select" title="Group the plans by" aria-label="Group plans by"></select>
  <button id="plans-filter-btn" class="session-filter-select" type="button" title="Filter the plans" aria-label="Filter plans" aria-haspopup="menu">All plans</button>
  <select id="plans-sort-select" class="session-filter-select" title="Sort the plans by" aria-label="Sort plans by"></select>
</div>
<div id="plans-content"></div>
<div id="placeholder" style="display:block"></div>
<div id="terminal-area" style="display:block"></div>
<div id="stats-viewer" style="display:block"></div>
<div id="memory-viewer" style="display:block"></div>
<div id="settings-viewer" style="display:block"></div>
<div id="process-viewer" style="display:block"></div>
<div id="jsonl-viewer" style="display:block"></div>
<div id="plan-viewer" style="display:none"></div>
${scripts.map(src => `<script src="${src}"></script>`).join('\n')}
</body></html>`;
}

/**
 * What the page's other scripts give plans-memory-view.js (app.js' lexical
 * globals and functions of other files), recorded instead of run. Runs in the
 * page before the code under test, on both sides.
 */
export const PAGE_STUBS = `
window.__effects = [];
window.__menu = [];
window.__log = (what, detail) => window.__effects.push({ what, detail });
let cachedPlans = [];
let cachedProjectTreeAll = { projects: [] };
let activeTab = 'plans';
let jsonlSearch = null;
const plansContent = document.getElementById('plans-content');
const planViewer = document.getElementById('plan-viewer');
const placeholder = document.getElementById('placeholder');
const terminalArea = document.getElementById('terminal-area');
const statsViewer = document.getElementById('stats-viewer');
const memoryViewer = document.getElementById('memory-viewer');
const settingsViewer = document.getElementById('settings-viewer');
const processViewer = document.getElementById('process-viewer');
const jsonlViewer = document.getElementById('jsonl-viewer');
const planPanel = {
  filePath: '',
  leave: true,
  async confirmLeave() { window.__log('planPanel.confirmLeave', { leave: this.leave }); return this.leave; },
  open(title, filePath, content) { this.filePath = filePath; window.__log('planPanel.open', { title, filePath, content }); },
};
const PICONS = new Proxy({}, { get: (_t, name) => size => '<i class="picon-' + String(name) + '-' + size + '"></i>' });
window.showContextMenu = (items, options) => {
  window.__menu = items;
  window.__log('showContextMenu', { items: items.length, anchor: options && options.anchor ? options.anchor.id || options.anchor.className : null });
  return { remove() { window.__log('menu.remove', {}); } };
};
window.hideProjectChrome = () => window.__log('hideProjectChrome', {});
window.noteScreen = () => window.__log('noteScreen', {});
window.closeSessionOverview = which => window.__log('closeSessionOverview', { which });
window.selectProject = (id, options) => window.__log('selectProject', { id, options });
document.querySelectorAll('.sidebar-tab').forEach(tab => tab.addEventListener('click', () => window.__log('tab click', { tab: tab.dataset.tab })));
`;

const VIEWERS = ['plan-viewer', 'placeholder', 'terminal-area', 'stats-viewer', 'memory-viewer', 'settings-viewer', 'process-viewer', 'jsonl-viewer'];

type Plain = (value: unknown) => unknown;

/** Run `scenario` on `env` (the legacy page, or the twin) and return its steps. */
export async function playScenario(env: Env, scenario: Scenario, plain: Plain): Promise<unknown[]> {
  const steps: unknown[] = [];
  const effects = (): unknown[] => plain((env.window.__effects as unknown[]).splice(0)) as unknown[];
  const find = (items: unknown[], path: string[]): Record<string, unknown> => {
    const item = items.find(i => (i as Record<string, unknown>).label === path[0]) as Record<string, unknown> | undefined;
    if (!item) throw new Error(`plans fixtures: no menu item "${path[0]}"`);
    return path.length > 1 ? find(item.submenu as unknown[], path.slice(1)) : item;
  };
  const d: Driver = {
    env,
    call: (name, ...args) => env.run(win => (win[name] as (...a: unknown[]) => unknown)(...args)),
    click: async selector => { await env.click(selector); },
    change: async (selector, value) => { await env.change(selector, value); },
    tick: ms => env.tick(ms),
    set: (name, value) => { env.eval(`${name} = ${JSON.stringify(value)}`); },
    evalPage: code => env.eval(code),
    menu: () => env.window.__menu as unknown[],
    pick: async (...path) => {
      const item = find(env.window.__menu as unknown[], path);
      await env.run(() => (item.onClick as () => void)());
    },
    closeMenu: async () => {
      // The page's context menu removes itself through the remove it was handed back.
      await env.run(() => { (env.window.__lastMenu as { remove(): void }).remove(); });
    },
    snap: label => {
      const storage: Record<string, string | null> = {};
      for (const key of ['group', 'sort', 'filter.project', 'filter.folder', 'filter.date', 'filter.session']) storage[`plans.${key}`] = env.window.localStorage.getItem(`plans.${key}`);
      steps.push({
        label,
        html: env.html('#plans-content'),
        controlsHtml: env.html('#plans-filters'),
        viewers: Object.fromEntries(VIEWERS.map(id => [id, (env.window.document.getElementById(id) as HTMLElement).style.display])),
        storage,
        activePlan: env.eval('typeof currentPlanFilename === "undefined" ? null : [currentPlanFilename, currentPlanFilePath, currentPlanContent]'),
        effects: effects(),
        calls: plain(env.fake.take()),
        dialogs: plain(env.dialogs.splice(0)),
        console: plain(env.console.splice(0)),
        menu: plain(env.window.__menu),
      });
    },
    record: (label, value) => { steps.push({ label, value: plain(value) }); },
  };
  // The last menu's handle: the stub hands back { remove }, which the page wraps.
  env.eval('window.showContextMenu = (function (inner) { return function (items, options) { const menu = inner(items, options); window.__lastMenu = menu; return menu; }; })(window.showContextMenu)');
  await scenario.run(d);
  return steps;
}

const PLAN_API = {
  getPlans: () => Promise.resolve(PLANS.map(p => ({ ...p }))),
  readPlan: (filename: string) => Promise.resolve({ content: `# ${filename}\n\n- [x] done\n- [ ] todo\n`, filePath: `/plans/${filename}` }),
  adoptPlan: () => Promise.resolve({ ok: true }),
};

const SELECT_GROUP = '#plans-group-select';
const SELECT_SORT = '#plans-sort-select';
const FILTER_BTN = '#plans-filter-btn';

export const SCENARIOS: Record<string, () => Scenario> = {
  'initial-controls-and-empty-tab': () => ({
    results: PLAN_API,
    run: async d => {
      d.snap('before any load');
    },
  }),
  'saved-choices-are-restored': () => ({
    results: PLAN_API,
    localStorage: { 'plans.group': 'folder', 'plans.sort': 'title', 'plans.filter.project': 'p1', 'plans.filter.date': 'month', 'plans.filter.session': 'nonsense' },
    run: async d => {
      d.snap('controls from storage');
      await d.call('loadPlans');
      d.snap('list from storage');
    },
  }),
  'no-plans-found': () => ({
    results: { ...PLAN_API, getPlans: () => Promise.resolve([]) },
    run: async d => {
      await d.call('loadPlans');
      d.snap('empty');
      await d.call('setPlansSearchMatch', new Set(['x.md']));
      d.snap('empty with a search');
    },
  }),
  'grouped-by-project': () => ({
    results: PLAN_API,
    run: async d => {
      await d.call('loadPlans');
      d.snap('default: by project, last edited');
      d.record('cachedPlans', d.evalPage('cachedPlans.map(p => p.filename)'));
    },
  }),
  'groups-and-sorts': () => ({
    results: PLAN_API,
    run: async d => {
      await d.call('loadPlans');
      await d.change(SELECT_GROUP, 'folder');
      d.snap('by folder');
      await d.change(SELECT_GROUP, 'date');
      d.snap('by date');
      await d.change(SELECT_SORT, 'oldest');
      d.snap('by date, oldest first');
      await d.change(SELECT_SORT, 'created');
      d.snap('by date, created');
      await d.change(SELECT_GROUP, 'none');
      d.snap('no groups, created');
      await d.change(SELECT_SORT, 'title');
      d.snap('no groups, title');
      await d.change(SELECT_GROUP, 'project');
      d.snap('by project, title');
      await d.change(SELECT_GROUP, 'folder');
      d.snap('by folder, title');
      await d.change(SELECT_GROUP, 'bogus');
      d.snap('a value that is not offered goes back to the default');
    },
  }),
  'collapsed-groups': () => ({
    results: PLAN_API,
    run: async d => {
      await d.call('loadPlans');
      await d.click('.plan-group .project-header');
      d.snap('first group closed');
      await d.change(SELECT_SORT, 'oldest');
      d.snap('still closed after a redraw');
      await d.change(SELECT_GROUP, 'folder');
      d.snap('other grouping, other keys');
      await d.change(SELECT_GROUP, 'project');
      d.snap('back: the first group is still closed');
      await d.click('.plan-group .project-header');
      d.snap('opened again');
      await d.call('loadPlans');
      d.snap('a new visit keeps the closed groups');
    },
  }),
  'filter-menu': () => ({
    results: PLAN_API,
    run: async d => {
      await d.call('loadPlans');
      await d.click(FILTER_BTN);
      d.snap('menu open');
      await d.pick('Project', 'Blog');
      d.snap('project filter: Blog');
      await d.click(FILTER_BTN);
      d.snap('menu with one filter');
      await d.pick('Date', 'Last 7 days');
      d.snap('plus last 7 days');
      await d.pick('Session', 'Session archived');
      d.snap('plus archived sessions');
      await d.pick('Folder', 'demo/blog');
      d.snap('plus the blog folder');
      await d.pick('Clear filters');
      d.snap('cleared');
    },
  }),
  'filter-menu-open-close': () => ({
    results: PLAN_API,
    run: async d => {
      await d.call('loadPlans');
      await d.click(FILTER_BTN);
      d.snap('opened');
      await d.closeMenu();
      d.snap('closed (aria-expanded)');
      await d.click(FILTER_BTN);
      d.snap('click right after the close does not open it again');
      await d.tick(400);
      await d.click(FILTER_BTN);
      d.snap('later, it opens');
    },
  }),
  'filters-hide-everything': () => ({
    results: PLAN_API,
    run: async d => {
      await d.call('loadPlans');
      await d.click(FILTER_BTN);
      await d.pick('Session', 'No session found');
      await d.pick('Date', 'Today');
      d.snap('nothing matches the filters');
      await d.click('.plans-clear-filters');
      d.snap('Clear filters in the empty state');
      await d.call('setPlansSearchMatch', new Set(['lost.md']));
      d.snap('only the plan nobody owns');
      await d.pick('Date', 'Today');
      d.snap('search and filters, nothing');
      await d.call('setPlansSearchMatch', new Set());
      d.snap('empty search, filters still on');
      await d.click('.plans-clear-filters');
      d.snap('empty search alone');
      await d.call('setPlansSearchMatch', null);
      d.snap('search cleared');
    },
  }),
  'search-match': () => ({
    results: PLAN_API,
    run: async d => {
      await d.call('loadPlans');
      await d.call('setPlansSearchMatch', new Set(['api-plan.md', 'blog.md', 'unknown.md']));
      d.snap('two plans match');
      await d.call('loadPlans');
      d.snap('a new visit starts without a search');
    },
  }),
  'saved-project-filter-is-pruned': () => ({
    results: PLAN_API,
    localStorage: { 'plans.filter.project': 'gone', 'plans.filter.folder': '/work/demo/blog' },
    run: async d => {
      d.snap('before the plans are known');
      await d.call('loadPlans');
      d.snap('the missing project is dropped, the folder stays');
    },
  }),
  'open-a-plan': () => ({
    results: PLAN_API,
    run: async d => {
      await d.call('loadPlans');
      await d.click('.plan-item[data-filename="api-plan.md"]');
      d.snap('opened');
      await d.click('.plan-item[data-filename="blog.md"]');
      d.snap('another plan: the viewer has no unsaved changes');
      d.evalPage("planPanel.leave = false");
      await d.click('.plan-item[data-filename="shop-plan.md"]');
      d.snap('unsaved changes: stay on the plan');
      await d.click('.plan-item[data-filename="blog.md"]');
      d.snap('the plan shown again asks nothing');
      d.evalPage("planPanel.leave = true");
      await d.change(SELECT_SORT, 'title');
      d.snap('a redraw keeps the shown plan marked');
      await d.call('markActivePlan', 'zeta.md');
      d.snap('marked by hand');
    },
  }),
  'adopt-into-a-project': () => ({
    results: {
      ...PLAN_API,
      adoptPlan: (projectId: string, filename: string, options?: { replace?: boolean }) => Promise.resolve(
        filename === 'blog.md' ? { error: 'Disk is full' }
          : filename === 'zeta.md' && !options ? { exists: true, error: 'exists' }
            : { ok: true },
      ),
    },
    run: async d => {
      await d.call('loadPlans');
      d.snap('no project tree: no adopt buttons');
      d.set('cachedProjectTreeAll', PROJECTS);
      await d.call('loadPlans');
      d.snap('adopt buttons');
      await d.click('.plan-item[data-filename="api-plan.md"] .session-move-btn');
      d.snap('adopt menu');
      await d.pick('Blog');
      d.snap('adopted and opened');
      await d.click('.plan-item[data-filename="blog.md"] .session-move-btn');
      await d.pick('Blog');
      d.snap('an error is shown');
      await d.click('.plan-item[data-filename="zeta.md"] .session-move-btn');
      await d.pick('Demo <shop>');
      d.snap('a plan.md already there: replaced');
      d.set('activeTab', 'projects');
      await d.click('.plan-item[data-filename="lost.md"] .session-move-btn');
      await d.pick('Blog');
      d.snap('already on the Projects tab');
    },
  }),
  'adopt-declined': () => ({
    results: {
      ...PLAN_API,
      adoptPlan: (projectId: string, filename: string, options?: { replace?: boolean }) => Promise.resolve(filename === 'zeta.md' && !options ? { exists: true } : { ok: true }),
    },
    confirm: false,
    run: async d => {
      d.set('cachedProjectTreeAll', PROJECTS);
      await d.call('loadPlans');
      await d.click('.plan-item[data-filename="zeta.md"] .session-move-btn');
      await d.pick('Blog');
      d.snap('replacing declined');
      await d.click('.plan-item[data-filename="lost.md"] .session-move-btn');
      await d.pick('Blog');
      d.snap('opening the project declined');
    },
  }),
  'hide-viewers': () => ({
    results: PLAN_API,
    run: async d => {
      await d.call('loadPlans');
      await d.click('.plan-item[data-filename="api-plan.md"]');
      d.snap('plan shown');
      d.set('jsonlSearch', null);
      d.evalPage("jsonlSearch = { close(keep) { window.__log('jsonlSearch.close', { keep }); } }");
      await d.call('hideViewerPanels');
      d.snap('hideViewerPanels');
      await d.click('.plan-item[data-filename="blog.md"]');
      await d.call('hideAllViewers');
      d.snap('hideAllViewers');
      await d.click('.plan-item[data-filename="blog.md"]');
      await d.call('hidePlanViewer');
      d.snap('hidePlanViewer');
    },
  }),
};
