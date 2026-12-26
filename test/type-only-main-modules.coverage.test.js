// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The modules that hold only types: they compile to nothing, so loading one yields no runtime export.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

for (const name of ['harnesses/types', 'harnesses/commands/types', 'ipc/handler-types', 'src/common/stored-file.ts']) {
  test(`${name} holds only types: it loads and has no runtime export`, () => {
    assert.deepEqual(Object.keys(require(srcPaths.file(name))), []);
  });
}
