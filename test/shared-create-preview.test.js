// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createPreview, folderSpecs } = require('../shared/src/create-preview.ts');

const folder = (path, mode, more = {}) => ({ path, mode, branch: '', git: null, copyEnv: [], ...more });

test('names the project folder, each worktree on its branch and the folders used as they are', () => {
  const folders = [folder('/w/core', 'worktree', { copyEnv: ['.env'] }), folder('/x/Core', 'worktree', { branch: 'fix' }), folder('/w/docs', 'in-place'), folder('/w/ask', null, { git: { git: true } }), folder('/w/plain', null)];
  assert.deepEqual(createPreview('Fernwood Shop!', folders, true, ''), {
    folder: 'fernwood-shop',
    worktrees: [
      { path: '/w/core', dir: 'core', branch: 'fernwood-shop', env: ['.env'] },
      { path: '/x/Core', dir: 'Core-2', branch: 'fernwood-shop', env: [] },
    ],
    inPlace: ['/w/docs', '/w/plain'],
  });
  assert.deepEqual(
    createPreview('Quill', folders, false, 'ignored').worktrees.map((tree) => tree.branch),
    ['quill', 'fix'],
  );
});

test('Create sends a branch only for a worktree that names its own, and env files only for a worktree', () => {
  const folders = [folder('/a', 'worktree', { branch: ' fix ', copyEnv: ['.env'] }), folder('/b', null, { branch: 'x', copyEnv: ['.env'] })];
  assert.deepEqual(folderSpecs(folders, false), [
    { path: '/a', mode: 'worktree', branch: 'fix', copyEnv: ['.env'] },
    { path: '/b', mode: 'in-place', branch: '', copyEnv: [] },
  ]);
  assert.equal(folderSpecs(folders, true)[0].branch, '');
});
