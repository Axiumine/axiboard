// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The sidebar's project list, drawers, order dragging and menus (src/renderer/views/projects/,
// list-*.ts, order-drag.ts, drawers-*.ts, menus-*.ts) for the tests that used to slice them out of
// legacy/projects-view.js and run them in a vm context. installProjectList(context) puts the
// legacy names into the test's context object, backed by the TypeScript code, which reads what it
// needs from the context at call time (its stubs: searchMatchIds, cachedProjectTreeAll,
// projectForSession, selectProject, ...). A name the context already has stays the context's: a
// test stubs a function another one calls, as it stubbed the global before. Each call runs with:
//
// - globalThis.window = a proxy over the context's window, falling back to the context, so
//   window.api, alert and confirm are the context's;
// - globalThis.document = the context's document or a jsdom one (escapeHtml and the row builders
//   need one);
// - globalThis.ICONS = the typed icons (utils.js's harnessIcon reads them as a global);
// - the code's environment (list-env.ts) = the context.
const vm = require('node:vm');
const srcPaths = require('./paths');

const VIEW = 'src/renderer/views/projects';
/** What the sections read from the page (ListEnv): looked up in the context when used. */
const ENV_NAMES = [
  'projectsContent',
  'projectViewer',
  'terminalHeader',
  'searchInput',
  'searchMatchIds',
  'searchExcluded',
  'cachedProjectTree',
  'cachedProjectTreeAll',
  'cachedProjects',
  'cachedAllProjects',
  'showArchived',
  'visibleSessionCount',
  'sessionMaxAgeDays',
  'activeSessionId',
  'sessionMap',
  'responseReadySessions',
  'projectsUi',
  'PROJECT_WINDOW_TAB_LABELS',
  'AppTheme',
  'projectSessionsAll',
  'sessionEventTime',
  'sessionState',
  'fileContent',
  'archivedCounts',
  'groupState',
  'runningTasksFor',
  'findTreeProject',
  'starIconSvg',
  'markButtonHtml',
  'stateDot',
  'projectDotState',
  'isSessionRunning',
  'buildSessionRow',
  'buildArchivedSection',
  'archivedSessionsOf',
  'currentProjectTree',
  'projectSearchResults',
  'loadProjects',
  'loadProjectFiles',
  'projectSnoozedKey',
  'armProjectWakeTimer',
  'isProjectSnoozed',
  'showNewProjectDialog',
  'leaveOutOfSearch',
  'chooseProjectIcon',
  'showNewSessionPopover',
  'selectSession',
  'saveProjectsUi',
  'projectForSession',
  'selectedProject',
  'setActiveSession',
  'updateProjectStatusDots',
  'setProjectTab',
  'rememberProjectOverview',
  'showRememberedProjectView',
  'noteScreen',
  'trackColors',
  'launchFromTrack',
  'launchTargetFor',
  'currentLaunchIndex',
  'launchGroupOf',
  'launchMenuItems',
  'splitMenuItems',
  'splitLayouts',
  'launchTerminalSession',
  'resolveDefaultSessionOptions',
  'launchNewSession',
  'showNewSessionDialog',
  'openProjectTabWindow',
  'promptNewTrack',
  'showSquadDialog',
  'openProjectNote',
  'renameProjectFlow',
  'showScheduleDialog',
  'snoozeMenuItems',
  'stopAllInProject',
  'toggleProjectDone',
  'removeProjectFlow',
  'runningWorkInProject',
  'anyRunningWork',
  'sessionsOfTrack',
  'openSession',
  'showTrackInDrawer',
  'renameTrackFlow',
  'toggleTrackDone',
  'deleteTrackFlow',
  'pathBasename',
  'isPathInside',
  'sessionTitle',
  'persistTerminalSession',
  'confirmAndStopSession',
  'showResumeSessionDialog',
  'forkSession',
  'clearUnread',
  'markUnread',
  'refreshSidebar',
  'showJsonlViewer',
  'toggleSessionStar',
  'renameSessionFlow',
  'isDismissibleSession',
  'dismissSession',
  'toggleArchiveSession',
  'attachFolderFlow',
  'showContextMenu',
  'showPromptDialog',
];
/** The names whose results are menus (their rows' clicks run later, outside the call). */
const MENU_FUNCTIONS = new Set(['projectMenuItems', 'trackMenuItems', 'sessionMenuItems', 'sessionMoveItems', 'newSessionItems', 'terminalLaunchItems', 'stopAllMenuItems']);

/** @type {import('jsdom').JSDOM | null} */
let sharedDom = null;
/** One jsdom window for all contexts: only its document is used. */
function dom() {
  if (!sharedDom) {
    // @ts-ignore: jsdom has no type declarations here (the other test helpers load it untyped)
    /** @type {typeof import('jsdom')} */
    const { JSDOM } = require('jsdom');
    sharedDom = new JSDOM('<!doctype html><html><body></body></html>');
  }
  return sharedDom;
}

/**
 * Points globalThis[name] at `value`; returns what puts it back (only if it is still ours).
 * @param {string} name
 * @param {unknown} value
 */
function override(name, value) {
  /** @type {Record<string, unknown>} */
  const g = globalThis;
  const own = Object.getOwnPropertyDescriptor(g, name);
  Object.defineProperty(g, name, { value, configurable: true, writable: true, enumerable: true });
  return () => {
    if (g[name] !== value) return;
    if (own) Object.defineProperty(g, name, own);
    else delete g[name];
  };
}

/** @typedef {import('./vm').Fn} Fn */
/** @typedef {import('./vm').VmContext} VmContext */
/** @typedef {import('./vm').SparseMenuItem | null | undefined} Item */

/** @returns {value is Fn} */
const isFn = (/** @type {unknown} */ value) => typeof value === 'function';
/** A promise a wrapper waits for. @returns {value is import('./vm').Waited} */
const isWaited = (/** @type {unknown} */ value) => !!value && typeof value === 'object' && 'then' in value && isFn(value.then);

/** @param {VmContext} context a vm context */
function windowOf(context) {
  const own = context.window || {};
  return new Proxy(own, {
    get: (target, prop) => (prop in target ? target[prop] : context[prop]),
    has: (target, prop) => prop in target || prop in context,
  });
}

/**
 * A name as the context's script sees it: a property of its global or a top-level const/let of a
 * script run in it. undefined when it has none.
 * @param {VmContext} context
 * @param {string} name
 * @returns {unknown}
 */
function readGlobal(context, name) {
  if (name in context) return context[name];
  try {
    return vm.runInContext(`typeof ${name} === 'undefined' ? undefined : ${name}`, context);
  } catch {
    return undefined;
  }
}

/** The env the TypeScript code is built over: each name read from the context when used. @param {VmContext} context */
function envOf(context) {
  const env = {};
  for (const name of ENV_NAMES) Object.defineProperty(env, name, { get: () => readGlobal(context, name), enumerable: true, configurable: true });
  return env;
}

/**
 * Wraps a function so it runs with this context's window, document and environment.
 * @param {VmContext} context
 * @param {Fn} fn
 */
function wrapper(context, fn) {
  return /** @this {unknown} */ function (/** @type {unknown[]} */ ...args) {
    // Looked up per call: a test sets context.window after the functions are installed.
    const win = windowOf(context);
    if (!context.document) context.document = dom().window.document;
    /** @type {import('./vm').ListEnvModule} */
    const { setListEnv, setStandIns } = require(srcPaths.file(`${VIEW}/list-env.ts`));
    /** @type {{ ICONS: unknown }} */
    const { ICONS } = require(srcPaths.file('src/renderer/ui/icons.ts'));
    const before = setListEnv(envOf(context));
    // The sections call each other by their page names: a test's stub in the context is the one called.
    const beforeStandIns = setStandIns((/** @type {string} */ name) => {
      const fn = win[name];
      return isFn(fn) ? fn : undefined;
    });
    const restores = [override('window', win), override('document', context.document), override('ICONS', ICONS)];
    // A test that fixes the clock gives its context a Date of its own.
    if (Object.hasOwn(context, 'Date')) restores.push(override('Date', context.Date));
    const done = () => {
      for (const restore of restores.reverse()) restore();
      setListEnv(before);
      setStandIns(beforeStandIns);
    };
    /** @type {unknown} */
    let result;
    try {
      // @ts-ignore: the legacy functions did not use `this`
      result = fn.apply(this, args);
    } catch (error) {
      done();
      throw error;
    }
    if (isWaited(result)) return result.finally(done);
    done();
    return result;
  };
}

/**
 * A menu's items with their onClick (and their submenus', and their side buttons') wrapped for the context.
 * @param {VmContext} context
 * @param {Item[]} items
 * @returns {Item[]}
 */
function wrapClicks(context, items) {
  return items.map((item) =>
    !item
      ? item
      : {
          ...item,
          ...(item.onClick ? { onClick: wrapper(context, item.onClick) } : {}),
          ...(item.side?.onClick ? { side: { ...item.side, onClick: wrapper(context, item.side.onClick) } } : {}),
          ...(item.submenu ? { submenu: wrapClicks(context, item.submenu) } : {}),
        },
  );
}

/** What a menu function answered. @returns {Item[]} */
function itemsOf(/** @type {unknown} */ value) {
  if (!isItems(value)) throw new TypeError('a menu function answered no list');
  return value;
}
/** @returns {value is unknown[]} */
const isList = (/** @type {unknown} */ value) => Array.isArray(value);
/** @returns {value is Item[]} */
const isItems = (/** @type {unknown} */ value) => isList(value) && value.every((item) => !item || typeof item === 'object');

/** What the context gets under `name`: the call itself, and for a menu its rows' clicks wrapped too. @param {VmContext} context @param {string} name @param {Fn} call */
function pageFunctionOf(context, name, call) {
  if (name === 'projectTabMenuItem') return (/** @type {unknown[]} */ ...args) => wrapClicks(context, itemsOf([call(...args)]))[0];
  return MENU_FUNCTIONS.has(name) ? (/** @type {unknown[]} */ ...args) => wrapClicks(context, itemsOf(call(...args))) : call;
}

/**
 * Assigns the sidebar list's legacy names (and the tables the file declared) into `context`.
 * @param {VmContext} context a vm context
 * @returns {Record<string, Fn>} the functions (stubs of the context included)
 */
function installProjectList(context) {
  // The modules are given what they call of one another, as the page gives it (app/wire).
  /** @type {{ wirePage(): void }} */
  const { wirePage } = require(srcPaths.file('src/renderer/app/wire/index.ts'));
  wirePage();
  /** @type {{ PROJECT_LIST_FUNCTIONS: Record<string, Fn> }} */
  const { PROJECT_LIST_FUNCTIONS } = require(require('node:path').join(__dirname, 'page-names/views/projects/list-island.ts'));
  /** @type {Record<'GROUP_MODES' | 'PANE_GROUP_LIMIT' | 'NO_PROJECT', unknown>} */
  const model = require(srcPaths.file(`${VIEW}/drawers-model.ts`));
  /** @type {{ PROJECT_ROW_DOT_STATES: unknown }} */
  const rows = require(srcPaths.file(`${VIEW}/list-rows.ts`));
  /** @type {Record<string, Fn>} */
  const functions = { ...PROJECT_LIST_FUNCTIONS };
  for (const [name, real] of Object.entries(functions)) {
    const stub = context[name];
    if (name in context) {
      // A stub that is no function (a test never makes one) is left for the callers to trip on.
      if (isFn(stub)) functions[name] = stub;
      continue;
    }
    const call = wrapper(context, real);
    context[name] = pageFunctionOf(context, name, call);
  }
  for (const [name, value] of Object.entries({ GROUP_MODES: model.GROUP_MODES, PANE_GROUP_LIMIT: model.PANE_GROUP_LIMIT, NO_PROJECT: model.NO_PROJECT, PROJECT_ROW_DOT_STATES: rows.PROJECT_ROW_DOT_STATES })) {
    if (!(name in context)) context[name] = value;
  }
  return functions;
}

module.exports = { installProjectList };
