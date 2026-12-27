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
const { glabWord, lastGlabWord, projectForges } = require(srcPaths.file('src/main/repo-forges'));

let root;
before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-forges-'));
});
after(() => {
  glab.init({});
  fs.rmSync(root, { recursive: true, force: true });
});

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
  const list = hosts.map((host) => ({ host, state: 'success', token_source: 'keyring' }));
  glab.init({
    runGlab: async () => {
      asked.times++;
      return { stdout: JSON.stringify({ hosts: list }), stderr: '', code: 0 };
    },
  });
  return asked;
}

const forges = async (dir, options) => {
  const {
    repositories: [{ path: shown, ...rest }],
  } = await projectForges([dir], options);
  assert.equal(shown, dir);
  return rest;
};

test("GitHub, GitLab, both or neither, by the names of the remotes' hosts, without asking glab", async () => {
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
  assert.deepEqual(
    repositories.map(({ path: dir, github, gitlab, otherHosts }) => [path.basename(dir), github, gitlab, otherHosts]),
    [
      ['hub', true, false, []],
      ['lab', false, true, []],
      ['own-lab', false, true, []],
      ['mirror', true, true, []],
      ['local', false, false, []],
      ['on-disk', false, false, []],
      ['odd', false, false, []],
    ],
  );
  assert.equal(asked.times, 0);
});

test("a host whose name does not say is GitLab's when glab is signed in to it, and its word is kept for five minutes", async () => {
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
  glab.init({
    runGlab: async () => {
      throw Object.assign(new Error('no glab'), { code: 'glab-missing' });
    },
  });
  const dir = repo('no-glab', { origin: 'git@code.example.org:team/app.git' });
  assert.deepEqual(await forges(dir, { fresh: true }), { github: false, gitlab: false, otherHosts: ['code.example.org'] });
});

/** A glab that answers when it is told to; `finish` has one for each time it was asked. */
function slowGlab() {
  const finish = [];
  const listed = (hosts, out = []) => ({ code: 0, stderr: '', stdout: JSON.stringify({ hosts: [...hosts.map((host) => ({ host, state: 'success', token_source: 'keyring' })), ...out.map((host) => ({ host, state: 'error' }))] }) });
  glab.init({
    runGlab: () =>
      new Promise((resolve) => {
        finish.push((hosts, out) => {
          resolve(hosts ? listed(hosts, out) : { code: 1, stdout: '', stderr: 'glab did not answer within 30 seconds' });
        });
      }),
  });
  return finish;
}
const settle = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

test('a glab that says nothing does not take back what it said, and is asked again after a minute', async () => {
  mock.timers.enable({ apis: ['Date'], now: 50_000_000 });
  try {
    glabOn('silent.example.com');
    await glabWord({ fresh: true });
    glab.init({ runGlab: async () => ({ stdout: '', stderr: 'glab: 500', code: 1 }) });
    const word = await glabWord({ fresh: true });
    assert.deepEqual([[...word.hosts], word.isSilent], [['silent.example.com'], true]);
    const asked = glabOn('silent.example.com', 'other.example.com');
    mock.timers.tick(59_999);
    assert.equal((await glabWord({ about: ['silent.example.com'] })).isSilent, true);
    assert.equal(asked.times, 0);
    mock.timers.tick(1);
    await glabWord({ about: ['silent.example.com'] });
    await settle();
    assert.deepEqual([asked.times, lastGlabWord().isSilent, lastGlabWord().hosts.has('other.example.com')], [1, false, true]);
  } finally {
    mock.timers.reset();
  }
});

test('nobody waits for a slow glab where it has said enough, and else no longer than their patience', async () => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100_000_000 });
  try {
    glabOn('known.example.com');
    await glabWord({ fresh: true });
    mock.timers.tick(5 * 60_000);
    const finish = slowGlab();
    assert.ok((await glabWord({ about: ['known.example.com'] })).hosts.has('known.example.com'), 'the last word is given at once');
    assert.equal((await glabWord({ about: ['known.example.com'] })).isSilent, false);
    const waiting = glabWord({ about: ['slow.example.com'], patience: 500 });
    mock.timers.tick(500);
    assert.equal((await waiting).hosts.has('slow.example.com'), false);
    const dir = repo('slow', { origin: 'git@slow.example.com:team/app.git' });
    let answer = null;
    void projectForges([dir]).then((value) => {
      answer = value;
    });
    while (!answer) {
      mock.timers.tick(5);
      await settle();
    }
    assert.deepEqual([answer.isAsking, answer.repositories[0].otherHosts, finish.length], [true, ['slow.example.com'], 1], 'glab is asked once, and the page asks again');
    finish[0](['known.example.com'], ['slow.example.com']);
    await settle();
    assert.ok(lastGlabWord().signedOut.has('slow.example.com'), "a server without a login is GitLab's all the same");
    const again = await projectForges([dir]);
    assert.equal(again.isAsking, undefined);
  } finally {
    mock.timers.reset();
  }
});

test('after a login a new answer is asked for, and an older question that answers later does not take its place', async () => {
  const finish = slowGlab();
  const older = glabWord({ fresh: true });
  const newer = glabWord({ fresh: true });
  finish[1](['login.example.com']);
  assert.ok((await newer).hosts.has('login.example.com'));
  finish[0](['old.example.com']);
  await older;
  assert.ok(lastGlabWord().hosts.has('login.example.com'));
  assert.equal(lastGlabWord().hosts.has('old.example.com'), false);
});
