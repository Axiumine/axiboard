// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { panelSource, panelText, searchResults, model } = require('./helpers/session-overview-panel-rig');
const { legacyScript } = require('../testing/renderer-classic');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const SESSIONS = [
  { sessionId: 'title', name: 'Fix the alpha build', projectPath: '/Users/demo/app' },
  { sessionId: 'folder', name: 'Refactor', projectPath: '/Users/demo/alphabet' },
  { sessionId: 'message', name: 'Tidy up', projectPath: '/Users/demo/app' },
  { sessionId: 'none', name: 'Unrelated', projectPath: '/Users/demo/other' },
];

// What each session's messages say: the stub of window.api.searchSessions looks here.
const MESSAGES = { message: ['first words', 'the alpha release is out'], none: ['nothing here'] };

/** The panel's script against stubs of the overview (session-overview.js) and the app. */
function panel({ search = { inMessages: true, which: 'last', n: 3 }, api = true } = {}) {
  const calls = { searched: [], refreshed: [], opened: 0, restored: 0, rendered: 0 };
  const prefs = { search };
  // What the panel registers on the document at load (its DOMContentLoaded handler): `ready()` runs it.
  const loaded = [];
  const context = vm.createContext({
    console,
    Map,
    Set,
    Promise,
    JSON,
    setTimeout,
    clearTimeout,
    document: {
      addEventListener: (type, fn) => {
        if (type === 'DOMContentLoaded') loaded.push(fn);
      },
      getElementById: () => null,
      querySelector: () => null,
    },
    ensureOverviewPrefs: () => prefs,
    overviewSessions: () => SESSIONS,
    overviewFolderOf: (session) => ({ key: session.projectPath, label: session.projectPath.split('/').pop() }),
    refreshSessionOverview: (options) => calls.refreshed.push(options || {}),
    sessionOverviewUnavailable: () => false,
  });
  context.window = context;
  if (api) {
    context.api = {
      searchSessions: async (query, options) => {
        calls.searched.push([query, { ...options }]);
        const q = query.toLowerCase();
        return Object.keys(MESSAGES).filter((id) => MESSAGES[id].some((text) => text.toLowerCase().includes(q)));
      },
    };
  }
  vm.runInContext([searchResults, model, panelSource].join('\n'), context);
  const run = (code) => vm.runInContext(code, context);
  const ids = () => [...(run('overviewSearch') ? run('overviewSearch').ids : [])].sort();
  return { context, calls, run, ids, prefs, ready: () => loaded.forEach((fn) => fn()) };
}

test('the search matches titles and folder names, and needs 3 characters for messages', async () => {
  // Two characters: titles and folders only, the messages are not searched.
  const short = panel();
  await short.run('runOverviewSearch("al")');
  assert.deepEqual(short.calls.searched, []);
  assert.deepEqual(short.ids(), ['folder', 'title']);
  assert.equal(short.run('overviewSearch.query'), 'al');

  // Three or more: the messages too, as the panel asks (Last 3), once.
  const long = panel();
  await long.run('runOverviewSearch("  alpha ")');
  assert.deepEqual(long.calls.searched, [['alpha', { which: 'last', n: 3 }]]);
  assert.deepEqual(long.ids(), ['folder', 'message', 'title']);
  assert.equal(long.run('overviewSearch.query'), 'alpha');
  assert.ok(long.calls.refreshed.length > 0, 'the page is drawn again');

  // "Search in messages" off: never the messages, whatever the length.
  const off = panel({ search: { inMessages: false, which: 'all', n: 1 } });
  await off.run('runOverviewSearch("alpha")');
  assert.deepEqual(off.calls.searched, []);
  assert.deepEqual(off.ids(), ['folder', 'title']);

  // Before the app can search messages (no window.api.searchSessions): titles and folders.
  const early = panel({ api: false });
  await early.run('runOverviewSearch("alpha")');
  assert.deepEqual(early.ids(), ['folder', 'title']);

  // An empty query ends the search.
  await long.run('runOverviewSearch("   ")');
  assert.equal(long.run('overviewSearch'), null);
});

test('a slower earlier search never replaces a later one', async () => {
  const { context, run, ids } = panel();
  let release;
  const slow = new Promise((resolve) => {
    release = resolve;
  });
  context.api.searchSessions = async (query) => (query === 'alpha' ? slow : []);
  const first = run('runOverviewSearch("alpha")');
  await run('runOverviewSearch("refactor")');
  release(['message']);
  await first;
  assert.equal(run('overviewSearch.query'), 'refactor');
  assert.deepEqual(ids(), ['folder']);
});

test('a new query starts with nothing left out, the same query keeps it', async () => {
  const { run } = panel();
  await run('runOverviewSearch("alpha")');
  run('overviewLeftOut.add("title")');
  await run('runOverviewSearch("alpha ")');
  assert.deepEqual([...run('overviewLeftOut')], ['title']);
  await run('runOverviewSearch("refactor")');
  assert.equal(run('overviewLeftOut').size, 0);
  run('overviewLeftOut.add("folder")');
  await run('runOverviewSearch("")');
  assert.equal(run('overviewLeftOut').size, 0);
});

test('the result summary counts running results', () => {
  const { run } = panel();
  // The page's last render: its total, and the ids of its running cards.
  const summary = (results) => run(`JSON.stringify(overviewSearchSummary(${JSON.stringify(results)}))`);
  assert.equal(summary({ total: 3, runningIds: ['b', 'c', 'b'] }), JSON.stringify({ count: 3, running: 2 }));
  assert.equal(summary({ total: 2, runningIds: [] }), JSON.stringify({ count: 2, running: 0 }));
  // No render yet, or the page closed: nothing to count.
  assert.equal(summary(null), 'null');
});

/** A stand-in element: text, hidden, and the children its querySelector finds by selector. */
function fakeElement(children = {}) {
  return { textContent: '', hidden: false, querySelector: (selector) => children[selector] || null };
}

test('the results bar counts what the page counts, also when closed sessions share a slug', () => {
  const overview = legacyScript('session-overview.js'); // TypeScript since R18a: the script that stands for it
  const now = Date.now();
  const at = (minutes) => new Date(now - minutes * 60000).toISOString();
  // Two closed sessions of one conversation (one slug) and a running one, all found.
  const sessions = [
    { sessionId: 'old', name: 'Fix alpha', slug: 'fix-alpha', projectPath: '/Users/demo/app', modified: at(30) },
    { sessionId: 'new', name: 'Fix alpha again', slug: 'fix-alpha', projectPath: '/Users/demo/app', modified: at(20) },
    { sessionId: 'live', name: 'Alpha live', projectPath: '/Users/demo/app', modified: at(1) },
  ];
  const drawn = {};
  const context = vm.createContext({
    console,
    Map,
    Set,
    WeakSet,
    Promise,
    JSON,
    Date,
    Math,
    Number,
    Object,
    Array,
    String,
    setTimeout,
    clearTimeout,
    clearInterval() {},
    cancelAnimationFrame() {},
    removeEventListener() {},
    document: { addEventListener() {}, getElementById: () => null, querySelector: () => null },
    localStorage: { getItem: () => null, setItem() {} },
    cachedAllProjects: [{ projectPath: '/Users/demo/app', sessions }],
    sessionMap: new Map(sessions.map((session) => [session.sessionId, session])),
    openSessions: new Map([['live', { session: sessions[2], element: {} }]]),
    isSessionRunning: (id) => id === 'live',
    attentionSessions: new Set(),
    responseReadySessions: new Set(),
    sessionBusyState: new Map(),
    sessionEventTime: (session) => Date.parse(session.modified),
    visibleSessionCount: 10,
    sessionMaxAgeDays: 3,
    terminalsEl: {},
    terminalHeader: { style: {} },
    terminalArea: { style: {}, classList: { add() {}, remove() {} } },
    updateRunningIndicators() {},
    pruneOverviewDock: () => [], // the module imports it (R23) where the script checked typeof
  });
  context.window = context;
  vm.runInContext([searchResults, model, overview, panelSource].join('\n'), context);
  const run = (code) => vm.runInContext(code, context);
  // The page as open, its drawing stubbed: the header shows the model's total.
  context.drawOverviewHeader = (page) => {
    drawn.total = page.total;
    drawn.running = page.running;
  };
  context.drawOverviewCards = () => {};
  context.layoutSessionOverview = () => {};
  run('ovState.root = { remove() {} }; overviewSearch = { query: "alpha", ids: new Set(["old", "new", "live"]) };');
  run('renderSessionOverview()');
  assert.deepEqual(drawn, { total: 3, running: 1 });

  // The panel's bar, drawn from that render.
  const parts = { '.ovp-results-count': fakeElement(), '.ovp-restore': fakeElement(), '.ovp-stop': fakeElement() };
  const bar = fakeElement(parts);
  run('ovPanel').el = fakeElement({ '.ovp-results': bar });
  run('syncOverviewResults()');
  assert.equal(bar.hidden, false);
  assert.equal(parts['.ovp-results-count'].textContent, '3 results');
  assert.equal(parts['.ovp-stop'].hidden, false);
  assert.equal(parts['.ovp-stop'].textContent, 'Stop 1 running');
  assert.equal(run('JSON.stringify(overviewLastResults().runningIds)'), '["live"]');
  // Docked beside the cards, "live" is still on the page and the header counts it;
  // it is no result of the search, so the results bar does not.
  context.pruneOverviewDock = () => ['live'];
  run('renderSessionOverview()');
  assert.deepEqual(drawn, { total: 3, running: 1 });
  assert.equal(run('overviewLastResults().total'), 2);
  assert.equal(run('JSON.stringify(overviewLastResults().runningIds)'), '[]');
  context.pruneOverviewDock = () => []; // nothing docked again (the module imports it (R23) where the script checked typeof)
  run('renderSessionOverview()');
  // The panel never builds the model itself.
  assert.ok(!panelText.includes('buildOverview('));

  // The page closed: no count from an old render.
  run('unmountSessionOverview()');
  assert.equal(run('overviewLastResults()'), null);
  run('syncOverviewResults()');
  assert.equal(bar.hidden, true);
});

test("the results bar follows every render of the page, not only the panel's", () => {
  const overview = legacyScript('session-overview.js'); // TypeScript since R18a: the script that stands for it
  const now = Date.now();
  const sessions = ['a', 'b', 'c'].map((id, i) => ({
    sessionId: id,
    name: `Alpha ${id}`,
    projectPath: '/Users/demo/app',
    modified: new Date(now - i * 60000).toISOString(),
  }));
  const parts = { '.ovp-results-count': fakeElement(), '.ovp-restore': fakeElement(), '.ovp-stop': fakeElement() };
  const bar = fakeElement(parts);
  const panelEl = fakeElement({ '.ovp-results': bar });
  const context = vm.createContext({
    console,
    Map,
    Set,
    WeakSet,
    Promise,
    JSON,
    Date,
    Math,
    Number,
    Object,
    Array,
    String,
    setTimeout,
    clearTimeout,
    clearInterval() {},
    cancelAnimationFrame() {},
    removeEventListener() {},
    document: { addEventListener() {}, getElementById: () => null, querySelector: () => null },
    localStorage: { getItem: () => null, setItem() {} },
    cachedAllProjects: [{ projectPath: '/Users/demo/app', sessions }],
    sessionMap: new Map(sessions.map((session) => [session.sessionId, session])),
    openSessions: new Map(sessions.map((session) => [session.sessionId, { session, element: {} }])),
    isSessionRunning: () => true,
    attentionSessions: new Set(),
    responseReadySessions: new Set(),
    sessionBusyState: new Map(),
    sessionEventTime: (session) => Date.parse(session.modified),
    visibleSessionCount: 10,
    sessionMaxAgeDays: 3,
    terminalsEl: {},
    terminalHeader: { style: {} },
    terminalArea: { style: {}, classList: { add() {}, remove() {} } },
    updateRunningIndicators() {},
    pruneOverviewDock: () => [], // the module imports it (R23) where the script checked typeof
  });
  context.window = context;
  vm.runInContext([searchResults, model, overview, panelSource].join('\n'), context);
  const run = (code) => vm.runInContext(code, context);
  context.drawOverviewHeader = () => {};
  context.drawOverviewCards = () => {};
  context.layoutSessionOverview = () => {};
  run('ovPanel').el = panelEl;
  panelEl.isConnected = true;
  run('ovPanel').popover = panelEl;
  run('ovState.root = { remove() {} }; overviewSearch = { query: "alpha", ids: new Set(["a", "b", "c"]) };');
  // The 30 s timer's render, an observer's, a page turn: not the panel's own.
  run('renderSessionOverview()');
  assert.equal(parts['.ovp-results-count'].textContent, '3 results');
  assert.equal(parts['.ovp-stop'].textContent, 'Stop 3 running');
  context.isSessionRunning = (id) => id === 'a';
  run('renderSessionOverview()');
  assert.equal(parts['.ovp-stop'].textContent, 'Stop 1 running');
  // Out of sight, the bar is left alone.
  panelEl.isConnected = false;
  context.isSessionRunning = () => false;
  run('renderSessionOverview()');
  assert.equal(parts['.ovp-stop'].textContent, 'Stop 1 running');
});

test('emptying the box, then changing a search control, ends the search', async () => {
  const { context, run } = panel();
  await run('runOverviewSearch("alpha")');
  assert.ok(run('overviewSearch'));
  // The box was just emptied: its debounce, which would have ended the search, is pending.
  const input = { value: '' };
  run('ovPanel').el = { querySelector: (selector) => (selector === '.ovp-search-input' ? input : null) };
  context.setTimeout(() => {}, 0);
  await run('rerunOverviewSearch()');
  assert.equal(run('overviewSearch'), null);
});

test('a session started from the page during a search is one of its results, and a result keeps its place through a re-key', async () => {
  const listeners = {};
  const { context, run, ids, ready } = panel();
  context.activeTab = 'projects';
  context.api.onSessionDetected = (fn) => {
    listeners.detected = fn;
  };
  context.api.onSessionForked = (fn) => {
    listeners.forked = fn;
  };
  ready();

  // Nothing to keep without a search.
  run('keepInOverviewSearch("n1")');
  assert.equal(run('overviewSearch'), null);

  await run('runOverviewSearch("alpha")');
  run('keepInOverviewSearch("n1")');
  assert.deepEqual(ids(), ['folder', 'message', 'n1', 'title']);
  // The same query again ("Search in messages" changed, a trailing space): it is still a result.
  await run('runOverviewSearch("alpha ")');
  assert.deepEqual(ids(), ['folder', 'message', 'n1', 'title']);

  // Codex's real id, a fork: the result follows; the earlier id of a fork is still the session it was.
  listeners.detected('n1', 'r1');
  listeners.forked('title', 'f1');
  assert.deepEqual(ids(), ['f1', 'folder', 'message', 'n1', 'r1', 'title']);
  await run('runOverviewSearch("alpha")');
  assert.ok(ids().includes('r1'), 'kept through the same query again');

  // Left out under its old id, it stays left out under its new one.
  run('overviewLeftOut.add("folder")');
  listeners.forked('folder', 'f2');
  assert.ok(run('overviewLeftOut').has('f2'));

  // A new query is a new set of results.
  await run('runOverviewSearch("refactor")');
  assert.deepEqual(ids(), ['folder']);
});

test('the CLI filter offers the switched-on CLIs, Terminal, and any already chosen', () => {
  const { run } = panel();
  const choices = (enabled, chosen) => [...run(`overviewCliChoices(${JSON.stringify(enabled)}, ${JSON.stringify(chosen)})`)];
  // Not known yet: every CLI.
  assert.deepEqual(choices(null, []), ['claude', 'codex', 'opencode', 'terminal']);
  assert.deepEqual(choices(['claude'], []), ['claude', 'terminal']);
  // Switched off while chosen: still there, so it can be unticked.
  assert.deepEqual(choices(['claude'], ['opencode']), ['claude', 'opencode', 'terminal']);
});
