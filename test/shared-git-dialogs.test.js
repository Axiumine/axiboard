// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the History of both apps makes from names: its dialogs' checks, its links, and Mercurial's words.
const test = require('node:test');
const assert = require('node:assert/strict');
const { substituteSpaces, validateRefName, validateRemoteName, suggestNextTagName, commitDropVisible } = require('../shared/src/git-dialogs.ts');
const { isIssueRegex, buildIssueUrl, issueParts, pullRequestUrl } = require('../shared/src/git-links.ts');
const { hgWorded } = require('../shared/src/vcs-words.ts');
const { HG_NO_FILTERS, wtCreateWords } = require('../shared/src/worktree-vcs.ts');
const { commitErrorText, commitDoneText } = require('../shared/src/git-commit.ts');

test('names are written and checked as the settings and git ask', () => {
  assert.equal(substituteSpaces('a b c', 'hyphen'), 'a-b-c');
  assert.equal(substituteSpaces('a b', 'underscore'), 'a_b');
  assert.equal(substituteSpaces('a b', 'none'), 'a b');
  assert.equal(validateRefName('topic/x'), null);
  for (const name of ['', 'a\u0001', 'a\u007f', 'a..b', 'a//b', 'a b', '/a', '-a', 'a.lock', '@', 'a@{1}']) assert.equal(typeof validateRefName(name), 'string', name);
  assert.equal(validateRemoteName('origin'), null);
  for (const name of ['', '-x', 'a/b']) assert.equal(typeof validateRemoteName(name), 'string', name);
  assert.equal(suggestNextTagName(['v2.0', 'v10\nx', null]), 'v3.0');
  assert.equal(suggestNextTagName(null), '');
});

test('only a commit with one child that is no merge, and a parent, is dropped', () => {
  assert.equal(commitDropVisible(null), false);
  assert.equal(commitDropVisible({}), false);
  assert.equal(commitDropVisible({ parents: ['a', 'b'] }), false);
  assert.equal(commitDropVisible({ parents: ['a'] }), false);
  assert.equal(commitDropVisible({ parents: ['a'], children: [{ parents: ['x', 'y'] }] }), false);
  assert.equal(commitDropVisible({ parents: ['a'], children: [{}] }), true);
});

test('issues of a text are links, by a regex that compiles', () => {
  const linking = { regex: '#(\\d+)', url: 'https://example.com/$1$2' };
  assert.equal(isIssueRegex(''), true);
  assert.equal(isIssueRegex('#(\\d+)'), true);
  assert.equal(isIssueRegex('('), false);
  assert.equal(buildIssueUrl(linking, 'fix #4'), 'https://example.com/4');
  assert.equal(buildIssueUrl(linking, 'none'), null);
  assert.equal(buildIssueUrl(linking, ''), null);
  assert.equal(buildIssueUrl({ regex: '(', url: 'u' }, 'x'), null);
  assert.equal(buildIssueUrl(null, 'x'), null);
  assert.deepEqual(issueParts('a #1 b', linking), [{ text: 'a ' }, { text: '#1', url: 'https://example.com/1' }, { text: ' b' }]);
  assert.deepEqual(issueParts('plain', null), [{ text: 'plain' }]);
  assert.deepEqual(issueParts('ab', { regex: 'x*', url: 'u' }), [{ text: 'ab' }]);
});

test('a new pull request needs a provider and a remote', () => {
  const remotes = [{ name: 'origin', url: 'https://example.com/me/app.git' }];
  assert.equal(pullRequestUrl({ provider: null, remotes, defaultBranch: 'main', branch: 'x' }), null);
  assert.equal(pullRequestUrl({ provider: { kind: 'github' }, remotes: [], defaultBranch: 'main', branch: 'x' }), null);
  assert.equal(pullRequestUrl({ provider: { kind: 'github' }, remotes: undefined, defaultBranch: 'main', branch: 'x' }), null);
  assert.equal(pullRequestUrl({ provider: { kind: 'github' }, remotes, defaultBranch: undefined, branch: 'x' }), 'https://github.com/me/app/compare/main...x?expand=1');
});

test('Mercurial has its own words and no locks', () => {
  assert.equal(hgWorded('Cherry Pick…'), 'Graft…');
  assert.equal(hgWorded('Create Branch from Stash…'), 'Create Branch from Shelve…');
  assert.equal(HG_NO_FILTERS.has('locked'), true);
  assert.deepEqual(
    wtCreateWords(true).modes.map(([id]) => id),
    ['new', 'existing', 'detached'],
  );
  assert.equal(wtCreateWords(false).name, 'Branch name');
});

test('what is said of a commit', () => {
  assert.equal(commitErrorText(''), 'Git could not commit.');
  assert.equal(commitErrorText('git-graph: "commitStaged" was cancelled'), 'The commit was cancelled.');
  assert.equal(commitErrorText('git-graph: "commitStaged" timed out'), 'The commit took too long and was stopped: a hook may be stuck.');
  assert.equal(commitDoneText({ hash: 'abcdef123456', branch: 'main' }, '\n fix \n'), 'Committed abcdef12 to main: fix');
  assert.equal(commitDoneText({}, 'x'.repeat(80)), `Committed  (detached HEAD): ${'x'.repeat(71)}…`);
  assert.equal(commitDoneText({}, ''), 'Committed  (detached HEAD): ');
});
