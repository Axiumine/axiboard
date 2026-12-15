// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Worktrees tab (src/renderer/views/worktrees/) for the tests that used to
// load legacy/project-worktrees-view.js in a vm context. The tab is TypeScript
// and React now; installWorktrees(context) puts the legacy names (wtRowHtml,
// wtListHtml, wtRowMenuItems, wtTabsHtml, wtGroups, wtOpenInGitGraph...) into
// the test's context object, backed by those modules. Each call runs with:
//
// - globalThis.window = a proxy over the context's window, falling back to the
//   context itself, so the page globals a test stubs (sessionTitle, cliIcon,
//   showContextMenu, window.api...) are found by name like legacyFn does;
// - globalThis.document = a jsdom document (the real escapeHtml and SvgIcon
//   need a DOM);
// - the page's state the context has (activePtyIds, sessionMap, activeSessionId...)
//   set on app/shell/state.ts for the call, and put back after;
// - the page's calls the context has (sessionTitle, sessionActivity, cliIcon,
//   showContextMenu, gitGraphState, ICONS...) pointed at by the module's seam
//   (views/worktrees/page-deps.ts) for the call, and put back after. What the
//   context lacks takes what the page's own absence did (no title: the session's
//   name; no activity or icon: nothing), or the real module.
//
// The tab's state is per context (a fresh context starts with a fresh state, as
// the legacy view's own Map did). The HTML builders render the React
// components to static markup, which the old string builders' output equals up
// to attribute serialization (disabled="", checked="") and the real icons.
const vm = require('node:vm');
const srcPaths = require('./paths');

const VIEWS = 'src/renderer/views/worktrees';
/** The page's lexical globals the modules still read by bare name (the window mode) and ICONS. */
const LEXICALS = ['PROJECT_WINDOW', 'SESSION_WINDOW', 'isMac', 'ICONS'];
/** The state.ts values a context may define (set to undefined when it does not, so "no session globals" stays testable). */
const APP_VALUES = ['activePtyIds', 'activeSessionId', 'gridViewActive', 'cachedProjects'];
/** The calls of page-deps.ts a context's stub replaces, by the page's own name. */
const SEAM_CALLS = [
  'showContextMenu', 'attachFolderAsk', 'showNewSessionDialog', 'launchTerminalSession', 'resolveDefaultSessionOptions',
  'launchTargetFor', 'setProjectTab', 'selectedProject', 'projectTab', 'projectGitView', 'setProjectGitView', 'showProjectTab',
  'renderOverview', 'gitTabState', 'gitGraphState', 'gitGraphSaveUiPrefs', 'gitDiffLines', 'fileIconHtml', 'knOpenImpact',
  'sessionTitle', 'sessionActivity', 'cliIcon',
];

/** @type {any} */
let sharedDom = null;
/** One jsdom window for all contexts: only its document is used, to serialize text and parse icons. */
function dom() {
  if (!sharedDom) {
    // @ts-ignore: jsdom has no type declarations here (the other test helpers load it untyped)
    const { JSDOM } = require('jsdom');
    sharedDom = new JSDOM('<!doctype html><html><body></body></html>');
  }
  return sharedDom;
}

/**
 * Points globalThis[name] at `value`; returns what puts it back.
 * @param {string} name
 * @param {unknown} value
 */
function override(name, value) {
  const g = /** @type {any} */ (globalThis);
  const own = Object.getOwnPropertyDescriptor(g, name);
  Object.defineProperty(g, name, { value, configurable: true, writable: true, enumerable: true });
  return () => {
    if (own) Object.defineProperty(g, name, own);
    else delete g[name];
  };
}

/** @param {any} context a vm context */
function windowOf(context) {
  const own = context.window || {};
  return new Proxy(own, {
    get: (target, prop) => (prop in target ? target[prop] : context[prop]),
    has: (target, prop) => prop in target || prop in context,
  });
}

/**
 * A name as the context's script sees it: a property of its global or a
 * top-level const/let of a script run in it. undefined when it has none.
 * @param {any} context
 * @param {string} name
 */
function readGlobal(context, name) {
  if (name in context) return context[name];
  try {
    return vm.runInContext(`typeof ${name} === 'undefined' ? undefined : ${name}`, context);
  } catch {
    return undefined;
  }
}

/**
 * Points the page's state and the module seams at what the context defines, for the
 * duration of one call; returns what puts everything back.
 * @param {any} context
 * @returns {(() => void)[]}
 */
function bindPage(context) {
  const state = require(srcPaths.file('src/renderer/app/shell/state.ts'));
  const deps = require(srcPaths.file(`${VIEWS}/page-deps.ts`));
  const { PICONS } = require(srcPaths.file(`${VIEWS}/worktrees-icons.ts`));
  /** @type {(() => void)[]} */
  const restores = [];
  // state.ts reads the stored active session for its first value.
  const emptyStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  restores.push(override('sessionStorage', emptyStorage), override('localStorage', emptyStorage));
  /** @type {any} */
  const app = state.app;
  for (const name of APP_VALUES) {
    const before = app[name];
    app[name] = readGlobal(context, name);
    restores.push(() => { app[name] = before; });
  }
  // The bridge's sessionMap holds the context's sessions for the call.
  const bridgeMap = state.sessionMap();
  const saved = [...bridgeMap.entries()];
  bridgeMap.clear();
  const own = readGlobal(context, 'sessionMap');
  if (own) for (const [id, session] of own.entries()) bridgeMap.set(id, session);
  restores.push(() => { bridgeMap.clear(); for (const [id, session] of saved) bridgeMap.set(id, session); });

  const seam = deps.pageDeps;
  /**
   * @param {string} name
   * @param {unknown} value
   */
  const point = (name, value) => {
    const before = seam[name];
    seam[name] = value;
    restores.push(() => { seam[name] = before; });
  };
  for (const name of SEAM_CALLS) {
    const stub = readGlobal(context, name);
    if (typeof stub === 'function') point(name, (/** @type {unknown[]} */ ...args) => stub(...args));
  }
  // selectSession is the stopped session panel's chain: its wrapper (hooked once) calls the context's stub for the call.
  const stoppedSession = require(srcPaths.file('src/renderer/views/stopped-session/stopped-session.ts'));
  if (!selectSessionHooked) {
    selectSessionHooked = true;
    stoppedSession.wrapSelectSession((/** @type {Function} */ current) => (/** @type {unknown} */ session) => (selectSessionStub ? selectSessionStub(session) : current(session)));
  }
  const selectStub = readGlobal(context, 'selectSession');
  selectSessionStub = typeof selectStub === 'function' ? selectStub : null;
  restores.push(() => { selectSessionStub = null; });
  // What the old code did with no such page function.
  if (typeof readGlobal(context, 'sessionTitle') !== 'function') point('sessionTitle', (/** @type {any} */ session) => session.name || session.summary || session.sessionId);
  if (typeof readGlobal(context, 'sessionActivity') !== 'function') point('sessionActivity', () => '');
  if (typeof readGlobal(context, 'cliIcon') !== 'function') point('cliIcon', () => '');
  const icons = readGlobal(context, 'ICONS');
  point('terminalIcon', (/** @type {number} */ size) => (icons && icons.terminal ? icons.terminal(size) : ''));
  point('folderOpenIcon', (/** @type {number} */ size) => (icons && icons.folderOpen ? icons.folderOpen(size) : PICONS.folder(size)));
  // The rows and calls a page without the Git Graph, Impact or the Git states leaves out.
  const has = deps.pageHas;
  for (const [flag, global] of [
    ['gitGraph', 'renderProjectGitGraphTab'], ['impact', 'knOpenImpact'], ['gitTabState', 'gitTabState'],
    ['gitGraphState', 'gitGraphState'], ['gitGraphSaveUiPrefs', 'gitGraphSaveUiPrefs'],
    ['fileIcons', 'fileIconHtml'], ['gitDiffLines', 'gitDiffLines'],
  ]) {
    const before = has[flag];
    has[flag] = typeof readGlobal(context, global) === 'function';
    restores.push(() => { has[flag] = before; });
  }
  return restores;
}

let contexts = 0;
/** The context's selectSession for the call in progress (see bindPage), and whether the chain has the hook. */
/** @type {Function | null} */
let selectSessionStub = null;
let selectSessionHooked = false;

/**
 * Assigns the Worktrees tab's legacy names into `context`.
 * @param {any} context a vm context
 * @returns {Record<string, Function>} the functions assigned
 */
function installWorktrees(context) {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const list = require(srcPaths.file(`${VIEWS}/worktrees-list.ts`));
  const rowsView = require(srcPaths.file(`${VIEWS}/WorktreesList.tsx`));
  const menus = require(srcPaths.file(`${VIEWS}/worktrees-menus.ts`));
  const changes = require(srcPaths.file(`${VIEWS}/worktrees-changes.ts`));
  const create = require(srcPaths.file(`${VIEWS}/worktrees-create.ts`));
  const actionsModule = require(srcPaths.file(`${VIEWS}/worktrees-actions.ts`));
  const tab = require(srcPaths.file(`${VIEWS}/worktrees-tab.tsx`));
  const repoTabs = require(srcPaths.file(`${VIEWS}/repo-tabs.ts`));
  const { installRepoTabs } = require('./repo-tabs-vm');

  const win = windowOf(context);
  // A document for the context: the tests give none, the TS needs a real one.
  if (!context.document) context.document = dom().window.document;
  const prefix = `ctx${++contexts}:`;
  const homeDir = () => actionsModule.wtHomeDir();
  /** The tab's state for this context's project: made on first use, like the legacy Map. */
  const tabState = (/** @type {string} */ projectId) => actionsModule.wtTabState(prefix + projectId);

  /**
   * Runs `fn` against the context's window, document and page globals.
   * @param {Function} fn
   */
  const wrap = (fn) => function (/** @type {unknown[]} */ ...args) {
    const restores = [override('window', win), override('document', context.document)];
    for (const name of LEXICALS) {
      const value = readGlobal(context, name);
      if (value !== undefined) restores.push(override(name, value));
    }
    restores.push(...bindPage(context));
    try {
      // @ts-ignore: the legacy functions did not use `this`
      return fn.apply(this, args);
    } finally {
      for (const restore of restores.reverse()) restore();
    }
  };

  /**
   * A menu's items with their clicks bound to the page too: the tests click an
   * item after the call that built it returned.
   * @param {any[]} items
   * @returns {any[]}
   */
  const bindItems = (items) => items.map((item) => {
    const bound = { ...item };
    if (typeof item.onClick === 'function') bound.onClick = wrap(item.onClick);
    if (Array.isArray(item.submenu)) bound.submenu = bindItems(item.submenu);
    return bound;
  });
  /** @param {Function} build */
  const menuOf = (build) => (/** @type {unknown[]} */ ...args) => bindItems(build(...args));

  const actions = actionsModule.createWorktreeActions({ tabState });

  /** @type {Record<string, Function>} */
  const wrapped = {
    // Pure helpers, under their legacy names.
    ...Object.fromEntries([
      'wtSortWorktrees', 'wtFilterMatches', 'wtMatches', 'wtVisibleRepositories', 'wtSessionsByWorktree',
      'wtShortPath', 'wtGroupKey', 'wtGroupSelected', 'wtSelectionForGroup', 'wtShownGroups', 'wtTabRepos',
      'wtTabSelection', 'wtGroupColors', 'wtLabel', 'wtPlural',
    ].map(name => [name, list[name]])),
    wtRowPath: (/** @type {any} */ wt, /** @type {any} */ repo) => list.wtRowPath(wt, repo, homeDir()),
    wtRowMenuItems: menuOf(menus.wtRowMenuItems),
    wtRepoMenuItems: menuOf(menus.wtRepoMenuItems),
    wtRunningMenuItems: menuOf(menus.wtRunningMenuItems),
    wtSessionMenuItems: menuOf(menus.wtSessionMenuItems),
    wtChangesVerdict: changes.wtChangesVerdict,
    wtChangesBodyHtml: changes.wtChangesBodyHtml,
    wtMergedListHtml: (/** @type {any} */ result, /** @type {any} */ repo, /** @type {any} */ live) =>
      changes.wtMergedListHtml(result, repo, live, homeDir()),
    wtPatternsText: changes.wtPatternsText,
    wtPreviewTemplate: create.wtPreviewTemplate,
    wtRefFolderName: create.wtRefFolderName,
    wtStartPointOptions: create.wtStartPointOptions,
    wtTabState: tabState,
    wtSyncSelection: tab.wtSyncSelection,
    wtOpenInGitGraph: actions.openInGitGraph,
    // The row as legacy wtRowHtml(wt, key, live, repo, order) painted it.
    wtRowHtml: (/** @type {any} */ wt, /** @type {string} */ key, /** @type {any} */ live = [], /** @type {any} */ repo = null, /** @type {string} */ order = 'default') =>
      renderToStaticMarkup(React.createElement(rowsView.WorktreeRow, { wt, rowKey: key, live, repo, order, env: { homeDir: homeDir() } })),
    // The list as legacy wtListHtml(project, state): it also kept the rows by key in state.rows.
    wtListHtml: (/** @type {any} */ project, /** @type {any} */ state) => {
      const env = { homeDir: homeDir() };
      state.rows = list.wtListRows(list.wtListModel(project, state, env));
      return renderToStaticMarkup(React.createElement(rowsView.WorktreesList, { project, state, env }));
    },
    // The repository tabs' markup as the legacy view painted it above the list.
    wtTabsHtml: (/** @type {any} */ project, /** @type {any} */ state) =>
      repoTabs.gitRepoTabsHtml(list.wtTabRepos(state.repositories), list.wtTabSelection(state), { multi: true, colors: list.wtGroupColors(project, state) }),
    // The legacy groups the list paints: filtered and sorted, with the sessions running in each.
    wtGroups: (/** @type {any} */ state) => list.wtVisibleRepositories(
      list.wtShownGroups(state), state.query, (state.settings || {}).sortOrder || 'default', state.filter,
      list.wtSessionsByWorktree(state.repositories || []),
    ),
    wtPickRepository: (/** @type {any} */ project, /** @type {unknown} */ anchor, /** @type {Function} */ fn) =>
      menus.wtPickRepository(tabState(project.id), anchor, fn, homeDir()),
  };

  for (const name of Object.keys(wrapped)) {
    // wtTabState is not wrapped: it needs no page globals, and the tests call it while stubs run.
    context[name] = name === 'wtTabState' ? wrapped[name] : wrap(wrapped[name]);
  }
  // The tables the legacy script had at top level.
  context.WT_SORT_ORDERS = list.WT_SORT_ORDERS;
  context.WT_FILTERS = list.WT_FILTERS;
  context.WT_START_OPTIONS = list.WT_START_OPTIONS;
  // The shared repository tabs (git-repo-tabs.js: gitRepoToggle, gitRepoColors...).
  installRepoTabs(context, repoTabs);
  return wrapped;
}

module.exports = { installWorktrees };
