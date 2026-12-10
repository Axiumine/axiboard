// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Projects view's helpers (src/renderer/views/projects/) for the tests that used to slice
// them out of legacy/projects-view.js (and load legacy/session-launches.js) and run them in a vm
// context. installProjectHelpers(context) / installSessionLaunches(context) put the legacy names
// into the test's context object, backed by the TypeScript code, which reads what it needs from
// the context at call time (its stubs: sessionMap, openSessions, PICONS, projectsUi, ...). A name
// the context already has stays the context's: a test stubs a helper another one calls, as it
// stubbed the global before. Each call runs with:
//
// - globalThis.window = a proxy over the context's window, falling back to the context, so
//   window.api, alert and confirm are the context's;
// - globalThis.document = a jsdom document (escapeHtml and buildSessionRow need one).
const vm = require('node:vm');
const srcPaths = require('./paths');

const VIEW = 'src/renderer/views/projects';
/** What the helpers read from the page (HelpersEnv), looked up in the context when used. */
const ENV_NAMES = [
  'cachedProjectTree', 'cachedProjectTreeAll', 'showArchived', 'searchMatchIds', 'activeSessionId', 'activePtyIds', 'attentionSessions',
  'responseReadySessions', 'sessionBusyState', 'sessionSubagentState', 'openSessions', 'tasksByPath', 'sidebarBridge', 'projectsUi', 'PICONS',
  'sessionMap', 'openFileInWindow', 'refreshProjectViews', 'noteScreen', 'stoppedSessionShown', 'showStoppedSession', 'showSession',
  'schedulesForProject', 'scheduleChipHtml', 'resolveDefaultSessionOptions', 'launchNewSession', 'showNewSessionMenu', 'isSessionRunning',
  'sessionEventTime', 'projectWokeAt', 'syncProjectSide', 'applyProjectSubline', 'refreshProjectDrawers', 'projectSnoozedKey',
  'renderProjectList', 'refreshSessionsBar', 'forgetTerminalHistory', 'isDismissibleSession', 'dismissSession', 'forkSessionInPlace',
  'toggleSessionStar', 'sessionStarColor', 'starIconSvg', 'sessionMemoryElement', 'paintSessionMemory', 'selectSession', 'showContextMenu',
  'sessionMenuItems', 'renderJsonlText', 'pollActiveSessions', 'loadProjects',
];

/** @type {any} */
let sharedDom = null;
/** One jsdom window for all contexts: only its document is used. */
function dom() {
  if (!sharedDom) {
    // @ts-ignore: jsdom has no type declarations here (the other test helpers load it untyped)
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
  const g = /** @type {any} */ (globalThis);
  const own = Object.getOwnPropertyDescriptor(g, name);
  Object.defineProperty(g, name, { value, configurable: true, writable: true, enumerable: true });
  return () => {
    if (g[name] !== value) return;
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
 * A name as the context's script sees it: a property of its global or a top-level const/let of a
 * script run in it. undefined when it has none.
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

/** The env the TypeScript code is built over: each name read from the context when used. @param {any} context */
function envOf(context) {
  const env = {};
  for (const name of ENV_NAMES) Object.defineProperty(env, name, { get: () => readGlobal(context, name), enumerable: true, configurable: true });
  // The page's PICONS is the typed one unless a test stands in for it.
  Object.defineProperty(env, 'PICONS', { get: () => readGlobal(context, 'PICONS') || require(srcPaths.file(`${VIEW}/../../ui/icons.ts`)).PICONS, enumerable: true, configurable: true });
  return env;
}

/**
 * Wraps a function so it runs with this context's window and document as the globals.
 * @param {any} context
 * @param {Function} fn
 */
function wrapper(context, fn) {
  return function (/** @type {unknown[]} */ ...args) {
    // Looked up per call: a test sets context.window after the helpers are installed.
    const win = windowOf(context);
    if (!context.document) context.document = dom().window.document;
    const restores = [override('window', win), override('document', context.document)];
    const done = () => { for (const restore of restores.reverse()) restore(); };
    let result;
    try {
      // @ts-ignore: the legacy functions did not use `this`
      result = fn.apply(this, args);
    } catch (error) {
      done();
      throw error;
    }
    if (result && typeof result.then === 'function') return result.finally(done);
    done();
    return result;
  };
}

/**
 * Assigns the project helpers' legacy names (and the tables the file declared) into `context`.
 * @param {any} context a vm context
 * @returns {Record<string, Function>} the helpers (stubs of the context included)
 */
function installProjectHelpers(context) {
  const { createProjectHelpers } = require(srcPaths.file(`${VIEW}/helpers.ts`));
  const { createHoverPreview } = require(srcPaths.file(`${VIEW}/hover-preview.ts`));
  const state = require(srcPaths.file(`${VIEW}/ui-state.ts`));
  const env = envOf(context);
  /** @type {Record<string, Function>} */
  const helpers = createProjectHelpers(env, undefined, createHoverPreview(env));
  // The context's own stubs replace the helpers they stand for, for the other helpers too.
  for (const name of Object.keys(helpers)) {
    if (name in context) helpers[name] = context[name];
    else context[name] = wrapper(context, helpers[name]);
  }
  for (const name of ['PROJECT_WORKSPACE_TABS', 'PLAN_TABS', 'GROUP_STATE_ORDER', 'GROUP_STATE_LABEL', 'PROJECT_DOT_STATES']) {
    if (!(name in context)) context[name] = state[name];
  }
  return helpers;
}

/**
 * A menu's items with their onClick (and their submenus') wrapped for the context.
 * @param {any} context
 * @param {any[]} items
 * @returns {any[]}
 */
function wrapClicks(context, items) {
  return items.map((item) => ({
    ...item,
    ...(item.onClick ? { onClick: wrapper(context, item.onClick) } : {}),
    ...(item.submenu ? { submenu: wrapClicks(context, item.submenu) } : {}),
  }));
}

/**
 * Assigns session-launches' legacy names into `context`.
 * @param {any} context a vm context
 * @returns {Record<string, Function>}
 */
function installSessionLaunches(context) {
  const { createSessionLaunches } = require(srcPaths.file(`${VIEW}/session-launches.ts`));
  /** @type {Record<string, Function>} */
  const launches = createSessionLaunches(envOf(context));
  for (const name of Object.keys(launches)) {
    if (name in context) continue;
    const call = wrapper(context, launches[name]);
    // The menu items' onClick run later, outside this call: they get the same window and document.
    context[name] = name === 'launchMenuItems' ? (/** @type {unknown[]} */ ...args) => wrapClicks(context, call(...args)) : call;
  }
  return launches;
}

module.exports = { installProjectHelpers, installSessionLaunches };
