// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Git Graph: the root commits of a repository are compared in any order, and a page read with stashes and uncommitted
// changes turned off asks git for neither. Git is a stand-in: no repository is needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupService } = require('./helpers/git-graph-service-rig');
const srcPaths = require('../testing/paths');

const service = require(srcPaths.file('git-graph-service'));

test('a repository keeps its settings while its root commits are the same, in whatever order git gives them', async () => {
  let roots = ['bbbb', 'aaaa', 'cccc', 'aaaa'];
  setupService({ git: { rootCommitHashes: async () => [...roots] } });
  await service.setGitGraphRepoConfig('/work/app', { showTags: false });

  roots = ['cccc', 'aaaa', 'bbbb', 'aaaa'];
  assert.equal((await service.getGitGraphRepoConfig('/work/app')).config.showTags, false);

  roots = ['dddd', 'aaaa'];
  assert.equal((await service.getGitGraphRepoConfig('/work/app')).config.showTags, true, 'another repository starts afresh');
});

test('a page with stashes and uncommitted changes turned off reads neither', async () => {
  const asked = [];
  const git = {
    forEachRef: async () => ({ heads: [], remotes: [], tags: [] }),
    logWithParents: async () => [],
    run: async (args) => {
      asked.push(args.join(' '));
      return 'abc';
    },
    stashList: async () => {
      asked.push('stash');
      return [];
    },
  };
  setupService({ git });
  const page = await service.getProjectGitGraph('/work/app', { showStashes: false, showUncommittedChanges: false });
  assert.deepEqual(page.stashes, []);
  assert.equal(page.uncommitted, null);
  assert.deepEqual(asked, ['--no-optional-locks rev-parse HEAD']);
});
