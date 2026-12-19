// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/repo-forges.ts: the services a project's repositories are on, from the remotes of real repositories. glab is
// asked only about a host whose name does not say, and its word is kept for a while.
const srcPaths = require('../testing/paths');
const { test, before, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const glab = require(srcPaths.file('src/main/gitlab/glab'));
const { projectForges } = require(srcPaths.file('src/main/repo-forges'));

let root;
before(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-forges-')); });
after(() => { glab.init({}); fs.rmSync(root, { recursive: true, force: true }); });

// eslint-disable-next-line sonarjs/no-os-command-from-path -- the tests run the git on PATH, in a temporary repository
const git = (...args) => execFileSync('git', args);

function repo(name, remotes) {
  const dir = path.join(root, name);
  git('init', '-q', dir);
  for (const [remote, url] of Object.entries(remotes)) git('-C', dir, 'remote', 'add', remote, url);
  return dir;
}

/** glab signed in to `hosts`, counting how often it is asked. */
function glabOn(...hosts) {
  const asked = { times: 0 };
  const list = hosts.map(host => ({ host, state: 'success', token_source: 'keyring' }));
  glab.init({ runGlab: async () => { asked.times++; return { stdout: JSON.stringify({ hosts: list }), stderr: '', code: 0 }; } });
  return asked;
}

const forges = async (dir, options) => {
  const { repositories: [{ path: shown, ...rest }] } = await projectForges([dir], options);
  assert.equal(shown, dir);
  return rest;
};

test('GitHub, GitLab, both or neither, by the names of the remotes\' hosts, without asking glab', async () => {
  const asked = glabOn('gitlab.com');
  const dirs = [
    repo('hub', { origin: 'git@github.com:acme/app.git' }),
    repo('lab', { origin: 'https://gitlab.com/acme/tools/app.git' }),
    repo('own-lab', { origin: 'ssh://git@gitlab.example.com:2222/acme/app.git' }),
    repo('mirror', { origin: 'git@github.com:acme/app.git', mirror: 'git@gitlab.com:acme/app.git' }),
    repo('local', {}),
    repo('on-disk', { origin: '/srv/git/app.git' }),
    repo('odd', { origin: 'https://github.com/acme/group/app.git' }),
  ];
  const { ok, repositories } = await projectForges(dirs);
  assert.equal(ok, true);
  assert.deepEqual(repositories.map(({ path: dir, github, gitlab, otherHosts }) => [path.basename(dir), github, gitlab, otherHosts]), [
    ['hub', true, false, []], ['lab', false, true, []], ['own-lab', false, true, []], ['mirror', true, true, []],
    ['local', false, false, []], ['on-disk', false, false, []], ['odd', false, false, []],
  ]);
  assert.equal(asked.times, 0);
});

test('a host whose name does not say is GitLab\'s when glab is signed in to it, and its word is kept for five minutes', async () => {
  mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  try {
    const own = repo('own', { origin: 'git@git.example.com:team/app.git', backup: 'https://git.example.com/team/app.git' });
    const mixed = repo('mixed', { origin: 'git@github.com:acme/app.git', bucket: 'git@bitbucket.org:acme/app.git' });
    const signedOut = glabOn();
    assert.deepEqual(await forges(own, { fresh: true }), { github: false, gitlab: false, otherHosts: ['git.example.com'] });
    assert.equal(signedOut.times, 1);

    const asked = glabOn('git.example.com');
    assert.equal((await forges(own)).gitlab, false, 'what glab said before still holds');
    assert.equal(asked.times, 0);
    assert.deepEqual(await forges(own, { fresh: true }), { github: false, gitlab: true, otherHosts: [] });
    assert.deepEqual(await forges(mixed), { github: true, gitlab: false, otherHosts: ['bitbucket.org'] });
    assert.equal(asked.times, 1);
    mock.timers.setTime(1_000_000 + 5 * 60_000);
    assert.equal((await forges(own)).gitlab, true);
    assert.equal(asked.times, 2, 'asked again once five minutes have gone by');
  } finally {
    mock.timers.reset();
  }
});

test('without glab the host is told as one the app does not know', async () => {
  glab.init({ runGlab: async () => { throw Object.assign(new Error('no glab'), { code: 'glab-missing' }); } });
  const dir = repo('no-glab', { origin: 'git@code.example.org:team/app.git' });
  assert.deepEqual(await forges(dir, { fresh: true }), { github: false, gitlab: false, otherHosts: ['code.example.org'] });
});
