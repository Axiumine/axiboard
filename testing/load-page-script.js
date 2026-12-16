// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// Runs a dual-mode module of src/common the way a page runs it, as a classic script that has no `module`: the
// module's own file, so a coverage run counts what it does (test/common-classic-scripts.test.js runs a copy of it
// inside a vm context, which the coverage tool does not follow back to the source).
//
// The module is loaded through the test runner's TypeScript loader with `module.exports` empty, which is how it
// tells a page from main: it then puts its names on `window`, or on globalThis when there is no window.
const Module = require('node:module');

/**
 * @param {string} file absolute path of the module
 * @param {{ window?: Record<string, unknown> | null }} [options] the page's window; none: the module uses globalThis
 * @returns {Record<string, unknown>} what the module set on the window (or globalThis) while it loaded
 */
function loadAsPageScript(file, { window = null } = {}) {
  const root = /** @type {Record<string, unknown>} */ (window || globalThis);
  const before = new Set(Reflect.ownKeys(root));
  const hadWindow = 'window' in globalThis;
  const previousWindow = /** @type {{ window?: unknown }} */ (globalThis).window;
  if (window) /** @type {{ window?: unknown }} */ (globalThis).window = window;
  else delete (/** @type {{ window?: unknown }} */ (globalThis)).window;
  // _compile is not in the public types: the loader's own hook, wrapped for the one file.
  const proto = /** @type {{ _compile(this: { exports: unknown }, content: string, filename: string): unknown }} */ (/** @type {unknown} */ (Module.prototype));
  const compile = proto._compile;
  proto._compile = function (content, filename) {
    if (filename === file) this.exports = null;
    return compile.call(this, content, filename);
  };
  try {
    delete require.cache[file];
    require(file);
  } finally {
    proto._compile = compile;
    delete require.cache[file];
    if (hadWindow) /** @type {{ window?: unknown }} */ (globalThis).window = previousWindow;
    else delete (/** @type {{ window?: unknown }} */ (globalThis)).window;
  }
  /** @type {Record<string, unknown>} */
  const added = {};
  for (const key of Reflect.ownKeys(root)) {
    if (before.has(key)) continue;
    added[/** @type {string} */ (key)] = root[/** @type {string} */ (key)];
    if (!window) delete root[/** @type {string} */ (key)];
  }
  return added;
}

module.exports = { loadAsPageScript };
