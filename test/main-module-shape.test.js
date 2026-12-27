// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main process's TypeScript modules export one way only. A .ts file with
// ESM `export`s is an ECMAScript module to esbuild: a `module.exports = …` in it
// then assigns the bundle's own module.exports (out/main/index.js), not the
// module's, and its names are lost in the build while the tests under tsx still
// pass. Each file keeps either ESM exports or a CommonJS module.exports object.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOTS = ['src/main', 'src/workers'].map((dir) => path.join(srcPaths.ROOT, dir));

function tsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...tsFiles(full));
    else if (/\.(ts|mts|cts)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

// Code without its comments: block comments, and line comments that start a
// line or follow whitespace (so `https://` in a string stays).
function withoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
}

function mixesExports(text) {
  const code = withoutComments(text);
  const esm = /^export\s/m.test(code);
  const cjs = /\bmodule\.exports\s*(=[^=]|\.[A-Za-z_$][\w$]*\s*=[^=])/.test(code);
  return esm && cjs;
}

test('the check tells a file that mixes ESM exports and module.exports from one that does not', () => {
  assert.equal(mixesExports('export function a() {}\nmodule.exports = { a };\n'), true);
  assert.equal(mixesExports('export const a = 1;\nmodule.exports.b = 2;\n'), true);
  assert.equal(mixesExports('export function a() {}\n// module.exports = { a } was here\n'), false);
  assert.equal(mixesExports('/* module.exports = {} */\nexport { a };\n'), false);
  assert.equal(mixesExports('const a = 1;\nmodule.exports = { a };\n'), false);
  assert.equal(mixesExports('export { a };\nif (module.exports === x) {}\n'), false);
});

test('no main-process or worker .ts file has both ESM exports and a module.exports assignment', () => {
  const mixed = ROOTS.flatMap(tsFiles)
    .filter((file) => mixesExports(fs.readFileSync(file, 'utf8')))
    .map((file) => path.relative(srcPaths.ROOT, file));
  assert.deepEqual(mixed, []);
});

test('the main build stops on a module.exports in an ECMAScript module', () => {
  const script = fs.readFileSync(path.join(srcPaths.ROOT, 'scripts', 'build-main.mjs'), 'utf8');
  assert.match(script, /logOverride:\s*\{\s*'commonjs-variable-in-esm':\s*'error'\s*}/);
});
