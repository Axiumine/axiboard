// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// main-types.d.ts only describes the shapes main.ts hands to modules that stay
// CommonJS. It is a declaration file, so that nothing of it exists at run time:
// no module to load, nothing in a bundle, and no code for the coverage run to
// count (a module of types only still has the loader's helpers).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const MAIN = path.dirname(srcPaths.file('src/main/main.ts'));

test('main-types is a declaration file, which no program can load', () => {
  assert.equal(fs.existsSync(path.join(MAIN, 'main-types.d.ts')), true);
  assert.equal(fs.existsSync(path.join(MAIN, 'main-types.ts')), false);
  assert.throws(() => require(path.join(MAIN, 'main-types')), { code: 'MODULE_NOT_FOUND' });
});

test('main.ts takes its types and nothing else from main-types', () => {
  const main = fs.readFileSync(path.join(MAIN, 'main.ts'), 'utf8');
  const lines = main.split('\n').filter((line) => line.includes("'./main-types'"));
  assert.ok(lines.length > 0);
  assert.equal(
    lines.every((line) => line.startsWith('import type ')),
    true,
  );
});
