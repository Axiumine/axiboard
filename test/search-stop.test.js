// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { legacyScript, rendererScript } = require('../testing/renderer-classic');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');

// R22a: the search flow is in app/shell/sidebar-controls.ts now, run as a classic script (it reads the page's globals by
// bare name, so the context's stubs are what it finds). refreshSidebar is in the same module, so the real one runs here:
// its call to renderProjects is what the test counts as a refresh.
const flow = rendererScript({
  modules: ['app/shell/sidebar-controls', 'app/shell/search-actions-view'],
  names: ['resetSearchExclusions', 'leaveOutOfSearch', 'updateSearchActions', 'stopSearchResults', 'searchActionsView'],
});
const helpers = legacyScript('search-results.js');

/** The search bar's code against stubs: `shown` is what the visible tab rendered. */
function setup({ tab = 'sessions', shown = [], running = [], busy = [], confirm = true, query = 'api' } = {}) {
  const calls = { confirmed: [], stopped: [], refreshed: 0 };
  const context = vm.createContext({
    activeTab: tab,
    searchMatchIds: new Set(),
    localStorage: { getItem: () => (tab === 'sessions' ? '{"view":"sessions"}' : null), setItem() {} },
    searchExcluded: { query: null, sessions: new Set(), projects: new Set() },
    sidebarSearchShown: tab === 'sessions' ? shown : [],
    projectsUi: { searchShown: tab === 'projects' ? shown : [] },
    isSessionRunning: (id) => running.includes(id),
    sessionBusyState: new Map(busy.map((id) => [id, true])),
    searchInput: { value: ` ${query} ` },
    confirmStopWork: async (project, work, opts) => {
      calls.confirmed.push({ project, ids: work.sessions.map((s) => s.sessionId), busy: work.busy.length, where: opts.where });
      return confirm;
    },
    stopRunningWork: async (work) => {
      calls.stopped.push(...work.sessions.map((s) => s.sessionId));
    },
    cachedAllProjects: [],
    cachedProjects: [],
    showArchived: false,
    searchMatchProjectPaths: null,
    renderProjects: () => {
      calls.refreshed++;
    },
  });
  vm.runInContext(helpers + '\n' + flow, context);
  // R23b: the bar is React (SearchActions.tsx) drawing searchActionsView; the test reads what the view says each element shows.
  const view = () => context.searchActionsView.get();
  const bar = {
    get hidden() {
      return view().barHidden;
    },
  };
  const parts = {
    '#search-actions-count': {
      get textContent() {
        return view().details.count;
      },
    },
    '#search-restore-btn': {
      get hidden() {
        return view().details.restoreHidden;
      },
      get textContent() {
        return view().details.restoreText;
      },
    },
    '#search-stop-btn': {
      get disabled() {
        return view().details.stopDisabled;
      },
      get textContent() {
        return view().details.stopText;
      },
    },
  };
  return { context, bar, parts, calls };
}

test('the bar shows only while a session or project search is on', () => {
  const { context, bar } = setup({ tab: 'plans' });
  context.updateSearchActions();
  assert.equal(bar.hidden, true);
  const other = setup();
  other.context.searchMatchIds = null;
  vm.runInContext('searchMatchIds = null', other.context);
  other.context.updateSearchActions();
  assert.equal(other.bar.hidden, true);
});

test('the bar counts what is shown and offers Stop only for running sessions', () => {
  const shown = [{ sessionId: 'a' }, { sessionId: 'b' }, { sessionId: 'b' }];
  const { context, bar, parts } = setup({ shown, running: ['b'] });
  context.updateSearchActions();
  assert.equal(bar.hidden, false);
  assert.equal(parts['#search-actions-count'].textContent, '2 sessions');
  assert.equal(parts['#search-stop-btn'].textContent, 'Stop 1 running');
  assert.equal(parts['#search-stop-btn'].disabled, false);
  assert.equal(parts['#search-restore-btn'].hidden, true);

  const idle = setup({ shown: [{ sessionId: 'a' }] });
  idle.context.updateSearchActions();
  assert.equal(idle.parts['#search-stop-btn'].disabled, true);
  assert.equal(idle.parts['#search-stop-btn'].textContent, 'None running');
});

test('the Projects tab counts its own rows', () => {
  const { context, parts } = setup({ tab: 'projects', shown: [{ sessionId: 'p' }], running: ['p'] });
  context.updateSearchActions();
  assert.equal(parts['#search-stop-btn'].textContent, 'Stop 1 running');
});

test('the X leaves a result out until the query changes', () => {
  const { context, parts, calls } = setup({ shown: [{ sessionId: 'a' }] });
  context.resetSearchExclusions('api');
  context.leaveOutOfSearch({ sessionId: 'a' });
  context.leaveOutOfSearch({ projectId: 'p1' });
  assert.equal(calls.refreshed, 2);
  context.updateSearchActions();
  assert.equal(parts['#search-restore-btn'].hidden, false);
  assert.equal(parts['#search-restore-btn'].textContent, '2 left out');
  // The same query again (the titles toggle re-runs it) keeps what was left out.
  context.resetSearchExclusions('api');
  assert.equal(context.searchExcluded.sessions.size, 1);
  context.resetSearchExclusions('apis');
  assert.equal(context.searchExcluded.sessions.size + context.searchExcluded.projects.size, 0);
  context.leaveOutOfSearch({ sessionId: 'a' });
  context.resetSearchExclusions();
  assert.equal(context.searchExcluded.sessions.size, 0);
});

test('Stop asks once, then stops the running sessions shown, and nothing else', async () => {
  const shown = [{ sessionId: 'a' }, { sessionId: 'b' }, { sessionId: 'c' }];
  const { context, calls } = setup({ shown, running: ['a', 'c'], busy: ['c'] });
  await context.stopSearchResults();
  assert.deepEqual(JSON.parse(JSON.stringify(calls.confirmed)), [{ project: null, ids: ['a', 'c'], busy: 1, where: 'matching "api"' }]);
  assert.deepEqual(calls.stopped, ['a', 'c']);
  assert.equal(calls.refreshed, 1);
});

test('Cancel stops nothing, and nothing running asks nothing', async () => {
  const cancelled = setup({ shown: [{ sessionId: 'a' }], running: ['a'], confirm: false });
  await cancelled.context.stopSearchResults();
  assert.equal(cancelled.calls.confirmed.length, 1);
  assert.deepEqual(cancelled.calls.stopped, []);

  const idle = setup({ shown: [{ sessionId: 'a' }] });
  await idle.context.stopSearchResults();
  assert.equal(idle.calls.confirmed.length, 0);
});
