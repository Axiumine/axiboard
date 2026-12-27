// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/ipc/gitlab-issues.ts: the Issues view's channels check the folder first and pass the remote on only when it is
// a plain name.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const kit = require('../testing/gitlab-issues-fake');

const ipc = require(srcPaths.file('src/main/ipc/gitlab'));
after(kit.tearDown);

function setup() {
  const handlers = new Map();
  const checked = [];
  const guarded =
    (fn) =>
    async (_event, ...args) =>
      fn(...args);
  const requireGitFolder = (id, folderPath) => {
    checked.push([id, folderPath]);
    if (id === 'other') throw new Error('Not a folder of this project');
    return { path: folderPath || kit.DIR };
  };
  ipc.register({ handle: (channel, listener) => handlers.set(channel, listener) }, { guarded, guardedEvent: guarded }, () => ({ projects: { requireGitFolder } }));
  return { handlers, checked };
}

test('the Issues view has its five channels, each behind the folder check', async () => {
  const calls = kit.setUp([
    ['GET /issues?iids', kit.answer([kit.issue()])],
    ['GET /issues?', kit.answer([kit.issue()])],
    ['GET /issues_statistics', kit.answer({ statistics: { counts: { opened: 1, closed: 0 } } })],
    ['GET /issues/8/', kit.answer([])],
    ['GET /labels', kit.answer([{ id: 1, name: 'a' }])],
    ['GET /repository/tree', kit.answer([])],
    ['PUT /issues/8', kit.answer({ iid: 8 })],
    ['GET user', kit.answer({ id: 10, username: 'ann' })],
    ['GET /$', kit.answer({ id: 1 })],
  ]);
  const { handlers, checked } = setup();
  for (const channel of ['get-gitlab-issues', 'get-gitlab-issue', 'get-gitlab-issue-candidates', 'get-gitlab-issue-templates', 'edit-gitlab-issue']) assert.ok(handlers.has(channel), channel);
  const list = await handlers.get('get-gitlab-issues')({}, 'p1', '/code/w', { filter: { state: 'closed' }, remote: 'fork' });
  assert.deepEqual([list.ok, list.remote, list.filter.state], [true, 'fork', 'closed']);
  assert.equal((await handlers.get('get-gitlab-issue')({}, 'p1', '/code/w', { number: 8 })).ok, true);
  assert.equal((await handlers.get('get-gitlab-issue-candidates')({}, 'p1', '/code/w', { kind: 'labels' })).items.length, 1);
  assert.deepEqual((await handlers.get('get-gitlab-issue-templates')({}, 'p1', '/code/w', null)).templates, []);
  const edit = await handlers.get('edit-gitlab-issue')({}, 'p1', '/code/w', { kind: 'close', number: 8, remote: '--evil' });
  assert.deepEqual([edit.ok, edit.message], [true, 'Issue closed.']);
  assert.equal(calls.at(-1).args[1], 'projects/acme%2Fwidgets/issues/8', 'a remote that reads as an option is not passed on');
  assert.equal((await handlers.get('get-gitlab-issues')({}, 'p1', 42, [])).ok, true, 'options that are no object are none');
  assert.deepEqual(checked[0], ['p1', '/code/w']);
  assert.deepEqual(checked.at(-1), ['p1', '']);
  await assert.rejects(handlers.get('get-gitlab-issues')({}, 'other', '/elsewhere', {}), /Not a folder of this project/);
});
