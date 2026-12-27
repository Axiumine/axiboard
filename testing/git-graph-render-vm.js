// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// git-graph-render.js's functions (src/renderer/views/git-graph/render.ts since
// R12a) for the tests that load other legacy views in a vm context or a jsdom
// window, where git-graph-render.js used to be loaded. The script read
// escapeAttr, PICONS and computeGitGraphLayout as its page's globals, and its
// dates came from the page's clock; render.ts runs in the Node realm and reads
// globalThis. So each function is wrapped: while it runs, those globals are
// the context's (and Date is the context's when it has its own, e.g. the
// golden harness's fake clock).
const srcPaths = require('./paths');

const READS = ['escapeAttr', 'PICONS', 'computeGitGraphLayout'];

/**
 * Points globalThis[name] at `value` (or removes it for undefined); returns what puts it back.
 * @param {string} name
 * @param {unknown} value
 */
function override(name, value) {
  /** @type {Record<string, unknown>} */
  const g = globalThis;
  const own = Object.getOwnPropertyDescriptor(g, name);
  if (value === undefined) delete g[name];
  else Object.defineProperty(g, name, { value, configurable: true, writable: true, enumerable: false });
  return () => {
    if (own) Object.defineProperty(g, name, own);
    else delete g[name];
  };
}

/**
 * Assigns render.ts's exports into `context` (functions wrapped as above,
 * constants as they are). Call it where git-graph-render.js used to be loaded.
 * @param {import('./vm').VmContext} context a vm context or a jsdom window
 * @param {Record<string, unknown>} [render] the module, when the caller loads it
 * @returns {Record<string, import('./vm').Fn>} the wrapped functions
 */
function installGitGraphRender(context, render = require(srcPaths.file('src/renderer/views/git-graph/render.ts'))) {
  /** @type {Record<string, import('./vm').Fn>} */
  const wrapped = {};
  /** @returns {value is import('./vm').Fn} */
  const isFn = (/** @type {unknown} */ value) => typeof value === 'function';
  for (const [name, value] of Object.entries(render)) {
    if (!isFn(value)) {
      context[name] = value;
      continue;
    }
    /** @this {unknown} @param {unknown[]} args */
    wrapped[name] = function (...args) {
      const restores = READS.map((key) => override(key, context[key]));
      if (typeof context.Date === 'function') restores.push(override('Date', context.Date));
      try {
        return value.apply(this, args);
      } finally {
        for (const restore of restores.reverse()) restore();
      }
    };
    context[name] = wrapped[name];
  }
  return wrapped;
}

module.exports = { installGitGraphRender };
