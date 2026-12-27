// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a fixer works (src/main/merge-queue/fix-place.ts), with a git and worktrees that are made up.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { fixPlace } = require(srcPaths.file('src/main/merge-queue/fix-place'));
const { QueueError } = require(srcPaths.file('src/main/merge-queue/engine'));

test('a worktree that cannot be made for the fixer is refused, with what was said', async () => {
  const made = [];
  // No branch has the name yet.
  const git = async () => ({ code: 1, stdout: '', stderr: '' });
  const createWorktree = async (projectId, spec) => {
    made.push([projectId, spec]);
    return { error: 'The folder is already there' };
  };
  const asked = { projectId: 'p', repository: '/code/app', entry: { name: 'broken', branch: null, commit: 'abc1234' }, cli: 'claude', running: [] };
  await assert.rejects(fixPlace({ git, createWorktree }, asked), (err) => err instanceof QueueError && err.code === 'refused' && err.message === 'The folder is already there');
  assert.deepEqual(made, [['p', { repoPath: '/code/app', mode: 'new', branch: 'fix/broken', attach: true, startPoint: 'abc1234' }]]);
});
