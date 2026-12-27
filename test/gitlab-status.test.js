// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/hosts.ts and status.ts: the hosts glab is set up for (read from `glab auth status`, as glab 1.140
// prints it) and what the tab knows of a folder before it shows GitLab: glab missing, no project, signed out, ready.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

const glab = require(srcPaths.file('src/main/gitlab/glab'));
const remote = require(srcPaths.file('src/main/gitlab/remote'));
const hosts = require(srcPaths.file('src/main/gitlab/hosts'));
const status = require(srcPaths.file('src/main/gitlab/status'));
after(() => {
  glab.init({});
  remote.init({});
});

const host = (name, extra = {}) => ({ host: name, state: 'success', token_source: 'keyring', git_protocol: 'ssh', ...extra });
const statusJson = (...list) => JSON.stringify({ hosts: list });
const answers = (stdout, extra = {}) => ({ stdout, stderr: '', code: 0, ...extra });

function fakeGlab(answer) {
  const calls = [];
  glab.init({
    runGlab: async (args, opts) => {
      calls.push({ args, opts });
      return answer(args);
    },
  });
  return calls;
}
function fakeGit(remotes, config = []) {
  remote.init({ git: { remoteList: async () => remotes, configListIncludes: async () => config } });
}
const ORIGIN = (url) => [{ name: 'origin', url }];

test('the hosts glab knows are read with `auth status --all` as JSON, whatever the exit code', async () => {
  const calls = fakeGlab(() => answers(statusJson(host('GitLab.com'), host('git.example.com', { state: 'error', error: 'GET https://git.example.com/api/v4/user: 401' }), { host: 'none.example.com', state: 'error', token_source: 'none' }), { code: 1 }));
  const result = await hosts.glabHosts();
  assert.deepEqual(calls[0].args, ['auth', 'status', '--all', '--output', 'json']);
  assert.deepEqual(result.hosts, [
    { host: 'gitlab.com', signedIn: true, tokenSource: 'keyring', error: null },
    { host: 'git.example.com', signedIn: false, tokenSource: 'keyring', error: 'GET https://git.example.com/api/v4/user: 401' },
    { host: 'none.example.com', signedIn: false, tokenSource: null, error: null },
  ]);
  assert.equal(result.glab, null);
  assert.deepEqual([...hosts.knownHosts(result.hosts)], ['gitlab.com', 'git.example.com']);
});

test('an entry without a name is passed over, and a state of error is not a login that works', async () => {
  fakeGlab(() => answers(statusJson({ state: 'success' }, { host: 5 }, host('a.example.com', { state: 'error' }), host('b.example.com', { token_source: 7, error: '' }))));
  const result = await hosts.glabHosts();
  assert.deepEqual(
    result.hosts.map((h) => [h.host, h.signedIn, h.tokenSource]),
    [
      ['a.example.com', false, 'keyring'],
      ['b.example.com', false, null],
    ],
  );
});

test('glab missing, an answer that is no list and glab failing each say so', async () => {
  fakeGlab(() => {
    throw Object.assign(new Error('x'), { code: 'glab-missing' });
  });
  assert.equal((await hosts.glabHosts()).code, 'glab-missing');
  fakeGlab(() => answers('not json'));
  assert.deepEqual(await hosts.glabHosts(), { error: 'glab gave its hosts in a form the app cannot read.', code: 'glab-failed' });
  fakeGlab(() => answers('{"hosts":"none"}'));
  assert.equal((await hosts.glabHosts()).code, 'glab-failed');
  fakeGlab(() => answers('', { stderr: 'glab: 500 Server Error (HTTP 500)', code: 1 }));
  assert.equal((await hosts.glabHosts()).code, 'glab-failed');
  const located = { path: '/app/resources/bin/glab', source: 'bundled' };
  fakeGlab(() => answers(statusJson(host('gitlab.com')), { glab: located }));
  assert.deepEqual((await hosts.glabHosts()).glab, located);
});

test('a folder on a host glab is signed in to is ready, whatever the host is called', async () => {
  fakeGlab(() => answers(statusJson(host('gitlab.com'), host('git.example.com'))));
  fakeGit(ORIGIN('git@git.example.com:team/sub/app.git'));
  const result = await status.projectStatus('/code/app');
  assert.equal(result.state, 'ready');
  assert.deepEqual([result.target.host, result.target.path, result.target.remote], ['git.example.com', 'team/sub/app', 'origin']);
  assert.equal(result.hosts.length, 2);
});

test('a project on a host that glab is not signed in to asks to sign in, naming a bundled glab in full', async () => {
  fakeGlab(() => answers(statusJson(host('gitlab.com', { state: 'error', token_source: 'none', error: '401' }))));
  fakeGit(ORIGIN('git@gitlab.com:acme/widgets.git'));
  const own = await status.projectStatus('/code/w');
  assert.equal(own.state, 'signed-out');
  assert.equal(own.error, 'Sign in to gitlab.com: in a terminal, run glab auth login, then try again.');
  fakeGlab(() => answers(statusJson(), { glab: { path: '/app/bin/glab', source: 'bundled' } }));
  fakeGit(ORIGIN('https://gitlab.example.com/acme/widgets.git'));
  const bundled = await status.projectStatus('/code/w');
  assert.equal(bundled.error, 'Sign in to gitlab.example.com: in a terminal, run "/app/bin/glab" auth login --hostname gitlab.example.com, then try again.');
  fakeGlab(() => answers(statusJson(), { glab: { path: '/usr/bin/glab', source: 'installed' } }));
  assert.match((await status.projectStatus('/code/w')).error, /run glab auth login --hostname gitlab\.example\.com, then/);
});

test('a host that holds a token but cannot be reached is a failure, not a request to sign in; a rejected token still is one', async () => {
  fakeGit(ORIGIN('https://git.example.com/acme/widgets.git'));
  const x509 = 'Get "https://git.example.com/api/v4/user": tls: failed to verify certificate: x509: certificate signed by unknown authority';
  fakeGlab(() => answers(statusJson(host('git.example.com', { state: 'error', token_source: 'config_file', error: x509 }))));
  const untrusted = await status.projectStatus('/code/w');
  assert.equal(untrusted.state, 'failed');
  assert.equal(untrusted.code, 'network');
  assert.match(untrusted.error, /^GitLab could not be reached: .*x509/);
  assert.match(untrusted.error, /does not trust the certificate of that host/);
  const down = 'Get "https://git.example.com/api/v4/user": dial tcp 10.0.0.1:443: connect: connection refused';
  fakeGlab(() => answers(statusJson(host('git.example.com', { state: 'error', token_source: 'config_file', error: down }))));
  const unreachable = await status.projectStatus('/code/w');
  assert.equal(unreachable.state, 'failed');
  assert.doesNotMatch(unreachable.error, /certificate/);
  assert.match(unreachable.error, /connection refused\.$/);
  // What glab said may end with a full stop of its own: it is not given a second one.
  fakeGlab(() => answers(statusJson(host('git.example.com', { state: 'error', token_source: 'config_file', error: `${down}.` }))));
  assert.match((await status.projectStatus('/code/w')).error, /connection refused\.$/);
  fakeGlab(() => answers(statusJson(host('git.example.com', { state: 'error', token_source: 'config_file', error: 'GET https://git.example.com/api/v4/user: 401 {message: 401 Unauthorized}' }))));
  assert.equal((await status.projectStatus('/code/w')).state, 'signed-out');
});

test("a folder whose remotes are not GitLab's says which other hosts they are on, so a self-managed one can be signed in to", async () => {
  fakeGlab(() => answers(statusJson(host('gitlab.com'))));
  fakeGit([
    { name: 'origin', url: 'git@git.example.com:team/app.git' },
    { name: 'gh', url: 'git@github.com:team/app.git' },
    { name: 'local', url: '/srv/git/app.git' },
  ]);
  const result = await status.projectStatus('/code/app');
  assert.equal(result.state, 'no-project');
  assert.deepEqual(result.otherHosts, ['git.example.com']);
  assert.equal(result.error, 'This repository has no GitLab remote.');
  fakeGit(ORIGIN('git@ghe.example.ghe.com:team/app.git'));
  assert.deepEqual((await status.projectStatus('/code/app')).otherHosts, []);
});

test('glab missing stops the tab with that reason; glab unable to list its hosts does not', async () => {
  fakeGlab(() => {
    throw Object.assign(new Error('x'), { code: 'glab-missing' });
  });
  fakeGit(ORIGIN('git@gitlab.com:acme/widgets.git'));
  assert.deepEqual(await status.projectStatus('/code/w'), { state: 'glab-missing', error: glab.GLAB_MISSING });
  fakeGlab(() => answers('not json'));
  const unlisted = await status.projectStatus('/code/w');
  assert.equal(unlisted.state, 'signed-out');
  assert.deepEqual(unlisted.hosts, []);
});

test('a glab that says nothing, or without a network, never looks like a missing login or a folder without a project', async () => {
  const failing = (stderr) => fakeGlab(() => answers('', { stderr, code: 1 }));
  const down = 'dial tcp: lookup gitlab.com: no such host';
  fakeGit(ORIGIN('git@gitlab.com:acme/widgets.git'));
  for (const [stderr, code] of [
    ['glab did not answer within 30 seconds', 'glab-failed'],
    [down, 'network'],
  ]) {
    failing(stderr);
    const { state, code: said } = await status.projectStatus('/code/w');
    assert.deepEqual([state, said], ['failed', code], stderr);
  }
  // On a host that only glab can tell to be GitLab's, its failure is the reason.
  fakeGit(ORIGIN('git@code.example.com:team/app.git'));
  failing('glab: 500 Server Error (HTTP 500)');
  const unknown = await status.projectStatus('/code/app');
  assert.deepEqual([unknown.state, unknown.code], ['failed', 'glab-failed']);
  // That nobody is signed in anywhere is an answer: the user can sign in to that host.
  failing('To get started with GitLab CLI, please run: glab auth login');
  const signedOut = await status.projectStatus('/code/app');
  assert.deepEqual([signedOut.state, signedOut.otherHosts, signedOut.hosts], ['no-project', ['code.example.com'], []]);
});

test('the hosts are asked once for all who want them together, but after a login a new question is made', async () => {
  const finish = [];
  glab.init({
    runGlab: () =>
      new Promise((resolve) => {
        finish.push(() => resolve(answers(statusJson(host(`h${finish.length}.example.com`)))));
      }),
  });
  const both = [hosts.glabHosts(), hosts.glabHosts()];
  const fresh = hosts.glabHosts({ fresh: true });
  assert.equal(finish.length, 2);
  for (const answer of finish) answer();
  assert.equal(await both[0], await both[1]);
  assert.notEqual(await fresh, await both[0]);
});

test("a folder git cannot read is a failure with git's reason, and a named remote picks the project", async () => {
  fakeGlab(() => answers(statusJson(host('gitlab.com'))));
  remote.init({
    git: {
      remoteList: async () => {
        throw new Error('not a git repository');
      },
      configListIncludes: async () => [],
    },
  });
  assert.deepEqual(await status.projectStatus('/code/w'), { state: 'failed', error: 'not a git repository', code: 'git-failed' });
  fakeGit([
    { name: 'origin', url: 'git@gitlab.com:a/one.git' },
    { name: 'up', url: 'git@gitlab.com:b/two.git' },
  ]);
  assert.equal((await status.projectStatus('/code/w', 'up')).target.path, 'b/two');
});
