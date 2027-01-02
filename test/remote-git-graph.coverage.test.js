// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/remote-git-graph.ts that test/remote-git-graph.test.js leaves out: the archive of a remote branch
// (the phone's remote is checked against the window's own list), the host of the avatars as projects.ts stores it, and
// the list of what a phone may run.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { wiring, PHONE_ACTIONS } = require(srcPaths.file('remote-git-graph'));
const { install, getHandler } = require(srcPaths.file('ipc-registry'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));

test('the archive of a remote branch asks the window which remotes the folder has', async (t) => {
  const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'git-graph-cov-'));
  t.after(() => fs.rmSync(downloads, { recursive: true, force: true }));
  const forwarded = [];
  // The window registers its handlers on ipcMain; the registry remembers them.
  const ipcMain = { handle() {}, on() {} };
  install(ipcMain);
  ipcMain.handle('get-git-graph-remotes', async () => ({ remotes: [{ name: 'origin' }] }));
  ipcMain.handle('run-git-graph-action', async (_event, ...args) => {
    forwarded.push(args);
    return { ok: true };
  });
  const was = wiring.downloadsDir;
  wiring.downloadsDir = () => downloads;
  t.after(() => {
    wiring.downloadsDir = was;
  });
  const api = createRemoteApi({ getHandler });
  const spec = (remote) => ['p1', '/code/app', { ref: 'main', refType: 'remote-branch', remote, format: 'zip' }];
  assert.match((await api.call('create-git-graph-archive', spec('nope'))).result.error, /"nope" is not a remote/);
  assert.equal(forwarded.length, 0);
  const done = await api.call('create-git-graph-archive', spec('origin'));
  assert.deepEqual(done, { result: { ok: true } });
  assert.equal(forwarded[0][2], 'createArchive');
  assert.equal(forwarded[0][3].remote, 'origin');
});

test('the picture of an author goes to a device whole, when the computer finds one', async (t) => {
  const asked = [];
  let url = 'axiboard-preview://token/a.png';
  const ipcMain = { handle() {}, on() {} };
  install(ipcMain);
  ipcMain.handle('get-git-graph-avatar-url', async (_event, ...args) => {
    asked.push(args);
    return url === undefined ? undefined : { ok: true, url };
  });
  const was = wiring.avatarPicture;
  t.after(() => {
    wiring.avatarPicture = was;
  });
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'git-graph-pictures-'));
  t.after(() => fs.rmSync(cache, { recursive: true, force: true }));
  require(srcPaths.file('git-graph-avatars')).init({ dataDir: cache });
  const api = createRemoteApi({ getHandler });
  const call = () => api.call('read-git-graph-avatar', ['p1', '/code/app', 'ann@example.com']);
  // Found by the window, gone from the cache.
  assert.deepEqual(await call(), { result: { ok: true, picture: null } });
  wiring.avatarPicture = (email) => `data:${email}`;
  assert.deepEqual(await call(), { result: { ok: true, picture: 'data:ann@example.com' } });
  for (const none of [null, undefined]) {
    url = none;
    assert.deepEqual(await call(), { result: { ok: true, picture: null } });
  }
  assert.deepEqual(asked[0], ['p1', '/code/app', 'ann@example.com']);
  assert.match((await api.call('read-git-graph-avatar', ['p1', '/code/app', 'x'.repeat(321)])).error, /Wrong parameter 3/);
});

test('the host of the avatars is set through projects.ts, and a phone may run these actions', (t) => {
  const file = srcPaths.file('projects');
  const calls = [];
  const loaded = require.cache[file];
  require.cache[file] = {
    id: file,
    filename: file,
    loaded: true,
    children: [],
    paths: [],
    exports: {
      setProjectGitGraphAvatarsSelfHostedGitLabHost: (...args) => {
        calls.push(args);
        return { ok: true };
      },
    },
  };
  t.after(() => {
    if (loaded) require.cache[file] = loaded;
    else delete require.cache[file];
  });
  assert.deepEqual(wiring.setGitLabHost('p1', '/code/app', 'gitlab.example.com'), { ok: true });
  assert.deepEqual(calls, [['p1', '/code/app', 'gitlab.example.com']]);
  assert.equal(PHONE_ACTIONS.has('merge'), true);
  assert.equal(PHONE_ACTIONS.has('createArchive'), false);
  assert.equal(wiring.downloadsDir(), path.join(os.homedir(), 'Downloads'));
});

test('an archive whose suggested name is nothing but dots is called archive, and an action on a remote the window does not list is refused', async (t) => {
  const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'git-graph-cov-'));
  t.after(() => fs.rmSync(downloads, { recursive: true, force: true }));
  const forwarded = [];
  const ipcMain = { handle() {}, on() {} };
  install(ipcMain);
  ipcMain.handle('get-git-graph-remotes', async () => ({}));
  ipcMain.handle('run-git-graph-action', async (_event, ...args) => {
    forwarded.push(args);
    return { ok: true };
  });
  const was = wiring.downloadsDir;
  wiring.downloadsDir = () => downloads;
  t.after(() => {
    wiring.downloadsDir = was;
  });
  const api = createRemoteApi({ getHandler });
  const archive = await api.call('create-git-graph-archive', ['p1', '/code/app', { ref: 'main', refType: 'branch', format: 'tar', suggestedName: '...' }]);
  assert.deepEqual(archive, { result: { ok: true } });
  assert.equal(forwarded[0][3].absPath, path.join(downloads, 'archive.tar'));
  const refused = await api.call('run-git-graph-action', ['p1', '/code/app', 'merge', { remote: 'nope' }]);
  assert.deepEqual(refused, { result: { error: '"nope" is not a remote of this repository' } });
  assert.equal(forwarded.length, 1, 'the refused action was not forwarded');
});

test('a stash action on Git is held to the hash the ref names now, and a ref that names nothing is a stash that changed', async (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'git-graph-cov-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const own = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null'];
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the git of the computer the tests run on
  const git = (...args) => cp.execFileSync('git', [...own, ...args], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '--quiet');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n');
  git('add', 'a.txt');
  git('commit', '--quiet', '-m', 'first');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'two\n');
  git('stash', 'push', '--quiet');
  const hash = git('rev-parse', 'stash@{0}');
  const forwarded = [];
  const ipcMain = { handle() {}, on() {} };
  install(ipcMain);
  ipcMain.handle('run-git-graph-action', async (_event, ...args) => {
    forwarded.push(args);
    return { ok: true };
  });
  const api = createRemoteApi({ getHandler });
  const drop = async (stashRef, stashHash) => (await api.call('run-git-graph-action', ['p1', repo, 'stashDrop', { stashRef, stashHash }])).result;
  assert.deepEqual(await drop('stash@{0}', hash), { ok: true });
  assert.match((await drop('stash@{0}', 'abc1234')).error, /stashes changed/);
  assert.match((await drop('stash@{1}', hash)).error, /stashes changed/);
  assert.deepEqual(forwarded, [['p1', repo, 'stashDrop', { stashRef: 'stash@{0}' }]]);
});
