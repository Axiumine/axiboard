// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The project flows (src/renderer/views/project-flows/) for the tests that used to
// slice promptNewTrack ... removeProjectFlow out of legacy/projects-view.js and run
// them in a vm context. installProjectFlows(context) puts the legacy names into the
// test's context object, backed by flows.ts, which reads what it needs from the
// context at call time (its stubs: loadProjects, showPromptDialog, confirmMarkDone,
// gitGraphOpenDialog, PICONS, ...). A name the context already has stays the context's:
// a test stubs a flow another one calls, as it stubbed the global before.
// Each call runs with:
//
// - globalThis.window = a proxy over the context's window, falling back to the context,
//   so window.api, alert and confirm are the context's;
// - globalThis.document = a jsdom document (escapeHtml needs one).
const vm = require('node:vm');
const path = require('node:path');
const srcPaths = require('./paths');

const VIEW = 'src/renderer/views/project-flows';
/** What flows.ts reads from the page (FlowsEnv), looked up in the context when used. */
const ENV_NAMES = [
  'loadProjects', 'showPromptDialog', 'gitGraphOpenDialog', 'saveProjectsUi', 'leaveProjectViews', 'renderProjectList',
  'pollActiveSessions', 'projectSessionsAll', 'isSessionRunning', 'taskPseudoProject', 'sessionTitle', 'pathBasename',
  'shortPathLabel', 'lastAttachedFolder', 'projectBranchName', 'forgetTerminalHistory', 'forgetPersistedTerminalSession',
  'persistTerminalSession', 'groupState', 'currentProjectTree', 'schedulesForProject', 'projectsUi', 'placeholder',
  'sessionMap', 'activePtyIds', 'sessionBusyState', 'PICONS',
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
 * Assigns the project flows' legacy names into `context`.
 * @param {any} context a vm context
 * @param {{ dialogs?: object }} [options] stand-ins for the React confirmations
 * @returns {Record<string, Function>} the flows (stubs of the context included)
 */
function installProjectFlows(context, options = {}) {
  const { createProjectFlows } = require(srcPaths.file(`${VIEW}/flows.ts`));
  const { PROJECT_FLOW_GLOBALS } = require(path.join(__dirname, 'page-names/views/project-flows/island.ts'));
  const win = windowOf(context);
  if (!context.document) context.document = dom().window.document;

  const env = {};
  for (const name of ENV_NAMES) Object.defineProperty(env, name, { get: () => readGlobal(context, name), enumerable: true });
  /** @type {Record<string, Function>} */
  const flows = createProjectFlows(env, options.dialogs);

  /** @param {Function} fn */
  const wrap = (fn) => function (/** @type {unknown[]} */ ...args) {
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

  // The context's own stubs replace the flows they stand for, for the other flows too.
  const stubbed = new Set(PROJECT_FLOW_GLOBALS.filter((/** @type {string} */ name) => name in context));
  for (const name of stubbed) flows[name] = context[name];
  for (const name of PROJECT_FLOW_GLOBALS) if (!stubbed.has(name)) context[name] = wrap(flows[name]);
  return flows;
}

module.exports = { installProjectFlows };
