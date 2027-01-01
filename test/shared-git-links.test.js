// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { describe, it } = require('node:test');
const { expect } = require('@playwright/test');
const { buildIssueUrl, buildPullRequestUrl, isIssueRegex, issueParts, issueUrlOf, parseRemoteUrl, pullRequestUrl } = require('../shared/src/git-links.ts');

const LINKING = { regex: '#(\\d+)', url: 'https://example.com/issues/$1' };

describe('the Issue Linking', () => {
  it('fills the groups of a match, an unmatched one with nothing', () => {
    expect(issueUrlOf('$1-$2', /a(1)?(b)?/.exec('a1'))).toBe('1-');
  });

  it('takes a regex that compiles, and none', () => {
    expect(isIssueRegex('')).toBe(true);
    expect(isIssueRegex('#(\\d+)')).toBe(true);
    expect(isIssueRegex('(')).toBe(false);
  });

  it('finds the issue a text names', () => {
    expect(buildIssueUrl(LINKING, 'fix/#12-login')).toBe('https://example.com/issues/12');
    expect(buildIssueUrl(LINKING, 'main')).toBeNull();
    expect(buildIssueUrl(LINKING, '')).toBeNull();
    for (const linking of [null, { url: LINKING.url }, { regex: LINKING.regex }, { regex: '(', url: LINKING.url }]) expect(buildIssueUrl(linking, '#12')).toBeNull();
  });

  it('cuts a subject at each issue it names', () => {
    expect(issueParts('Fix #1 now', LINKING)).toEqual([{ text: 'Fix ' }, { text: '#1', url: 'https://example.com/issues/1' }, { text: ' now' }]);
    expect(issueParts('Fix #1', null)).toEqual([{ text: 'Fix #1' }]);
    expect(issueParts('ab', { regex: 'x*', url: 'https://example.com' })).toEqual([{ text: 'ab' }]);
  });
});

describe('the Pull Request Creation', () => {
  const remotes = [
    { name: 'origin', url: 'git@example.com:team/app.git' },
    { name: 'fork', url: 'https://example.com/ann/app' },
  ];
  const custom = { kind: 'custom', templateUrl: 'https://example.com/new?a=$1/$2/$3:$4&b=$5/$6/$7:$8' };

  it("reads a remote's address", () => {
    expect(parseRemoteUrl('ssh://git@example.com:22/group/team/app.git')).toEqual({ host: 'example.com', owner: 'group/team', repo: 'app' });
    expect(parseRemoteUrl('git@example.com:team/app')).toEqual({ host: 'example.com', owner: 'team', repo: 'app' });
    expect(parseRemoteUrl('https://example.com//')).toEqual({ host: 'example.com', owner: '', repo: '' });
    expect(parseRemoteUrl('/srv/app')).toBeNull();
    expect(parseRemoteUrl(undefined)).toBeNull();
  });

  it('has the page of each host it knows', () => {
    const info = { sourceRemoteUrl: remotes[0].url, sourceBranch: 'topic', destBranch: 'main' };
    expect(buildPullRequestUrl({ kind: 'github' }, info)).toBe('https://github.com/team/app/compare/main...topic?expand=1');
    expect(buildPullRequestUrl({ kind: 'gitlab' }, info)).toContain('https://gitlab.com/team/app/-/merge_requests/new?');
    expect(buildPullRequestUrl({ kind: 'bitbucket' }, { destRemoteUrl: remotes[1].url })).toBe('https://bitbucket.org/ann/app/pull-requests/new?source=undefined&dest=undefined');
    for (const provider of [null, { kind: 'custom' }, { kind: 'other' }]) expect(buildPullRequestUrl(provider, info)).toBeNull();
  });

  it('puts the two sides in a custom address, nothing for what is not known', () => {
    expect(buildPullRequestUrl(custom, {})).toBe('https://example.com/new?a=//:&b=//:');
    expect(pullRequestUrl({ provider: custom, remotes, defaultBranch: 'dev', branch: 'topic' })).toBe('https://example.com/new?a=origin/team/app:topic&b=origin/team/app:dev');
  });

  it("takes the provider's remotes and branch, then the branch's remote, then the first", () => {
    const provider = { ...custom, sourceRemote: 'fork', destRemote: 'origin', destBranch: 'release' };
    expect(pullRequestUrl({ provider, remotes, defaultBranch: 'dev', branch: 'topic' })).toBe('https://example.com/new?a=fork/ann/app:topic&b=origin/team/app:release');
    expect(pullRequestUrl({ provider: custom, remotes, defaultBranch: undefined, branch: 'topic', remoteName: 'fork' })).toBe('https://example.com/new?a=fork/ann/app:topic&b=fork/ann/app:main');
    expect(pullRequestUrl({ provider: { ...custom, sourceRemote: 'gone' }, remotes, defaultBranch: 'dev', branch: 'topic' })).toContain('a=origin/team/app:topic');
  });

  it('has no page without a provider or a remote', () => {
    const asked = { provider: custom, remotes, defaultBranch: 'main', branch: 'topic' };
    for (const without of [{ provider: null }, { remotes: null }, { remotes: [] }]) expect(pullRequestUrl({ ...asked, ...without })).toBeNull();
  });
});
