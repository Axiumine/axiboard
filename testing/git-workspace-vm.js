// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Git workspace helpers (src/renderer/views/git-workspace/workspace.ts) for
// the tests that load a legacy view in a vm context. The views call these by
// global name (gitTabState, gitTreeRows, ...); they are TypeScript now and run
// in the Node realm, where `window` and `document` are not defined. So each
// function is wrapped: while it runs, globalThis.window points at the context's
// window (a view's own globals, such as prTabState, are looked up there like
// legacyFn does, with the context's global as the fallback), and
// globalThis.document at the context's document, or at a body-less stand-in
// when it has none (escapeHtml, which the helpers use, builds a div and reads
// its innerHTML; gitChangesConfirm paints nothing without a body).
const srcPaths = require('./paths');

const NAMES = ['gitTabState', 'projectGitView', 'setProjectGitView', 'renderProjectGitWorkspace', 'gitDiffLines', 'buildGitChangeTree', 'gitTreeRows', 'gitChangesConfirm'];

/** A document with just what escapeHtml needs: a div whose innerHTML is its text, escaped. */
const BODYLESS_DOCUMENT = {
  createElement() {
    let text = '';
    return {
      /** @param {unknown} value */
      set textContent(value) {
        text = value == null ? '' : String(value);
      },
      get innerHTML() {
        return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      },
    };
  },
};

/**
 * Points globalThis[name] at `value`; returns what puts it back.
 * @param {string} name
 * @param {unknown} value
 */
function override(name, value) {
  /** @type {Record<string, unknown>} */
  const g = globalThis;
  const own = Object.getOwnPropertyDescriptor(g, name);
  Object.defineProperty(g, name, { value, configurable: true, writable: true, enumerable: true });
  return () => {
    if (own) Object.defineProperty(g, name, own);
    else delete g[name];
  };
}

/** @typedef {import('./vm').Fn} Fn */
/** @typedef {import('./vm').VmContext} VmContext */

/** @returns {value is Fn} */
const isFn = (/** @type {unknown} */ value) => typeof value === 'function';

/**
 * Points the functions of the module's `pageDeps` seam (the views and states the workspace asks of the page) at the
 * context's functions of the same name; returns what puts them back.
 * @param {Record<string, unknown> | undefined} deps
 * @param {VmContext} context
 */
function bindContextDeps(deps, context) {
  /** @type {Record<string, unknown>} */
  const saved = {};
  const seam = deps || {};
  for (const key of Object.keys(seam)) {
    if (typeof context[key] !== 'function') continue;
    saved[key] = seam[key];
    seam[key] = context[key];
  }
  return () => {
    Object.assign(deps || {}, saved);
  };
}

/** @param {VmContext} context a vm context */
function windowOf(context) {
  const own = context.window || {};
  // A DOM window's event methods refuse any other `this`, the proxy included.
  const add = own.addEventListener;
  const listen = isFn(add) ? add.bind(own) : undefined;
  return new Proxy(own, {
    get: (target, prop) => {
      if (prop === 'addEventListener' && listen) return listen;
      return prop in target ? target[prop] : context[prop];
    },
    has: (target, prop) => prop in target || prop in context,
  });
}

/** The module, given the views it draws as the app gives them. */
function wiredWorkspace() {
  /** @type {{ wireGit(): void }} */
  const { wireGit } = require(srcPaths.file('src/renderer/app/wire/git.ts'));
  wireGit();
  return require(srcPaths.file('src/renderer/views/git-workspace/workspace.ts'));
}

/**
 * Assigns the workspace helpers into `context`, each run against the context's
 * window and document. Call it where project-git-view.js used to be loaded.
 * @param {VmContext} context a vm context (or a jsdom window: its own window and document)
 * @param {import('./vm').WorkspaceModule} [workspace] the module, when the caller loads it (vitest gives each page a fresh one)
 * @returns {Record<string, Fn>} the wrapped functions
 */
function installGitWorkspace(context, workspace = wiredWorkspace()) {
  const win = windowOf(context);
  /** @type {Record<string, Fn>} */
  const wrapped = {};
  for (const name of NAMES) {
    const fn = workspace[name];
    wrapped[name] = function (/** @type {unknown[]} */ ...args) {
      // Defined, not assigned: under vitest's jsdom, window and document are getters.
      const restoreWindow = override('window', win);
      const restoreDocument = override('document', context.document || BODYLESS_DOCUMENT);
      const restoreDeps = bindContextDeps(workspace.pageDeps, context);
      try {
        if (!isFn(fn)) throw new TypeError(`${name} is not a function of the module`);
        return fn(...args);
      } finally {
        restoreDeps();
        restoreDocument();
        restoreWindow();
      }
    };
    context[name] = wrapped[name];
  }
  return wrapped;
}

module.exports = { installGitWorkspace, GIT_WORKSPACE_NAMES: NAMES };
