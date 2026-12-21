// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Pull Requests modules (src/renderer/views/pull-requests: tab.ts, search.ts,
// detail.tsx, markdown.ts) for the tests that loaded the legacy view in a vm
// context and called its functions by name (ctx.prRowHtml(...)). The modules
// are TypeScript now and run in the Node realm, where they read `window`,
// `document`, `localStorage` and the page's PICONS at call time. So
// loadPullRequests(context) loads a fresh copy of the modules (the tab's state
// lives in them), assigns every export onto the context under its legacy name
// (so `vm.runInContext('PR_DEFAULT_FILTER', ctx)` still reads it), and points
// those globals at the context's own until the next call: its window (with
// the context's globals as the fallback, as git-workspace-vm.js does), its
// document or a body-less stand-in, its localStorage and its PICONS.
const srcPaths = require('./paths');

const DIR = srcPaths.file('src/renderer/views/pull-requests');
const MODULES = ['tab.tsx', 'search.ts', 'detail.tsx', 'markdown.ts'];

/** A document with just what escapeHtml needs: a div whose innerHTML is its text, escaped. */
const BODYLESS_DOCUMENT = {
  createElement() {
    let text = '';
    return {
      /** @param {unknown} value */
      set textContent(value) { text = value == null ? '' : String(value); },
      get innerHTML() { return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); },
    };
  },
};

/** @typedef {import('./vm').Fn} Fn */
/** @typedef {import('./vm').VmContext} VmContext */

/** @returns {value is Fn} */
const isFn = (/** @type {unknown} */ value) => typeof value === 'function';

/** @param {VmContext} context a vm context */
function windowOf(context) {
  const own = context.window || {};
  return new Proxy(own, {
    get: (target, prop) => (prop in target ? target[prop] : context[prop]),
    has: (target, prop) => prop in target || prop in context,
  });
}

/**
 * @param {string} name
 * @param {unknown} value
 */
function define(name, value) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true, enumerable: true });
}

/** Forget the modules of the folder (and what they import from it), so the next require gives fresh ones. */
function forget() {
  for (const key of Object.keys(require.cache)) if (key.startsWith(DIR)) delete require.cache[key];
}

/** The page calls of page-deps.ts a context's stub replaces, by the page's own name. */
const SEAM_CALLS = [
  'showContextMenu', 'selectedProject', 'projectTab', 'projectGitView', 'pathBasename', 'fileIconHtml', 'openWebPagePanel',
  'openActionsRun', 'gitGraphRepoList', 'gitGraphLoadRepositories', 'gitGraphSortRepositories', 'gitGraphState',
];

/**
 * Points the freshly loaded modules' seams (views/pull-requests/page-deps.ts) at what the context
 * defines: its PICONS and the page functions it stubs; what it lacks is a page without it.
 * @param {VmContext} context
 */
function pointPage(context) {
  /** @type {import('./vm').PrPageDepsModule} */
  const deps = require(`${DIR}/page-deps.ts`);
  const seam = deps.pageDeps;
  const has = deps.pageHas;
  seam.PICONS = () => context.PICONS;
  for (const name of SEAM_CALLS) {
    // The context's own function when it has one at call time (a test may set it after the load), else the module's.
    const real = seam[name];
    if (!real) throw new TypeError(`page-deps has no ${name}`);
    seam[name] = (/** @type {unknown[]} */ ...args) => {
      const own = context[name];
      return isFn(own) ? own.apply(context, args) : real(...args);
    };
  }
  has.gitGraph = typeof context.gitGraphRepoList === 'function';
  has.openActionsRun = typeof context.openActionsRun === 'function';
  has.relativeTimes = typeof context.gitGraphFormatRelative === 'function';
  has.fileIcons = typeof context.fileIconHtml === 'function';
  has.gitDiffLines = typeof context.gitDiffLines === 'function';
  has.changeTree = typeof context.buildGitChangeTree === 'function' && typeof context.gitTreeRows === 'function';
}

/**
 * Loads fresh Pull Requests modules for `context` and assigns their exports onto it.
 * @param {VmContext} context a vm context with the page globals the view reads
 * @returns {VmContext} the context
 */
function loadPullRequests(context) {
  define('window', windowOf(context));
  define('document', context.document || BODYLESS_DOCUMENT);
  define('localStorage', context.localStorage);
  define('PICONS', context.PICONS);
  forget();
  for (const file of MODULES) {
    /** @type {Record<string, unknown>} */
    const mod = require(`${DIR}/${file}`);
    for (const [name, value] of Object.entries(mod)) if (!(name in context) || name.startsWith('pr') || name.startsWith('PR_')) context[name] = value;
  }
  pointPage(context);
  // The *Html builders the legacy view wrote as strings: the production components drawn as static markup.
  for (const helper of ['pull-requests-detail-html.tsx', 'pull-requests-list-html.tsx']) {
    /** @type {Record<string, unknown>} */
    const builders = require(`./${helper}`);
    for (const [name, value] of Object.entries(builders)) context[name] = value;
  }
  return context;
}

module.exports = { loadPullRequests };

// What the Actions tab borrows from the Pull Requests view, by name (the island's facades).
const HELPERS = ['prTabState', 'prSavedRemote', 'prSaveRemote', 'prRelative', 'prCloseFilterMenu',
  'prOpenCheckMenu', 'prRepoPaths', 'prSameSet', 'prLoadRepositories'];

/**
 * Points globalThis[name] at `value`; returns what puts it back.
 * @param {string} name
 * @param {unknown} value
 */
function override(name, value) {
  /** @type {Record<string, unknown>} */
  const g = globalThis;
  const own = Object.getOwnPropertyDescriptor(g, name);
  define(name, value);
  return () => {
    if (own) Object.defineProperty(g, name, own);
    else delete g[name];
  };
}

/**
 * Publishes the helpers the Actions tab borrows in a page's window (a jsdom
 * window of testing/golden), as the islands bundle does: each runs with that
 * window, its document, its localStorage and its PICONS as the globals.
 * @param {VmContext & { eval(code: string): unknown }} win the page's window
 * @param {Record<string, Fn>} tab the tab.ts module (a fresh instance per page)
 */
function installPullRequestHelpers(win, tab) {
  for (const name of HELPERS) {
    const fn = tab[name];
    if (!fn) throw new TypeError(`the tab has no ${name}`);
    win[name] = /** @param {unknown[]} args */ function (...args) {
      const restore = [
        override('window', win), override('document', win.document), override('localStorage', win.localStorage),
        override('PICONS', win.eval('typeof PICONS === "undefined" ? undefined : PICONS')),
      ];
      try {
        return fn(...args);
      } finally {
        for (const undo of restore.reverse()) undo();
      }
    };
  }
}

module.exports.installPullRequestHelpers = installPullRequestHelpers;
