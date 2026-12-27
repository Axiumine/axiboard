// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/git-views.ts: which views of the Git tab a repository has, by the services its remotes are on, and
// where a view goes when the repository changes.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { GIT_VIEW_LABELS, isGitView, forgeOfGitView, gitViewsFor, gitViewFor, noForgeText } = require(srcPaths.file('shared/src/git-views.ts'));

const GITHUB = { github: true, gitlab: false };
const GITLAB = { github: false, gitlab: true };
const BOTH = { github: true, gitlab: true };
const NONE = { github: false, gitlab: false };
const labels = (forges, open) => gitViewsFor(forges, open).map((view) => GIT_VIEW_LABELS[view]);

test("a repository has git's own views, and those of each service it has a remote on", () => {
  assert.deepEqual(labels(GITHUB), ['History', 'Worktrees', 'GH Pull Requests', 'GH Issues', 'GH Actions']);
  assert.deepEqual(labels(GITLAB), ['History', 'Worktrees', 'GLab Merge Requests', 'GLab Issues', 'GLab Pipelines']);
  assert.deepEqual(labels(BOTH), ['History', 'Worktrees', 'GH Pull Requests', 'GH Issues', 'GH Actions', 'GLab Merge Requests', 'GLab Issues', 'GLab Pipelines']);
  assert.deepEqual(labels(NONE), ['History', 'Worktrees']);
});

test('while the services are not known, the open view keeps its own group', () => {
  assert.deepEqual(gitViewsFor(null), ['history', 'worktrees']);
  assert.deepEqual(gitViewsFor(null, 'actions'), gitViewsFor(GITHUB));
  assert.deepEqual(gitViewsFor(null, 'gitlab-mrs'), gitViewsFor(GITLAB));
});

test('a view stays when the other repository has it, and else goes to the one in its place', () => {
  for (const [github, gitlab] of [
    ['pulls', 'gitlab-mrs'],
    ['issues', 'gitlab-issues'],
    ['actions', 'gitlab-pipelines'],
  ]) {
    assert.equal(gitViewFor(github, GITLAB), gitlab);
    assert.equal(gitViewFor(gitlab, GITHUB), github);
    assert.equal(gitViewFor(github, BOTH), github);
    assert.equal(gitViewFor(gitlab, BOTH), gitlab);
    assert.equal(gitViewFor(github, NONE), 'history');
    assert.equal(gitViewFor(gitlab, NONE), 'history');
    assert.equal(gitViewFor(github, null), github);
  }
  assert.equal(gitViewFor('worktrees', NONE), 'worktrees');
  assert.equal(gitViewFor('history', GITLAB), 'history');
});

test('a view is told from any other value, with the service it reads', () => {
  assert.equal(isGitView('gitlab-pipelines'), true);
  for (const value of ['gitlab', 'changes', 'toString', '', null, 3]) assert.equal(isGitView(value), false, String(value));
  assert.equal(forgeOfGitView('issues'), 'github');
  assert.equal(forgeOfGitView('gitlab-issues'), 'gitlab');
  assert.equal(forgeOfGitView('worktrees'), null);
});

test('a repository on neither service says why, and how its server is made known when it has one', () => {
  assert.deepEqual(noForgeText([]), { text: 'No GitHub or GitLab remote', command: null });
  assert.deepEqual(noForgeText(['git.example.com', 'code.example.org']), {
    text: 'git.example.com, code.example.org: not a server known as GitHub or GitLab. If it is GitLab, run',
    command: 'glab auth login --hostname git.example.com',
  });
});
