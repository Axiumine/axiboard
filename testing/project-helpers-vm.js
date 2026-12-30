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
  'cachedProjectTree',
  'cachedProjectTreeAll',
  'showArchived',
  'searchMatchIds',
  'activeSessionId',
  'activePtyIds',
  'attentionSessions',
  'responseReadySessions',
  'sessionBusyState',
  'sessionSubagentState',
  'openSessions',
  'tasksByPath',
  'sidebarBridge',
  'projectsUi',
  'PICONS',
  'sessionMap',
  'openFileInWindow',
  'refreshProjectViews',
  'noteScreen',
  'stoppedSessionShown',
  'showStoppedSession',
  'showSession',
  'schedulesForProject',
  'scheduleChipHtml',
  'resolveDefaultSessionOptions',
  'launchNewSession',
  'showNewSessionMenu',
  'isSessionRunning',
  'sessionEventTime',
  'projectWokeAt',
  'syncProjectSide',
  'applyProjectSubline',
  'refreshProjectDrawers',
  'projectSnoozedKey',
  'renderProjectList',
  'refreshSessionsBar',
  'forgetTerminalHistory',
  'isDismissibleSession',
  'dismissSession',
  'forkSessionInPlace',
  'toggleSessionStar',
  'sessionStarColor',
  'starIconSvg',
  'sessionMemoryElement',
  'paintSessionMemory',
  'selectSession',
  'showContextMenu',
  'sessionMenuItems',
  'renderJsonlText',
  'pollActiveSessions',
  'loadProjects',
];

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
/** @typedef {import('./vm').SparseMenuItem} MenuItem */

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
  // The page's PICONS is the typed one unless a test stands in for it.
  /** @type {() => { PICONS: unknown }} */
  const icons = () => require(srcPaths.file(`${VIEW}/../../ui/icons.ts`));
  Object.defineProperty(env, 'PICONS', { get: () => readGlobal(context, 'PICONS') || icons().PICONS, enumerable: true, configurable: true });
  return env;
}

/**
 * Wraps a function so it runs with this context's window and document as the globals.
 * @param {VmContext} context
 * @param {Fn} fn
 */
function wrapper(context, fn) {
  return /** @this {unknown} */ function (/** @type {unknown[]} */ ...args) {
    // Looked up per call: a test sets context.window after the helpers are installed.
    const win = windowOf(context);
    if (!context.document) context.document = dom().window.document;
    const restores = [override('window', win), override('document', context.document)];
    const done = () => {
      for (const restore of restores.reverse()) restore();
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
 * Assigns the project helpers' legacy names (and the tables the file declared) into `context`.
 * @param {VmContext} context a vm context
 * @returns {Record<string, Fn>} the helpers (stubs of the context included)
 */
function installProjectHelpers(context) {
  /** @type {{ createProjectHelpers(env: object, state: undefined, preview: unknown): Record<string, Fn> }} */
  const { createProjectHelpers } = require(srcPaths.file(`${VIEW}/helpers.ts`));
  /** @type {{ createHoverPreview(env: object): unknown }} */
  const { createHoverPreview } = require(srcPaths.file(`${VIEW}/hover-preview.ts`));
  /** @type {Record<string, unknown>} */
  const state = require(srcPaths.file(`${VIEW}/ui-state.ts`));
  const env = envOf(context);
  /** @type {Record<string, Fn>} */
  const helpers = createProjectHelpers(env, undefined, createHoverPreview(env));
  // The context's own stubs replace the helpers they stand for, for the other helpers too.
  for (const [name, helper] of Object.entries(helpers)) {
    const stub = context[name];
    // A stub that is no function (a test never makes one) is left for the callers to trip on.
    if (name in context) {
      if (isFn(stub)) helpers[name] = stub;
    } else context[name] = wrapper(context, helper);
  }
  for (const name of ['PROJECT_WORKSPACE_TABS', 'PLAN_TABS', 'GROUP_STATE_ORDER', 'GROUP_STATE_LABEL', 'PROJECT_DOT_STATES']) {
    if (!(name in context)) context[name] = state[name];
  }
  return helpers;
}

/** @returns {value is unknown[]} */
const isList = (/** @type {unknown} */ value) => Array.isArray(value);
/** @returns {value is MenuItem[]} */
const isItems = (/** @type {unknown} */ value) => isList(value) && value.every((item) => typeof item === 'object' && !!item);
/** What a menu function answered. @returns {MenuItem[]} */
function itemsOf(/** @type {unknown} */ value) {
  if (!isItems(value)) throw new TypeError('a menu function answered no list');
  return value;
}

/**
 * A menu's items with their onClick (and their submenus') wrapped for the context.
 * @param {VmContext} context
 * @param {MenuItem[]} items
 * @returns {MenuItem[]}
 */
function wrapClicks(context, items) {
  return items.map((item) => ({
    ...item,
    ...(item.onClick ? { onClick: wrapper(context, item.onClick) } : {}),
    ...(item.submenu ? { submenu: wrapClicks(context, itemsOf(item.submenu)) } : {}),
  }));
}

/**
 * Assigns session-launches' legacy names into `context`.
 * @param {VmContext} context a vm context
 * @returns {Record<string, Fn>}
 */
function installSessionLaunches(context) {
  /** @type {{ createSessionLaunches(env: object): Record<string, Fn> }} */
  const { createSessionLaunches } = require(srcPaths.file(`${VIEW}/session-launches.ts`));
  /** @type {Record<string, Fn>} */
  const launches = createSessionLaunches(envOf(context));
  for (const [name, launch] of Object.entries(launches)) {
    if (name in context) continue;
    const call = wrapper(context, launch);
    // The menu items' onClick run later, outside this call: they get the same window and document.
    context[name] = name === 'launchMenuItems' ? (/** @type {unknown[]} */ ...args) => wrapClicks(context, itemsOf(call(...args))) : call;
  }
  return launches;
}

/** node:vm types a context with string keys only; any object holds unknown values under any key. @param {object} value @returns {value is VmContext} */
const isVmContext = (value) => value !== null;

/** installSessionLaunches into the context of a jsdom window. @param {import('node:vm').Context} context */
const installLaunchesInWindow = (context) => (isVmContext(context) ? installSessionLaunches(context) : undefined);

module.exports = { installProjectHelpers, installSessionLaunches, installLaunchesInWindow };
