// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/ipc/gitlab.ts: GitLab's channels check the folder against the project first, and pass the remote a
// caller names only when it is a plain name.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

const glab = require(srcPaths.file('src/main/gitlab/glab'));
const remote = require(srcPaths.file('src/main/gitlab/remote'));
const ipc = require(srcPaths.file('src/main/ipc/gitlab'));
after(() => {
  glab.init({});
  remote.init({});
});

function setup() {
  const handlers = new Map();
  const checked = [];
  const guarded =
    (fn) =>
    async (_event, ...args) =>
      fn(...args);
  const guardedEvent =
    (fn) =>
    async (event, ...args) =>
      fn(event, ...args);
  const requireGitFolder = (id, folderPath) => {
    checked.push([id, folderPath]);
    if (id === 'other') throw new Error('Not a folder of this project');
    return { path: folderPath || '/code/w' };
  };
  const projects = { requireGitFolder };
  ipc.register({ handle: (channel, listener) => handlers.set(channel, listener) }, { guarded, guardedEvent }, () => ({ projects }));
  return { handlers, checked };
}

test('the status channel checks the folder, then tells what the tab can show of it', async () => {
  const asked = [];
  glab.init({
    runGlab: async (args) => {
      asked.push(args);
      return { stdout: JSON.stringify({ hosts: [{ host: 'gitlab.com', state: 'success', token_source: 'keyring' }] }), stderr: '', code: 0 };
    },
  });
  remote.init({
    git: {
      remoteList: async () => [
        { name: 'origin', url: 'git@gitlab.com:acme/widgets.git' },
        { name: 'up', url: 'git@gitlab.com:upstream/widgets.git' },
      ],
      configListIncludes: async () => [],
    },
  });
  const { handlers, checked } = setup();
  const status = await handlers.get('get-gitlab-status')({}, 'p1', '/code/w', { remote: 'up' });
  assert.deepEqual(checked, [['p1', '/code/w']]);
  assert.equal(status.state, 'ready');
  assert.equal(status.target.path, 'upstream/widgets');
  assert.equal(asked.length, 1);
  assert.equal((await handlers.get('get-gitlab-status')({}, 'p1', '/code/w')).target.remote, 'origin');
  assert.equal((await handlers.get('get-gitlab-status')({}, 'p1', 42)).state, 'ready', 'a folder that is not a string is the empty one');
  assert.deepEqual(checked[2], ['p1', '']);
  await assert.rejects(handlers.get('get-gitlab-status')({}, 'other', '/elsewhere'), /Not a folder of this project/);
});

test('a remote is passed on only when it is a plain name', () => {
  assert.equal(ipc.remoteOf({ remote: 'origin' }), 'origin');
  for (const opts of [null, undefined, {}, { remote: '' }, { remote: '--upload-pack=x' }, { remote: 5 }, { remote: 'x'.repeat(201) }, 'origin']) assert.equal(ipc.remoteOf(opts), null, JSON.stringify(opts));
});
