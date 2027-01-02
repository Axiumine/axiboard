// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/worktree-vcs.ts: what the Worktrees view says and offers of Mercurial's shares.
const test = require('node:test');
const assert = require('node:assert/strict');
const { HG_NO_FILTERS, isHg, vcsWords, wtCreateWords } = require('../shared/src/worktree-vcs.ts');
const { hgProjectId } = require('../shared/src/vcs-id.ts');

test('Mercurial has its own words and no locks', () => {
  assert.equal(HG_NO_FILTERS.has('locked'), true);
  assert.deepEqual(
    wtCreateWords(true).modes.map(([id]) => id),
    ['new', 'existing', 'detached'],
  );
  assert.equal(wtCreateWords(false).name, 'Branch name');
  assert.deepEqual(vcsWords(true), { tool: 'Mercurial', branch: 'bookmark', branches: 'bookmarks' });
  assert.deepEqual(vcsWords(false), { tool: 'git', branch: 'branch', branches: 'branches' });
});

test("a project's id says when the calls are Mercurial's", () => {
  assert.equal(isHg(hgProjectId('p1')), true);
  assert.equal(isHg('p1'), false);
  assert.equal(isHg(null), false);
});
