// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job of a folder with no GitHub remote ends at a ready branch (src/main/factory/engine-finish.ts, reconcile): once the
// person merges that branch into the base branch, the job is merged, its worktree and branch go, and the plan is ticked.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const READY = { seq: 1, stage: 'pr-ready', worktree: '/wt/a', branch: 'job/001-job' };

test('a ready branch the person merged into the base ends the job: merged, worktree and branch removed, plan ticked', async () => {
  const h = createRig();
  h.state.repo = null;
  h.enable();
  h.gitOps.isAncestor = async (...args) => {
    h.calls.push(['isAncestor', ...args]);
    return true;
  };
  h.job(READY);
  await h.settle();
  const job = h.get('001-job');
  assert.equal(job.stage, 'merged');
  assert.equal(job.worktree, undefined);
  assert.deepEqual(h.names('isAncestor'), [['isAncestor', '/repo', 'refs/heads/job/001-job', 'refs/heads/main']]);
  assert.deepEqual(h.names('removeWorktree'), [['removeWorktree', '/repo', '/wt/a', { deleteBranch: 'job/001-job' }]]);
  assert.equal(h.names('planOps').length, 1);
  h.cleanup();
});

test('a ready branch not merged yet, a job with a pull request on GitHub, or one with no branch name stays as it is', async () => {
  const waiting = createRig();
  waiting.state.repo = null;
  waiting.enable();
  waiting.job(READY);
  await waiting.settle();
  assert.equal(waiting.stage('001-job'), 'pr-ready');
  assert.deepEqual(waiting.names('removeWorktree'), []);
  waiting.cleanup();

  const github = createRig();
  github.enable();
  github.gitOps.isAncestor = async () => {
    throw new Error('not asked on GitHub');
  };
  github.job(READY);
  await github.settle();
  assert.equal(github.stage('001-job'), 'pr-ready');
  github.cleanup();

  const nameless = createRig();
  nameless.state.repo = null;
  nameless.enable();
  nameless.gitOps.isAncestor = async () => {
    throw new Error('not asked without a branch');
  };
  nameless.job({ ...READY, branch: undefined });
  await nameless.settle();
  assert.equal(nameless.stage('001-job'), 'pr-ready');
  nameless.cleanup();
});
