// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { archiveTargets } = require('../shared/src/git-graph-actions.ts');
const { graphOptions } = require('../shared/src/git-graph-options.ts');

test('an archive is offered of each branch and tag of a commit, else of the commit itself', () => {
  const row = { kind: 'commit', hash: 'abc', shortHash: 'ab', refs: { heads: ['main'], remotes: [{ remote: 'origin', name: 'main' }], tags: ['v1'] } };
  assert.deepEqual(archiveTargets(row), [
    { ref: 'main', refType: 'branch', suggestedName: 'main' },
    { ref: 'main', refType: 'remote-branch', remote: 'origin', suggestedName: 'origin-main' },
    { ref: 'v1', refType: 'tag', suggestedName: 'v1' },
  ]);
  assert.deepEqual(archiveTargets({ kind: 'commit', hash: 'abc', shortHash: 'ab' }), [{ ref: 'abc', refType: 'hash', suggestedName: 'ab' }]);
  assert.deepEqual(archiveTargets({ kind: 'stash', hash: 'abc', shortHash: 'ab' }), []);
});

test("the graph is read as the repository's settings say, everything shown unless turned off", () => {
  const usual = { order: 'date', showRemote: true, showTags: true, showStashes: true, showUncommittedChanges: true, includeReflogCommits: false, firstParentOnly: false };
  assert.deepEqual(graphOptions(undefined), usual);
  const set = { commitsOrder: 'topo', showRemoteBranches: false, showTags: false, showStashes: false, showUncommittedChanges: false, includeCommitsMentionedByReflogs: true, onlyFollowFirstParent: true };
  assert.deepEqual(graphOptions(set), { order: 'topo', showRemote: false, showTags: false, showStashes: false, showUncommittedChanges: false, includeReflogCommits: true, firstParentOnly: true });
});
