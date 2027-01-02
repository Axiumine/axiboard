// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { legacyScript, rendererScript } = require('../testing/renderer-classic');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { installProjectHelpers } = require('../testing/project-helpers-vm');

// Opening a session "normally" from the Session Overview (openSessionNormally)
// clicks the Projects tab, whose handler shows what the selected project
// remembers. Nothing but the session asked for may be shown on the way: showing
// another one clears its unread and needs-you marks. The real tab handler
// (the app shell's startTabs, app/shell/tabs.ts), project navigation (views/projects/helpers.ts, views/project-page/routing.ts), showSession
// (terminal-manager.js) and session-overview.js run here; the DOM is stubbed.

// The tab handlers (app/shell/tabs.ts, R22a; they were a slice of app.js): startTabs registers them, as the page's boot does.
// Its restoreTerminalArea and showStatsPage are the module's own (same-module calls), as they were app.js's.
const tabsScript = rendererScript({ modules: ['app/shell/tabs'], names: ['startTabs'] });
// showRememberedProjectView and showProjectHome (src/renderer/views/project-page/routing.ts, R20b), as the classic script
// declared them: they find the rest of the page (the project helpers, the stubs below) on window when called.
const projects = rendererScript({ modules: ['views/project-page/routing'], names: ['showRememberedProjectView', 'showProjectHome'] });
// showSession (src/renderer/terminal/terminal-manager.ts), as the classic script declared it.
const terminal = require('../testing/terminal-classic').terminalScript({ names: ['showSession'] });
// The model is TypeScript now (R18a): the classic script that stands for the deleted one, whole.
const model = legacyScript('session-overview-model.js');
// The overview is TypeScript now (R18a): the classic script that stands for the deleted one, whole.
const overview = legacyScript('session-overview.js');

function classes() {
  const set = new Set();
  return {
    add: (...names) => names.forEach((n) => set.add(n)),
    remove: (...names) => names.forEach((n) => set.delete(n)),
    toggle: (name, on = !set.has(name)) => {
      if (on) set.add(name);
      else set.delete(name);
      return on;
    },
    contains: (name) => set.has(name),
  };
}

const element = () => ({ style: {}, hidden: false, dataset: {}, classList: classes(), addEventListener() {}, setAttribute() {} });

const PROJECT_P = { id: 'p', name: 'Demo', root: '/Users/demo/app', folders: [] };
const PROJECT_Q = { id: 'q', name: 'Other', root: '/Users/demo/other', folders: [] };

/**
 * The main window with the overview open on the Sessions tab, project `selected`
 * chosen in the Projects tab and remembering session `remembered` on its Session tab.
 */
function harness({ selected = 'p', remembered = 'b', away = false, tab = 'sessions', realUnmount = false } = {}) {
  const calls = { cleared: [], shown: [], loaded: 0, home: 0, overviewPages: 0 };
  const tabs = ['projects', 'sessions', 'plans', 'memory', 'stats'].map((name) => {
    const listeners = [];
    return {
      ...element(),
      dataset: { tab: name },
      closest: () => null,
      addEventListener: (type, fn) => {
        if (type === 'click') listeners.push(fn);
      },
      // A click the app presses by itself: not of the user, so a sidebar that is a column takes it as any other.
      click: () => listeners.forEach((fn) => fn({ isTrusted: false })),
    };
  });
  let ready = null;
  const document = {
    addEventListener: (type, fn) => {
      if (type === 'DOMContentLoaded') ready = fn;
    },
    querySelectorAll: (selector) => (selector === '.sidebar-tab' ? tabs : []),
    querySelector: (selector) => {
      const name = selector.match(/^\.sidebar-tab\[data-tab="(\w+)"]$/)?.[1];
      return name ? tabs.find((t) => t.dataset.tab === name) : null;
    },
    // startTabs also wires the sidebar's collapse button and resize handle.
    getElementById: (id) => (id.startsWith('sidebar') ? { style: {}, classList: classes(), addEventListener() {} } : null),
  };
  const sessions = {
    a: { sessionId: 'a', projectPath: '/Users/demo/app', projectId: 'p' },
    a2: { sessionId: 'a2', projectPath: '/Users/demo/other', projectId: 'q' },
    solo: { sessionId: 'solo', projectPath: '/Users/demo/loose' },
    b: { sessionId: 'b', projectPath: '/Users/demo/app', projectId: 'p' },
    c: { sessionId: 'c', projectPath: '/Users/demo/other', projectId: 'q' },
  };
  // showSession fits the terminal it shows (its own fitAndScroll): a frame that never comes.
  const terminalEntry = (session) => ({ session, element: element(), terminal: { focus() {}, buffer: { active: { viewportY: 0, baseY: 0 } } } });
  const context = vm.createContext({
    console,
    Map,
    Set,
    WeakSet,
    JSON,
    Promise,
    document,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    // the app shell (app/shell)
    activeTab: tab,
    activeSessionId: null,
    projectsChangedWhileAway: away,
    REMEMBERED_TABS: ['sessions', 'projects'],
    LAST_TAB_KEY: 'lastTab',
    searchInput: element(),
    searchBar: element(),
    searchMatchIds: null,
    searchMatchProjectPaths: null,
    sidebarContent: element(),
    projectsContent: { ...element(), querySelectorAll: () => [] },
    plansContent: element(),
    agentsContent: element(),
    memoryContent: element(),
    filesFilters: null,
    plansFilters: null,
    sessionFilters: element(),
    donateBar: null,
    placeholder: element(),
    terminalsEl: element(),
    terminalHeader: element(),
    terminalArea: element(),
    gridViewActive: false,
    openSessions: new Map(Object.values(sessions).map((s) => [s.sessionId, terminalEntry(s)])),
    sessionMap: new Map(Object.values(sessions).map((s) => [s.sessionId, s])),
    cachedProjectTree: { projects: [PROJECT_P, PROJECT_Q] },
    cachedProjectTreeAll: { projects: [PROJECT_P, PROJECT_Q] },
    resetSearchExclusions() {},
    updateSearchActions() {},
    restoreTerminalArea() {},
    initGridObservers() {},
    setTimeout() {},
    // A click on a tab closes the list open over the page, and its timer with it.
    clearTimeout() {},
    loadPlans() {},
    loadFiles() {},
    showStatsPage() {},
    loadProjects: () => {
      calls.loaded++;
      return Promise.resolve();
    },
    setActiveSession: (id) => {
      context.activeSessionId = id;
    },
    clearNotifications: (id) => calls.cleared.push(id),
    // the project page (views/project-page), around the functions taken from it
    projectsUi: { selectedProjectId: selected, navigationByProject: new Map(), trackByProject: {}, working: false },
    saveProjectsUi() {},
    renderProjectList() {},
    leaveProjectViews() {},
    hideAllViewers() {},
    showProjectOverview: () => {
      calls.overviewPages++;
    },
    // terminal-manager.js, around showSession
    hidePlanViewer() {},
    showTerminalHeader() {},
    fitAndScroll() {},
    onSessionShown() {},
    requestAnimationFrame() {},
    // session-overview.js, for its real unmount
    addEventListener() {},
    removeEventListener() {},
    clearInterval() {},
    cancelAnimationFrame() {},
  });
  context.window = context;
  // The tab table, isPathInside, findTreeProject, selectedProject, projectForSession and the navigation helpers
  // (setProjectTab ... showTabSession), now views/projects/helpers.ts.
  installProjectHelpers(context);
  vm.runInContext([projects, terminal, model].join('\n'), context);
  // Every showSession that gets past the overview's routing reaches this one.
  const realShowSession = context.showSession;
  context.showSession = (id) => {
    calls.shown.push(id);
    return realShowSession(id);
  };
  vm.runInContext(`${tabsScript}\nstartTabs();`, context);
  context.loadOverviewPrefs = () => ({});
  vm.runInContext(overview, context);
  ready();
  if (remembered) vm.runInContext(`rememberProjectSession(projectsUi.selectedProjectId, ${JSON.stringify(remembered)});`, context);
  // The overview is open; mounting it needs a real page. Unmounting it with no
  // card drawn (`realUnmount`) does not.
  vm.runInContext(`overviewLifecycle = createOverviewLifecycle({ mount() {}, unmount: ${realUnmount ? 'unmountSessionOverview' : '() => {}'} }); overviewLifecycle.open();`, context);
  assert.equal(vm.runInContext('isSessionOverviewOpen()', context), true);
  const run = (code) => vm.runInContext(code, context);
  return { context, calls, run };
}

test('opening a session from the overview shows and clears only that session', () => {
  for (const { label, selected, remembered, open, project } of [
    { label: 'same project', selected: 'p', remembered: 'b', open: 'a', project: 'p' },
    { label: 'another project', selected: 'p', remembered: 'b', open: 'a2', project: 'q' },
    { label: 'no project', selected: 'q', remembered: 'c', open: 'solo', project: null },
  ]) {
    const { context, calls, run } = harness({ selected, remembered });
    run(`openSessionNormally(${JSON.stringify(open)})`);
    assert.deepEqual(calls.cleared, [open], label);
    assert.deepEqual(calls.shown, [open], label);
    assert.equal(context.activeTab, 'projects', label);
    assert.equal(context.activeSessionId, open, label);
    assert.equal(run('isSessionOverviewOpen()'), false, label);
    if (project) {
      // The Projects tab is on the session's project, its Session tab on this session.
      assert.equal(context.projectsUi.selectedProjectId, project, label);
      assert.deepEqual({ ...run(`projectNavigation(${JSON.stringify(project)})`) }, { tab: 'session', sessionId: open }, label);
    } else {
      // A session with no project leaves the selected project and what it remembers alone.
      assert.equal(context.projectsUi.selectedProjectId, selected, label);
      assert.deepEqual({ ...run(`projectNavigation(${JSON.stringify(selected)})`) }, { tab: 'session', sessionId: remembered }, label);
      assert.equal(calls.overviewPages, 0, label);
    }
  }
});

test('changes seen while away are caught up without showing the remembered session later', async () => {
  for (const open of ['a', 'solo']) {
    const { context, calls, run } = harness({ selected: 'q', remembered: 'c', away: true, tab: 'plans' });
    run(`openSessionNormally(${JSON.stringify(open)})`);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(calls.loaded, 1, open);
    assert.equal(context.projectsChangedWhileAway, false, open);
    assert.deepEqual(calls.cleared, [open], open);
    assert.deepEqual(calls.shown, [open], open);
  }
});

test('the Projects tab already open still shows the session once', () => {
  const { calls, run } = harness({ selected: 'p', remembered: 'b', tab: 'projects' });
  run('openSessionNormally("a")');
  assert.deepEqual(calls.cleared, ['a']);
  assert.deepEqual(calls.shown, ['a']);
});

test('closing onto a page with no session leaves no session header behind', () => {
  // The Projects tab with no project selected shows the placeholder. Every
  // terminal went back out of view with the page, so the single view's header
  // must go too.
  const { context, run } = harness({ selected: null, remembered: null, realUnmount: true });
  // The start showed the active session (showSession) before the page opened over it.
  context.terminalHeader.style.display = '';
  // hideAllViewers closes the page (hideViewerPanels' hook).
  context.hideAllViewers = () => run("closeSessionOverview('page')");
  context.document.querySelector('.sidebar-tab[data-tab="projects"]').click();
  assert.equal(context.activeTab, 'projects');
  assert.equal(run('isSessionOverviewOpen()'), false);
  assert.equal(context.placeholder.style.display, '');
  assert.equal(context.terminalHeader.style.display, 'none');
});

// Settings, Folder settings and the Task Manager close the page ('page') when
// they open over it, and on Close restore what they think they covered: on the
// Sessions tab that is the page, not the empty terminal area under a stale
// header (settings-panel.js closeSettingsViewer, process-viewer.js
// closeProcessViewer call reopenCoveredOverview first).
test('closing a page that covered the overview on the Sessions tab opens the overview again', () => {
  const { context, run } = harness({ realUnmount: true });
  run('sessionOverviewReady = true');
  run("closeSessionOverview('page')");
  assert.equal(run('isSessionOverviewOpen()'), false);
  assert.equal(run('reopenCoveredOverview()'), true, 'the viewer has nothing more to restore');
  assert.equal(run('isSessionOverviewOpen()'), true);
  // Open, it is covered by nothing: a viewer closing now restores what it covered.
  assert.equal(run('reopenCoveredOverview()'), false);

  // Covered on the Sessions tab, closed after the user went to another tab: that tab stays.
  run("closeSessionOverview('page')");
  context.activeTab = 'projects';
  assert.equal(run('reopenCoveredOverview()'), false);
  assert.equal(run('isSessionOverviewOpen()'), false);
  context.activeTab = 'sessions';
  assert.equal(run('reopenCoveredOverview()'), false, 'asked once');

  // Left for a session, the page was not covered.
  run('openSessionOverview()');
  run('openSessionNormally("a")');
  context.activeTab = 'sessions';
  assert.equal(run('reopenCoveredOverview()'), false);

  // A task's log shown in the Sessions tab stays when a viewer over it closes.
  run('openSessionOverview()');
  run("closeSessionOverview('page')");
  context.activeTaskView = { projectPath: '/Users/demo/app', label: 'build' };
  assert.equal(run('reopenCoveredOverview()'), false);
});

test('a session shown from outside while another page covers the overview opens in the Projects tab', () => {
  const { context, calls, run } = harness({ realUnmount: true });
  run('sessionOverviewReady = true');
  // The Task Manager covers the page; a session is picked in it.
  run("closeSessionOverview('page')");
  run('showSession("a")');
  assert.equal(context.activeTab, 'projects');
  assert.deepEqual(calls.shown, ['a']);
  assert.deepEqual(calls.cleared, ['a']);
  assert.equal(context.projectsUi.selectedProjectId, 'p');
  assert.deepEqual({ ...run('projectNavigation("p")') }, { tab: 'session', sessionId: 'a' });
  assert.equal(run('isSessionOverviewOpen()'), false);

  // On the Projects tab, a session shows as it always did.
  run('showSession("c")');
  assert.deepEqual(calls.shown, ['a', 'c']);
  assert.equal(context.activeTab, 'projects');
});

test('during a start the Sessions tab shows a session as it always did', () => {
  const { context, calls, run } = harness({ realUnmount: true });
  run("closeSessionOverview('page')");
  // onAppRestored has not run yet: the start's own showSession.
  run('showSession("a")');
  assert.deepEqual(calls.shown, ['a']);
  assert.equal(context.activeTab, 'sessions');
});
