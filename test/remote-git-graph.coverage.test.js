// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/remote-git-graph.ts that test/remote-git-graph.test.js leaves out: the archive of a remote branch
// (the phone's remote is checked against the window's own list), the host of the avatars as projects.ts stores it, and
// the list of what a phone may run.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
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
