// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What test/new-project-model.test.js leaves out of src/common/new-project-model.ts: a folder the dialog has nothing more about.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const model = require(srcPaths.file('src/common/new-project-model.ts'));

test('a folder with no found repositories and no environment files is just itself', () => {
  const folder = { path: '/code/app', mode: null, branch: undefined, copyEnv: new Set(), foundSelected: new Set() };
  assert.deepEqual(model.foundRepos({}, [folder]), []);
  assert.deepEqual(model.projectFolders([folder]), [{ path: '/code/app', mode: null, branch: '', copyEnv: [], nested: false }]);
});
