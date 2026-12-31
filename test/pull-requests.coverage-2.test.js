// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/pull-requests.ts, more of what test/pull-requests.test.js and test/pull-requests.coverage.test.js leave out: a gh that
// cannot be started or stopped, the words of a failure with fewer fields than usual, a remote that is not a repository,
// the remote that is chosen when none is asked for, answers of GitHub with a part missing, and the lines of a file list.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const pr = require(srcPaths.file('pull-requests'));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pull-requests-cov2-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const saved = process.env.AXIBOARD_GH;
after(() => {
  if (saved === undefined) delete process.env.AXIBOARD_GH;
  else process.env.AXIBOARD_GH = saved;
  pr.init({});
});

const DIR = '/code/widgets';
const remote = { name: 'origin', url: 'git@github.com:acme/widgets.git' };
const git = { remoteList: async () => [remote], configListIncludes: async () => [] };
const answer = (data) => ({ code: 0, stderr: '', stdout: JSON.stringify({ data }) });

function stubGh() {
  const file = path.join(dir, 'gh');
  fs.writeFileSync(file, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  process.env.AXIBOARD_GH = file;
  pr.init({});
}

function fakeChild(kill = () => {}) {
  return Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    stdin: Object.assign(new EventEmitter(), { end() {} }),
    kill,
  });
}

test('the environment of gh has a PATH even when the computer gave none', () => {
  assert.equal(typeof pr.ghEnv({}).PATH, 'string');
});

test('a gh that cannot be started says which way, one that cannot be stopped is let go, and one that fails with an error of its own gives it', async (t) => {
  stubGh();
  const spawn = t.mock.method(cp, 'spawn', () => {
    throw Object.assign(new Error('gone'), { code: 'ENOENT' });
  });
  await assert.rejects(pr.run(['x']), { code: 'gh-missing' });
  spawn.mock.mockImplementation(() => {
    throw new Error('odd');
  });
  await assert.rejects(pr.run(['x']), { message: 'odd' });
  const loud = fakeChild(() => {
    throw new Error('already gone');
  });
  spawn.mock.mockImplementation(() => loud);
  const running = pr.run(['x']);
  loud.stdout.emit('data', { length: 65 * 1024 * 1024 });
  loud.emit('close', 0);
  await assert.rejects(running, /more data than the app reads/);
  const broken = fakeChild();
  spawn.mock.mockImplementation(() => broken);
  const failing = pr.run(['x']);
  broken.emit('error', Object.assign(new Error('spawn EACCES'), { code: 'EACCES' }));
  await assert.rejects(failing, { message: 'spawn EACCES' });
});

test('the words of a failure come from what gh printed, from nothing, or from a thrown value with no message', () => {
  assert.equal(pr.cleanGhText(), '');
  assert.equal(pr.ghFailure({ code: 0, stdout: 'plain words' }).error, 'plain words');
  assert.equal(pr.ghFailure({ code: 1 }).error, 'gh stopped with exit code 1');
  assert.equal(pr.ghFailure({ code: 0 }).error, 'gh stopped with exit code 0');
  assert.deepEqual(pr.thrownFailure(null), { error: 'null', code: 'gh-failed' });
  assert.deepEqual(pr.thrownFailure({}), { error: '[object Object]', code: 'gh-failed' });
});

test('a remote whose name for the repository is not one is no repository, and the remote chosen without a hint is the first when none is origin or upstream', async () => {
  assert.equal(pr.parseGitHubRemote('https://github.com/acme/bad%20repo'), null);
  const remotes = [
    { name: 'fork', url: 'git@github.com:a/one.git' },
    { name: 'mirror', url: 'git@github.com:b/two.git' },
  ];
  const config = [{ value: 'base' }, { key: 'remote.ghost.gh-resolved', value: 'base' }, { key: 'remote.mirror.gh-resolved' }];
  pr.init({ git: { remoteList: async () => remotes, configListIncludes: async () => config }, runGh: async () => ({}) });
  assert.equal((await pr.resolveRepo(DIR)).remote, 'fork');
  pr.init({ git: { remoteList: async () => remotes, configListIncludes: async () => null }, runGh: async () => ({}) });
  assert.equal((await pr.resolveRepo(DIR)).remote, 'fork');
});

test('an answer of GitHub that is not data, or has no repository in it, is a failure', async () => {
  pr.init({ git, runGh: async () => ({ code: 0, stderr: '', stdout: JSON.stringify({}) }) });
  assert.deepEqual(await pr.graphql({ host: 'github.com' }, 'query', {}), { error: 'gh answered with something that is not GitHub data', code: 'gh-failed' });
  pr.init({ git, runGh: async () => answer({}) });
  assert.equal((await pr.graphql({ host: 'github.com' }, 'query', {})).code, 'not-found');
  for (const stdout of ['5', 'null', '[1]', 'not JSON']) {
    pr.init({ git, runGh: async () => ({ code: 0, stderr: '', stdout }) });
    assert.deepEqual(await pr.graphql({ host: 'github.com' }, 'query', {}), { error: 'gh answered with something that is not GitHub data', code: 'gh-failed' }, stdout);
  }
});

test('a list with no pull requests in the answer, a null in it, or no count is an empty list', async () => {
  pr.init({ git, runGh: async () => answer({ repository: {} }) });
  const open = await pr.listOpen(DIR);
  assert.deepEqual([open.ok, open.items, open.totalCount, open.truncated], [true, [], 0, false]);
  pr.init({ git, runGh: async () => answer({ repository: { pullRequests: { nodes: [null], pageInfo: { hasNextPage: false } } } }) });
  assert.deepEqual((await pr.listOpen(DIR)).items, []);
  pr.init({ git, runGh: async () => answer({ repository: {} }) });
  const page = await pr.listPage(DIR, { states: ['closed'], first: 5 });
  assert.deepEqual([page.items, page.totalCount, page.hasNextPage, page.endCursor], [[], 0, false, null]);
  pr.init({ git, runGh: async () => answer({ repository: { pullRequests: { pageInfo: { hasNextPage: true } } } }) });
  assert.equal((await pr.listPage(DIR, { states: ['closed'], first: 5 })).endCursor, null);
});

test('a folder that has no GitHub remote has no page, no files and no action', async () => {
  pr.init({ git: { remoteList: async () => [], configListIncludes: async () => [] }, runGh: async () => ({}) });
  assert.equal((await pr.listPage(DIR, { states: ['closed'], first: 5 })).code, 'no-github-remote');
  assert.equal((await pr.files(DIR, { number: 3 })).code, 'no-github-remote');
  assert.equal((await pr.runAction(DIR, { number: 3, action: 'close' })).code, 'no-github-remote');
});

test('a page of closed pull requests and the files of one say why GitHub did not give them', async () => {
  pr.init({ git, runGh: async () => ({ code: 1, stdout: '', stderr: 'gh: HTTP 502' }) });
  const page = await pr.listPage(DIR, { states: ['closed'], first: 5 });
  assert.deepEqual([page.error, page.code, page.remote], ['HTTP 502', 'gh-failed', 'origin']);
  assert.deepEqual(await pr.files(DIR, { number: 3 }), { error: 'HTTP 502', code: 'gh-failed' });
});

test('the files of a pull request are read line by line: lines that are not files are left out, the patches stop at 4 MB, the files at 3000', () => {
  assert.deepEqual(pr.parseFileLines(undefined), { files: [], truncated: false });
  const big = 'x'.repeat(3 * 1024 * 1024);
  const lines = ['not json', 'null', JSON.stringify({ status: 'added' }), JSON.stringify({ filename: 'odd.txt', status: 'weird' }), JSON.stringify({ filename: 'a.txt', patch: big }), JSON.stringify({ filename: 'b.txt', patch: big })];
  const parsed = pr.parseFileLines(lines.join('\n'));
  assert.deepEqual(
    parsed.files.map((f) => [f.path, f.status, f.patch === null, f.tooLarge]),
    [
      ['odd.txt', 'modified', true, false],
      ['a.txt', 'modified', false, false],
      ['b.txt', 'modified', true, true],
    ],
  );
  const many = Array.from({ length: 3001 }, (_, i) => JSON.stringify({ filename: `f${i}` })).join('\n');
  const cut = pr.parseFileLines(many);
  assert.deepEqual([cut.files.length, cut.truncated], [3000, true]);
});
