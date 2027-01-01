// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/git-diff-note.ts: what a diff's header says in words, and the name of a changed file's side.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseUnifiedDiff } = require('../shared/src/git-diff-model.ts');
const { diffNote, diffSideLabel } = require('../shared/src/git-diff-note.ts');

const note = (...lines) => diffNote(parseUnifiedDiff(lines.join('\n')));

test('a new, deleted, renamed or mode-changed file and a binary one are named, others say nothing', () => {
  assert.equal(note('diff --git a/x b/x', 'new file mode 100644'), 'New file');
  assert.equal(note('diff --git a/x b/x', 'deleted file mode 100644'), 'Deleted file');
  assert.equal(note('diff --git a/a b/b', 'rename from a', 'rename to b', 'old mode 100644', 'new mode 100755'), 'Renamed from a · Mode 100644 · → 100755');
  assert.equal(note('diff --git a/i b/i', 'Binary files a/i and b/i differ'), 'Binary file');
  assert.equal(note('--- a/x', '+++ b/x', '@@ -1 +1 @@', '-new file mode', '+rename from x'), '');
  assert.equal(diffNote(null), '');
  assert.equal(diffNote(undefined), '');
});

test('the side of a changed file', () => {
  assert.equal(diffSideLabel('merge', { status: 'conflicted' }), 'Merge conflict');
  assert.equal(diffSideLabel('staged', { status: 'modified' }), 'Staged');
  assert.equal(diffSideLabel('unstaged', { status: 'untracked' }), 'Untracked');
  assert.equal(diffSideLabel('unstaged', { status: 'modified' }), 'Unstaged');
});
