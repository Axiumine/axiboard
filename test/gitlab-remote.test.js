// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/remote.ts: which GitLab project a folder is, from its remotes: the URL forms, groups of any depth,
// which hosts count as GitLab, and the remote chosen when there are several.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

const remote = require(srcPaths.file('src/main/gitlab/remote'));
after(() => remote.init({}));

test('an https, ssh or scp-like URL is a host and a project path, with no user, password or token in it', () => {
  const at = (url) => remote.parseGitLabRemote(url);
  assert.deepEqual(at('https://gitlab.com/acme/widgets.git'), { host: 'gitlab.com', path: 'acme/widgets' });
  assert.deepEqual(at(`https://${['oauth2', 'not-a-token'].join(':')}@gitlab.com/acme/widgets`), { host: 'gitlab.com', path: 'acme/widgets' });
  assert.deepEqual(at('git@gitlab.com:acme/widgets.git'), { host: 'gitlab.com', path: 'acme/widgets' });
  assert.deepEqual(at('ssh://git@gitlab.example.com:2222/acme/widgets.git'), { host: 'gitlab.example.com', path: 'acme/widgets' });
  assert.deepEqual(at('git://Git.Example.COM/acme/widgets/'), { host: 'git.example.com', path: 'acme/widgets' });
  assert.deepEqual(at('  https://gitlab.com/acme/widgets.git  '), { host: 'gitlab.com', path: 'acme/widgets' });
});

test('groups go as deep as GitLab lets them, and a name with a percent code is read as it is', () => {
  assert.deepEqual(remote.parseGitLabRemote('git@gitlab.com:a/b/c/d/project.git'), { host: 'gitlab.com', path: 'a/b/c/d/project' });
  assert.deepEqual(remote.parseGitLabRemote('https://gitlab.com/a/b%2Dc/project'), { host: 'gitlab.com', path: 'a/b-c/project' });
  assert.equal(remote.parseGitLabRemote('https://gitlab.com/a/b%ZZ/project'), null, 'a code that cannot be read stays as it is, and is not a plain name');
});

test('the port of an https URL stays in the host, the port of an ssh one goes', () => {
  assert.equal(remote.parseGitLabRemote('https://git.example.com:8443/team/app.git').host, 'git.example.com:8443');
  assert.equal(remote.parseGitLabRemote('http://git.example.com:8080/team/app.git').host, 'git.example.com:8080');
  assert.equal(remote.parseGitLabRemote('ssh://git@git.example.com:2222/team/app.git').host, 'git.example.com');
});

test('gitlab.com over ssh on 443, and the alias of a second account, are gitlab.com', () => {
  assert.equal(remote.parseGitLabRemote('ssh://git@altssh.gitlab.com:443/acme/widgets.git').host, 'gitlab.com');
  assert.equal(remote.parseGitLabRemote('git@gitlab.com-work:acme/widgets.git').host, 'gitlab.com');
  assert.equal(remote.parseGitLabRemote('git@gitlab.example.com:acme/widgets.git').host, 'gitlab.example.com');
});

test('a local path, a bare name, a group without a project and a path that climbs are not projects', () => {
  for (const url of [
    null,
    undefined,
    '',
    42,
    '/srv/git/widgets.git',
    '../widgets',
    'widgets',
    'C:\\work\\widgets',
    'file:///srv/git/widgets.git',
    'https://gitlab.com/acme',
    'https://gitlab.com/',
    'git@gitlab.com:acme',
    'git@gitlab.com:~user/widgets.git',
    'git@gitlab.com:acme/../widgets.git',
    'https://gitlab.com/acme/wid gets',
    'host/with/slash:acme/widgets',
    'ssh://',
    'https://',
    'x:acme/widgets',
    'git@gitlab.com:/acme/widgets.git',
  ]) {
    assert.equal(remote.parseGitLabRemote(url), null, String(url));
  }
});

test('gitlab.com and hosts with gitlab as a word of their name look like GitLab; other hosts only when trusted', () => {
  for (const host of ['gitlab.com', 'gitlab.example.com', 'code-gitlab.example.net', 'my.gitlab', 'gitlab-ce.corp.example']) assert.equal(remote.looksLikeGitLab(host), true, host);
  for (const host of ['github.com', 'git.example.com', 'notgitlabs.example.com', 'gitlabs.example.com', '', null, undefined]) assert.equal(remote.looksLikeGitLab(host), false, String(host));
  assert.equal(remote.isGitLabHost('git.example.com'), false);
  assert.equal(remote.isGitLabHost('git.example.com', new Set(['git.example.com'])), true);
  assert.equal(remote.isGitLabHost('gitlab.com', new Set()), true);
});

function fakeGit(remotes, config = []) {
  return { remoteList: async () => remotes, configListIncludes: async () => config };
}
const ORIGIN = { name: 'origin', url: 'git@gitlab.com:acme/widgets.git' };
const UPSTREAM = { name: 'upstream', url: 'https://gitlab.com/widget-org/sub/widgets.git' };
const GITHUB = { name: 'github', url: 'git@github.com:acme/widgets.git' };

test("the project is origin's when it is on GitLab, with every GitLab remote listed and the others left out", async () => {
  remote.init({ git: fakeGit([GITHUB, UPSTREAM, ORIGIN]) });
  assert.deepEqual(await remote.resolveProject('/code/widgets'), {
    target: {
      remote: 'origin',
      host: 'gitlab.com',
      path: 'acme/widgets',
      remotes: [
        { name: 'upstream', host: 'gitlab.com', slug: 'widget-org/sub/widgets' },
        { name: 'origin', host: 'gitlab.com', slug: 'acme/widgets' },
      ],
    },
  });
});

test('without an origin the choice is upstream, then the first GitLab remote, and a named remote beats them all', async () => {
  remote.init({ git: fakeGit([{ name: 'mirror', url: 'git@gitlab.com:m/mirror.git' }, UPSTREAM]) });
  assert.equal((await remote.resolveProject('/code/w')).target.remote, 'upstream');
  remote.init({
    git: fakeGit([
      { name: 'mirror', url: 'git@gitlab.com:m/mirror.git' },
      { name: 'second', url: 'git@gitlab.com:m/second.git' },
    ]),
  });
  assert.equal((await remote.resolveProject('/code/w')).target.remote, 'mirror');
  remote.init({ git: fakeGit([ORIGIN, UPSTREAM]) });
  assert.equal((await remote.resolveProject('/code/w', { remoteName: 'upstream' })).target.path, 'widget-org/sub/widgets');
  assert.equal((await remote.resolveProject('/code/w', { remoteName: 'nope' })).target.remote, 'origin', 'a name that is not a GitLab remote is ignored');
});

test('the remote glab marked as the base comes first, with the project it names when it names one', async () => {
  const marked = (key, value) => [{ key, value }];
  remote.init({ git: fakeGit([ORIGIN, UPSTREAM], marked('remote.upstream.glab-resolved', 'base')) });
  assert.equal((await remote.resolveProject('/code/w')).target.remote, 'upstream');
  remote.init({ git: fakeGit([ORIGIN, UPSTREAM], marked('remote.origin.glab-resolved', 'base:other/team/app')) });
  const other = (await remote.resolveProject('/code/w')).target;
  assert.deepEqual([other.remote, other.path], ['origin', 'other/team/app']);
  for (const value of ['', 'head', 'base:', 'base:../x', 'base:one']) {
    remote.init({ git: fakeGit([ORIGIN, UPSTREAM], marked('remote.upstream.glab-resolved', value)) });
    assert.equal((await remote.resolveProject('/code/w')).target.remote, 'origin', value);
  }
  remote.init({ git: fakeGit([ORIGIN, UPSTREAM], [...marked('remote.nowhere.glab-resolved', 'base'), ...marked('user.name', 'base'), ...marked('remote.upstream.glab-resolved', 'base')]) });
  assert.equal((await remote.resolveProject('/code/w')).target.remote, 'upstream', 'other keys and remotes that are not there are passed over');
});

test('a config that cannot be read changes nothing, and a remote on another host needs the host to be trusted', async () => {
  remote.init({
    git: {
      remoteList: async () => [ORIGIN],
      configListIncludes: async () => {
        throw new Error('no config');
      },
    },
  });
  assert.equal((await remote.resolveProject('/code/w')).target.remote, 'origin');
  const own = { name: 'origin', url: 'git@git.example.com:team/app.git' };
  remote.init({ git: fakeGit([own]) });
  assert.deepEqual(await remote.resolveProject('/code/w'), { failure: { error: 'This repository has no GitLab remote.', code: 'no-remote', otherHosts: ['git.example.com'] } });
  const trusted = await remote.resolveProject('/code/w', { trusted: new Set(['git.example.com']) });
  assert.deepEqual([trusted.target.host, trusted.target.path], ['git.example.com', 'team/app']);
});

test('a folder that git cannot read, or that has no remote at all, is a failure and not a throw', async () => {
  remote.init({
    git: {
      remoteList: async () => {
        throw new Error('not a git repository');
      },
      configListIncludes: async () => [],
    },
  });
  assert.deepEqual(await remote.resolveProject('/code/w'), { failure: { error: 'not a git repository', code: 'git-failed' } });
  remote.init({
    git: {
      remoteList: async () => {
        throw Object.assign(Object.create(null), { toString: () => 'plain' });
      },
      configListIncludes: async () => [],
    },
  });
  assert.deepEqual(await remote.resolveProject('/code/w'), { failure: { error: 'plain', code: 'git-failed' } });
  remote.init({ git: fakeGit([]) });
  assert.equal((await remote.resolveProject('/code/w')).failure.code, 'no-remote');
});

test('with nothing set up, the real git of the app is the one asked', async () => {
  remote.init({});
  const result = await remote.resolveProject('/this/folder/does/not/exist/at/all');
  assert.equal(typeof (result.failure || result.target), 'object');
});
