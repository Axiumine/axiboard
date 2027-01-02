// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pages a branch of the Git Graph leads to: its issue, and a new pull request of it.
const test = require('node:test');
const assert = require('node:assert/strict');
const { isIssueRegex, issueParts, issueUrl, issueUrlOf, newPullRequestUrl, pullRequestUrl, PROVIDERS, remoteInfo } = require('../shared/src/git-forge-links.ts');

const LINKING = { regex: '#?(\\d+)-(\\w+)', url: 'https://example.com/$2/$1$3' };
const REMOTES = [
  { name: 'origin', url: 'git@github.com:acme/shop.git' },
  { name: 'fork', url: 'https://github.com/ann/shop' },
];

test('an issue is named by what the pattern takes of the branch', () => {
  assert.equal(issueUrl(LINKING, 'feat/12-cart'), 'https://example.com/cart/12');
  for (const none of [
    [LINKING, 'main'],
    [LINKING, ''],
    [null, '12-a'],
    [{ url: 'x' }, '12-a'],
    [{ regex: '(', url: 'x' }, '12-a'],
    [{ regex: '1' }, '1'],
  ])
    assert.equal(issueUrl(...none), null);
});

test('a match fills the Issue URL, an unmatched group with nothing', () => {
  assert.equal(issueUrlOf('$1-$2', /a(1)?(b)?/.exec('a1')), '1-');
});

test('an Issue Regex is taken when it compiles, and none is', () => {
  assert.equal(isIssueRegex(''), true);
  assert.equal(isIssueRegex('#(\\d+)'), true);
  assert.equal(isIssueRegex('('), false);
});

test('a subject is cut at each issue it names', () => {
  const linking = { regex: '#(\\d+)', url: 'https://example.com/issues/$1' };
  assert.deepEqual(issueParts('Fix #1 now', linking), [{ text: 'Fix ' }, { text: '#1', url: 'https://example.com/issues/1' }, { text: ' now' }]);
  assert.deepEqual(issueParts('Fix #1', null), [{ text: 'Fix #1' }]);
  assert.deepEqual(issueParts('ab', { regex: 'x*', url: 'https://example.com' }), [{ text: 'ab' }]);
});

test('the repository a remote is of', () => {
  assert.deepEqual(remoteInfo('ssh://git@host.example:22/group/sub/shop.git'), { host: 'host.example', owner: 'group/sub', repo: 'shop' });
  assert.deepEqual(remoteInfo('git@host:/'), { host: 'host', owner: '', repo: '' });
  for (const none of ['', null, 'not a url']) assert.equal(remoteInfo(none), null);
});

test('a new pull request opens on the repository it goes to, from the remote the settings or the branch say', () => {
  const from = (provider) => ({ provider, remotes: REMOTES, defaultBranch: 'develop' });
  assert.equal(pullRequestUrl(from({ kind: 'github' }), 'feat/a b'), 'https://github.com/acme/shop/compare/develop...feat%2Fa%20b?expand=1');
  assert.equal(pullRequestUrl(from({ kind: 'github', destBranch: 'main' }), 'x', 'fork'), 'https://github.com/ann/shop/compare/main...x?expand=1');
  assert.match(pullRequestUrl(from({ kind: 'gitlab', sourceRemote: 'fork', destRemote: 'origin' }), 'x'), /^https:\/\/gitlab\.com\/acme\/shop\/-\/merge_requests\/new\?.*=x&.*=develop$/);
  assert.equal(pullRequestUrl({ provider: { kind: 'bitbucket', sourceRemote: 'gone' }, remotes: REMOTES }, 'x'), 'https://bitbucket.org/acme/shop/pull-requests/new?source=x&dest=main');
  assert.equal(pullRequestUrl(from({ kind: 'custom', templateUrl: 'https://pr.example/$1/$2/$3/$4/$5/$6/$7/$8', destRemote: 'fork' }), 'x'), 'https://pr.example/origin/acme/shop/x/fork/ann/shop/develop');
  for (const none of [{}, { provider: { kind: 'github' } }, { provider: { kind: 'github' }, remotes: [] }, { remotes: REMOTES }]) assert.equal(pullRequestUrl(none, 'x'), null);
  assert.equal(newPullRequestUrl(null, {}), null);
  assert.equal(newPullRequestUrl({ kind: 'custom' }, {}), null);
  assert.equal(newPullRequestUrl({ kind: 'other' }, {}), null);
  assert.match(newPullRequestUrl({ kind: 'github' }, {}), /undefined/);
});

test('the services offered, and a custom address with nothing for a side that is not known', () => {
  assert.deepEqual(
    PROVIDERS.map(({ value }) => value),
    ['github', 'gitlab', 'bitbucket', 'custom'],
  );
  assert.equal(newPullRequestUrl({ kind: 'custom', templateUrl: 'https://pr.example/$1/$2/$3/$4/$5/$6/$7/$8' }, {}), 'https://pr.example////////');
});
