// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The repository tabs helpers (src/renderer/views/worktrees/repo-tabs.ts) for
// the tests that load a legacy view in a vm context, a jsdom window or the
// Node global. The views call these by global name (gitRepoTabsHtml,
// gitShownRepos, ...); they are TypeScript now and run in the Node realm,
// where `document` may not be defined. So each function is wrapped: while it
// runs, globalThis.document is the context's document, or a body-less stand-in
// when it has none or only a stub without createElement (escapeHtml builds a div
// and reads its innerHTML).
const srcPaths = require('./paths');

const NAMES = [
  'gitRepoColors', 'gitRepoTabLabel', 'gitRepoSelectionOf', 'gitSetRepoSelection', 'gitShownRepos',
  'gitIsMultiRepo', 'gitRepoTabsHtml', 'gitWireRepoTabs', 'gitRepoSelectOnly', 'gitRepoToggle',
];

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

/**
 * Assigns the repository tabs helpers into `context`, each run against the
 * context's document. Call it where git-repo-tabs.js used to be loaded.
 * @param {any} context a vm context, a jsdom window, or globalThis
 * @param {any} [tabs] the module, when the caller loads it (vitest gives each page a fresh one)
 * @returns {Record<string, Function>} the wrapped functions
 */
function installRepoTabs(context, tabs = require(srcPaths.file('src/renderer/views/worktrees/repo-tabs.ts'))) {
  /** @type {Record<string, Function>} */
  const wrapped = {};
  for (const name of NAMES) {
    const fn = tabs[name];
    wrapped[name] = function (/** @type {unknown[]} */ ...args) {
      // Defined, not assigned: under vitest's jsdom, document is a getter.
      const doc = context.document;
      const restoreDocument = override('document', doc && typeof doc.createElement === 'function' ? doc : BODYLESS_DOCUMENT);
      try {
        return fn(...args);
      } finally {
        restoreDocument();
      }
    };
    context[name] = wrapped[name];
  }
  return wrapped;
}

module.exports = { installRepoTabs, GIT_REPO_TABS_NAMES: NAMES };
