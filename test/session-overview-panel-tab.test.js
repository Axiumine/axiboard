// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions tab: the panel and the overview share the search and the choices.
const { read, panelSource, panelText, searchResults, model } = require('./helpers/session-overview-panel-rig');
const { withAppContainers } = require('../testing/golden/load-legacy');
const srcPaths = require('../testing/paths');
const { legacyScript, rendererScript } = require('../testing/renderer-classic');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

/** The source of a top-level function: from its header to its closing brace. */
function body(source, header) {
  const start = source.indexOf(header);
  assert.ok(start !== -1, `${header} not found`);
  return source.slice(start, source.indexOf('\n}\n', start) + 2);
}

const element = () => {
  const attributes = new Map();
  return {
    style: {},
    hidden: false,
    setAttribute(name, value) {
      attributes.set(name, String(value));
      if (name === 'hidden') this.hidden = true;
    },
    removeAttribute(name) {
      attributes.delete(name);
      if (name === 'hidden') this.hidden = false;
    },
    hasAttribute: (name) => attributes.has(name),
  };
};

// ---- The Sessions tab ----

// R22a: app.js's tab handler is app/shell/tabs.ts now: startTabs, as a classic script (it reads the page's globals by bare
// name, so the stubs of the context below are what it finds). startTabs also wires what followed the handler in app.js
// (initGridObservers, the sidebar toggle and resize, the keyboard shortcut, the xterm warm-up), so the context has those.
const tabsScript = rendererScript({ modules: ['app/shell/tabs'], names: ['startTabs'] });

/** The tab handler of app.js (app/shell/tabs.ts), with the panel's showOverviewTab stubbed. */
function tabs({ tab = 'projects' } = {}) {
  const calls = { overviewTab: 0, restored: 0, loaded: 0 };
  const buttons = ['projects', 'sessions', 'plans', 'memory', 'stats'].map((name) => {
    const listeners = [];
    return {
      ...element(),
      dataset: { tab: name },
      classList: { toggle() {}, add() {}, remove() {} },
      addEventListener: (type, fn) => {
        if (type === 'click') listeners.push(fn);
      },
      click: () => listeners.forEach((fn) => fn()),
    };
  });
  const overviewPanel = element();
  overviewPanel.hidden = true;
  const context = vm.createContext({
    console,
    Map,
    Set,
    Promise,
    document: {
      querySelectorAll: (selector) => (selector === '.sidebar-tab' ? buttons : []),
      querySelector: () => null,
      getElementById: (id) => (id === 'overview-panel' ? overviewPanel : { ...element(), addEventListener() {}, classList: { add() {}, remove() {} } }),
      addEventListener() {},
    },
    window: { addEventListener() {} },
    setTimeout: () => 0,
    initGridObservers() {},
    SIDEBAR_MIN_WIDTH: 344,
    localStorage: { getItem: () => null, setItem() {} },
    activeTab: tab,
    projectsChangedWhileAway: false,
    REMEMBERED_TABS: ['sessions', 'projects'],
    LAST_TAB_KEY: 'lastTab',
    searchInput: element(),
    searchBar: { ...element(), classList: { add() {}, remove() {} } },
    searchMatchIds: null,
    searchMatchProjectPaths: null,
    sidebarContent: element(),
    projectsContent: element(),
    plansContent: element(),
    agentsContent: element(),
    statsContent: element(),
    memoryContent: element(),
    sessionFilters: element(),
    filesFilters: null,
    plansFilters: null,
    donateBar: null,
    resetSearchExclusions() {},
    updateSearchActions() {},
    leaveProjectViews() {},
    restoreTerminalArea: () => {
      calls.restored++;
    },
    showOverviewTab: () => {
      calls.overviewTab++;
      overviewPanel.hidden = false;
    },
    renderProjectList() {},
    showProjectHome() {},
    loadPlans() {},
    loadFiles() {},
    restoreFilesEditor() {},
    loadStats() {},
    // showStatsPage and restoreTerminalArea are in the same module as the handler now: the real ones run, on these elements.
    placeholder: element(),
    terminalArea: element(),
    planViewer: element(),
    memoryViewer: element(),
    settingsViewer: element(),
    processViewer: element(),
    statsViewer: element(),
    loadProjects: () => {
      calls.loaded++;
      return Promise.resolve();
    },
  });
  vm.runInContext(tabsScript, context);
  vm.runInContext('startTabs()', context);
  const click = (name) => buttons.find((b) => b.dataset.tab === name).click();
  return { context, calls, click, overviewPanel };
}

test('the Sessions tab shows the panel and the overview, not the list', () => {
  const { context, calls, click, overviewPanel } = tabs();
  context.projectsChangedWhileAway = true;
  click('sessions');
  assert.equal(calls.overviewTab, 1);
  assert.equal(calls.restored, 0);
  assert.equal(overviewPanel.hidden, false);
  // The list, its combos and the shared search field stay out of sight.
  assert.equal(context.sidebarContent.style.display, 'none');
  assert.equal(context.sessionFilters.style.display, 'none');
  assert.equal(context.searchBar.style.display, 'none');
  // Changes seen while away are still caught up.
  assert.equal(calls.loaded, 1);
  assert.equal(context.projectsChangedWhileAway, false);

  // Every other tab hides the panel.
  for (const name of ['projects', 'plans', 'memory', 'stats']) {
    click('sessions');
    assert.equal(overviewPanel.hidden, false, name);
    click(name);
    assert.equal(overviewPanel.hidden, true, name);
  }

  // Clicked again while it is the sidebar's tab: the overview again, over
  // whatever covers it (a session's messages, a task's log), underline or not.
  // It is the one way back on screen: the panel has no button for it.
  click('sessions');
  const again = calls.overviewTab;
  click('sessions');
  assert.equal(calls.overviewTab, again + 1);
  assert.equal(calls.restored, 0);
  assert.ok(!panelText.includes('ovp-open'));

  // Back from a page over it (Task Manager, Global settings): the overview again.
  const before = calls.overviewTab;
  const underlined = { classList: { remove() {} } };
  context.document.querySelector = (selector) => (selector === '#sidebar-tabs .sidebar-tab.open.selected' ? underlined : null);
  context.document.querySelectorAll = (selector) => (selector === '#sidebar-tabs .sidebar-tab.selected' ? [underlined] : []);
  click('sessions');
  assert.equal(calls.overviewTab, before + 1);
  assert.equal(calls.restored, 0);

  // index.html's containers are React since R22a (app/shell/Containers.tsx): the page's markup is index.html with them
  // where they were (the frozen markup test/app-containers.test.js pins to the component).
  const html = withAppContainers(read('index.html'));
  const sidebar = html.slice(html.indexOf('<div id="sidebar">'), html.indexOf('<div id="sidebar-resize-handle">'));
  const searchBar = sidebar.indexOf('<div id="search-bar">');
  const overview = sidebar.indexOf('<div id="overview-panel" hidden></div>');
  assert.ok(searchBar !== -1 && overview > searchBar, 'the panel comes after #search-bar, in #sidebar');
  assert.ok(sidebar.includes('<div id="session-filters">'), '#session-filters stays: app.js looks it up');
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((match) => match[1]);
  // The panel is TypeScript now (R18a, views/overview/panel.ts), installed by the islands bundle.
  assert.ok(!scripts.includes('session-overview-panel.js'));
  assert.ok(fs.readFileSync(srcPaths.file('src/renderer/islands/index.tsx'), 'utf8').includes('installOverviewPanel();'));
  const head = html.slice(0, html.indexOf('</head>'));
  assert.ok(head.indexOf('<link rel="stylesheet" href="session-overview-panel.css">') > head.indexOf('href="session-overview.css"'));
});

/** showOverviewTab and refreshOverviewTab against stubs of the page and the sidebar. */
function overviewTab({ ready = true, unavailable = false } = {}) {
  const calls = { opened: 0, restored: 0, refreshed: 0, rendered: 0 };
  const overviewPanel = element();
  overviewPanel.hidden = true;
  const context = vm.createContext({
    console,
    Map,
    Set,
    Promise,
    JSON,
    setTimeout,
    clearTimeout,
    document: { addEventListener() {}, getElementById: (id) => (id === 'overview-panel' ? overviewPanel : null), querySelector: () => null },
    sessionOverviewReady: ready,
    sessionOverviewUnavailable: () => unavailable,
    openSessionOverview: () => {
      calls.opened++;
    },
    restoreTerminalArea: () => {
      calls.restored++;
    },
    refreshSessionOverview: () => {
      calls.refreshed++;
    },
    sidebarContent: element(),
    sessionFilters: element(),
    searchBar: element(),
  });
  context.window = context;
  vm.runInContext([searchResults, model, panelSource].join('\n'), context);
  context.renderOverviewPanel = () => {
    calls.rendered++;
  };
  context.loadOverviewClis = () => {};
  return { context, calls, overviewPanel, run: (code) => vm.runInContext(code, context) };
}

test('the Sessions tab opens the page only once the app is restored, and never in another window', () => {
  const ready = overviewTab();
  ready.run('showOverviewTab()');
  assert.deepEqual([ready.calls.opened, ready.calls.restored], [1, 0]);
  assert.equal(ready.overviewPanel.hidden, false);
  assert.equal(ready.context.sidebarContent.style.display, 'none');
  assert.equal(ready.context.sessionFilters.style.display, 'none');
  assert.equal(ready.context.searchBar.style.display, 'none');

  // During a start the tab shows what it always did; onAppRestored opens the page later.
  const starting = overviewTab({ ready: false });
  starting.run('showOverviewTab()');
  assert.deepEqual([starting.calls.opened, starting.calls.restored], [0, 1]);
  assert.equal(starting.overviewPanel.hidden, false);

  const projectWindow = overviewTab({ unavailable: true });
  projectWindow.run('showOverviewTab()');
  assert.equal(projectWindow.calls.opened, 0);
  assert.equal(projectWindow.overviewPanel.hidden, true);
});

test('refreshSidebar draws the page and the panel again', () => {
  // refreshSidebar is app/shell/sidebar-controls.ts now (R22a).
  const app = fs.readFileSync(srcPaths.file('src/renderer/app/shell/sidebar-controls.ts'), 'utf8');
  const refresh = body(app, 'export function refreshSidebar(');
  const lines = refresh.trim().split('\n');
  // (The panel's refreshOverviewTab, given to the sidebar's controls: app/shell/seams.ts.)
  assert.equal(lines[lines.length - 2].trim(), 'sidebarPage.overviewPanel.refreshOverviewTab();');

  const shown = overviewTab();
  shown.overviewPanel.hidden = false;
  shown.run('refreshOverviewTab()');
  assert.deepEqual([shown.calls.refreshed, shown.calls.rendered], [1, 1]);
  // The panel out of sight is not drawn; the page still is (it can stay over the Plans tab).
  const hidden = overviewTab();
  hidden.run('refreshOverviewTab()');
  assert.deepEqual([hidden.calls.refreshed, hidden.calls.rendered], [1, 0]);
});

test('a choice made on the page shows in the panel', () => {
  const calls = { page: [], panel: 0 };
  const context = vm.createContext({ localStorage: {} });
  // The overview (a module since R18a) defines its globals first; the stubs come after: its functions call each other through the page.
  vm.runInContext(legacyScript('session-overview.js'), context);
  Object.assign(context, {
    overviewPrefsKey: () => 'overview.prefs.v1',
    ensureOverviewPrefs: () => context.overviewPrefs,
    normalizeOverviewPrefs: (prefs) => prefs,
    saveOverviewPrefs() {},
    refreshSessionOverview: (options) => calls.page.push(options),
    refreshOverviewPanel: () => {
      calls.panel++;
    },
  });
  context.overviewPrefs = { filters: { status: 'running' }, group: { by: 'none' }, layout: { mode: 'grid-fit' } };
  // A filter chip's × (drawOverviewHeader) takes the filter off.
  vm.runInContext('setOverviewPrefs({ filters: { status: "all" } })', context);
  assert.equal(context.overviewPrefs.filters.status, 'all');
  assert.equal(calls.page.length, 1);
  assert.equal(calls.panel, 1);
});

test('the overview reads the search and what was left out of it', () => {
  const context = vm.createContext({
    Map,
    Set,
    Date,
    visibleSessionCount: 10,
    sessionMaxAgeDays: 3,
  });
  vm.runInContext(legacyScript('session-overview.js'), context);
  const ctx = () => vm.runInContext('overviewContext({ resort: false })', context);
  // Without the panel: no search, nothing left out.
  assert.equal(ctx().searchIds, null);
  assert.equal(ctx().leftOut.size, 0);
  vm.runInContext('var overviewSearch = null; var overviewLeftOut = new Set(["x"]);', context);
  assert.equal(ctx().searchIds, null);
  assert.deepEqual([...ctx().leftOut], ['x']);
  vm.runInContext('overviewSearch = { query: "api", ids: new Set(["a", "b"]) };', context);
  assert.deepEqual([...ctx().searchIds], ['a', 'b']);
});

test('Choose folder… adds a folder and goes on to start a session in it', () => {
  // It is the one way to add a folder from the tab: the panel has no button of its own for it.
  assert.ok(!panelText.includes('ovp-add'));
  assert.ok(!read('index.html').includes('add-project-btn'));
  // (the module calls its own functions through its `own` seam: own.name)
  assert.match(body(panelText, 'function showOverviewNewSession('), /label: 'Choose folder…',[\s\S]*showAddProjectDialog\(\{ onAdded: \(projectPath: string\) => own\.showOverviewNewSessionPopover\(own\.overviewFolderFor\(projectPath\), anchor\) }\)/);
  // The dialog is React now (views/dialogs/dialogs.tsx): the same entry point and the same flow.
  const dialogs = fs.readFileSync(srcPaths.file('src/renderer/views/dialogs/dialogs.tsx'), 'utf8');
  const dialog = body(dialogs, 'export function showAddProjectDialog(');
  assert.ok(dialog.startsWith('export function showAddProjectDialog({ onAdded }: { onAdded?: unknown } = {}): void {'), dialog.slice(0, 80));
  // R23e: loadProjects is imported from the app shell now (the same call, then the same hook).
  assert.match(dialogs, /await loadProjects\(\);\n\s+const added = latest\.current\.onAdded;\n\s+if \(isAddedCallback\(added\)\) added\(result\.projectPath \|\| projectPath\);/);
  assert.match(dialogs, /const isAddedCallback = .+ => typeof value === 'function';/);
});

test("the overview's New session popover stays inside the window", () => {
  const shown = [];
  const observers = [];
  const popover = { style: { left: '1500px' }, offsetWidth: 200 };
  const context = vm.createContext({
    document: { addEventListener() {}, querySelector: (selector) => (selector === '.new-session-popover' ? popover : null) },
    showNewSessionPopover: (folder, anchor) => shown.push([folder, anchor]),
    MutationObserver: class {
      constructor(callback) {
        observers.push(callback);
      }
      observe() {}
    },
  });
  context.window = context;
  context.innerWidth = 1592;
  vm.runInContext(panelSource, context);
  const folder = { projectPath: '/Users/demo/app' };
  const anchor = {};
  context.showOverviewNewSessionPopover(folder, anchor);
  assert.equal(shown.length, 1);
  assert.equal(shown[0][0], folder);
  assert.equal(shown[0][1], anchor);
  // Past the right edge: moved in, 8px from it.
  assert.equal(popover.style.left, '1384px');
  // Laid out again (main listed the CLIs): moved in again.
  popover.style.left = '1500px';
  popover.offsetWidth = 230;
  observers[0]();
  assert.equal(popover.style.left, '1354px');
  // One that fits stays where it is; in a window narrower than it, at 8px.
  popover.style.left = '400px';
  observers[0]();
  assert.equal(popover.style.left, '400px');
  context.innerWidth = 200;
  observers[0]();
  assert.equal(popover.style.left, '8px');

  // Every folder popover the overview opens goes through it.
  const menu = body(panelText, 'function showOverviewNewSession(');
  assert.ok(!menu.includes('showNewSessionPopover('));
  assert.ok(menu.includes('showOverviewNewSessionPopover('));
  assert.ok(!body(panelText, 'function buildOverviewPanel(').includes('showNewSessionPopover('));
  const groups = fs.readFileSync(srcPaths.file('src/renderer/views/overview/groups.ts'), 'utf8'); // TypeScript since R18b
  assert.ok(!groups.includes('showNewSessionPopover('));
});
