// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Preloaded by testing/run-node-tests.mjs (NODE_OPTIONS --require, so in every
// test process). tsx turns a module with exports into CommonJS through esbuild,
// which ends it with `0&&(module.exports={a,b});` (spaces or not), a line for Node's
// export detection that never runs. V8 counts it as a branch that is never taken,
// so no file with an export could be at 100% of its branches. It is blanked here
// with spaces (same length, newlines kept, so the source map still lines up)
// just before the module is compiled; nothing else changes.
'use strict';
const Module = require('node:module');
/**
 * Module's prototype, with the compile step Node keeps to itself.
 * @returns {value is { _compile(this: unknown, content: string, filename: string): unknown }}
 */
const compiles = (/** @type {unknown} */ value) => !!value && typeof value === 'object' && '_compile' in value && typeof value._compile === 'function';
/** @type {unknown} */
const loader = Module.prototype;
if (!compiles(loader)) throw new TypeError('Node no longer has Module#_compile');

const ANNOTATION = /0\s*&&\s*\(module\.exports\s*=\s*\{[^}]*}\);?/;
const compile = loader._compile;

loader._compile = /** @this {unknown} */ function blanked(/** @type {string} */ content, /** @type {string} */ filename) {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the pattern runs once over the test loader’s own input, with no nested quantifier that can backtrack
  const code = /0\s*&&\s*\(module\.exports/.test(content) ? content.replace(ANNOTATION, (/** @type {string} */ text) => text.replace(/[^\n]/g, ' ')) : content;
  return compile.call(this, code, filename);
};
