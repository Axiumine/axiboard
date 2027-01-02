// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the highlight of the comment lines goes when their diff is read anew.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseUnifiedDiff } from '@axiboard/shared/git-diff-model';
import { followedKey } from '../../src/views/git/comment-follow';

const diff = (body: string): ReturnType<typeof parseUnifiedDiff> => parseUnifiedDiff(`diff --git a/f b/f\n--- a/f\n+++ b/f\n${body}`);

test('the highlight goes with its line, and what is no line keeps its row', () => {
  const was = diff('@@ -1,2 +1,2 @@\n one\n-two\n+TWO\n');
  const now = diff('@@ -1,2 +1,3 @@\n+zero\n one\n-two\n+TWO\n');
  assert.equal(followedKey(was, now, 'line:6'), 'line:7');
  assert.equal(followedKey(was, now, 'card:a:0'), 'card:a:0');
  assert.equal(followedKey(was, diff('@@ -1 +1 @@\n other\n'), 'line:6'), 'line:6');
});

test('where it cannot be told which of two alike it was, the highlight takes the nearest', () => {
  const added = diff('@@ -0,0 +1 @@\n+x\n@@ -20,0 +21 @@\n+x\n');
  assert.equal(followedKey(added, diff('@@ -0,0 +20 @@\n+x\n@@ -30,0 +50 @@\n+x\n'), 'line:6'), 'line:4');
  const removed = diff('@@ -1 +0,0 @@\n-g\n@@ -20 +18,0 @@\n-g\n');
  assert.equal(followedKey(removed, diff('@@ -18 +17,0 @@\n-g\n@@ -50 +48,0 @@\n-g\n'), 'line:6'), 'line:4');
});

test('a line is followed to where its names prove it is, not to the nearest like it', () => {
  const was = diff('@@ -1,4 +1,4 @@\n [a]\n x=1\n [b]\n x=1\n');
  const now = diff('@@ -1,4 +1,6 @@\n+p\n+q\n [a]\n x=1\n [b]\n x=1\n');
  assert.equal(followedKey(was, now, 'line:7'), 'line:9');
});
