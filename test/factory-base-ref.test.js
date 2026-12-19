// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a job's change is measured from (src/common/factory/base-ref.ts): the base, or the branch of the parent a stacked
// job builds on while that parent is open, on the remote when the folder has one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { baseRefOf, openParent } = require(paths.file('src/common/factory/base-ref'));

const JOB = { baseBranch: 'main' };

test('a job with no parent is measured from its base: the remote branch with a GitHub remote, the local one without', () => {
  assert.equal(baseRefOf(JOB, undefined, true), 'origin/main');
  assert.equal(baseRefOf(JOB, null, true), 'origin/main');
  assert.equal(baseRefOf(JOB, undefined, false), 'main');
});

test('a job stacked on an open parent is measured from the parent branch', () => {
  for (const stage of ['queued', 'build', 'pr-ready', 'needs-human', 'merging']) {
    assert.equal(baseRefOf(JOB, { stage, branch: 'job/001-a' }, true), 'origin/job/001-a', stage);
    assert.equal(baseRefOf(JOB, { stage, branch: 'job/001-a' }, false), 'job/001-a', stage);
  }
});

test('a parent that is merged, rejected or stopped, or has no branch yet, leaves the base', () => {
  for (const stage of ['merged', 'rejected', 'stopped']) assert.equal(baseRefOf(JOB, { stage, branch: 'job/001-a' }, true), 'origin/main', stage);
  assert.equal(baseRefOf(JOB, { stage: 'queued' }, true), 'origin/main');
});

test('openParent gives the parent only while it is open', () => {
  const open = { stage: 'build', branch: 'b' };
  assert.equal(openParent(open), open);
  assert.equal(openParent({ stage: 'merged' }), undefined);
  assert.equal(openParent(null), undefined);
  assert.equal(openParent(undefined), undefined);
});
