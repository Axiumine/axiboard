// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/factory/diff-cut.ts: whether the diff.patch of a round was cut, which the approver is told and which keeps a job from merging alone.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { diffWasCut } = require(srcPaths.file('src/main/factory/diff-cut.ts'));
const { createGitOps } = require(srcPaths.file('src/main/factory/git-ops.ts'));

test('a diff that ends with the line git-ops writes when it cuts is a cut one; no diff, a whole one or a line in the middle is not', () => {
  assert.equal(diffWasCut('+a\n[diff cut at 409600 bytes]\n'), true);
  assert.equal(diffWasCut(null), false);
  assert.equal(diffWasCut(''), false);
  assert.equal(diffWasCut('+a\n+b\n'), false);
  assert.equal(diffWasCut('[diff cut at 12 bytes]\n+a\n'), false);
});

test('the line git-ops writes is the one it looks for', async () => {
  const big = 'x'.repeat(100);
  const ops = createGitOps(async () => ({ code: 0, stdout: big, stderr: '' }));
  assert.equal(diffWasCut(await ops.diff('/r', 'main', { maxBytes: 10 })), true);
  assert.equal(diffWasCut(await ops.diff('/r', 'main', { maxBytes: 1000 })), false);
});
