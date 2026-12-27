// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The phone's Mercurial screen: which screens a project has, the Git methods with the project id scoped to
// Mercurial, and what is looked up on the way to the window's handlers.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { wiring } = require(srcPaths.file('remote-git-graph'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { hgProjectId } = require(srcPaths.file('shared/src/vcs-id'));
const Actions = require('../shared/src/git-change-actions.ts');

const HG = hgProjectId('p1');
const CHANNELS = ['get-project-vcs', 'get-project-git-info', 'get-project-git-diff', 'stage-project-git-files', 'get-project-git-graph'];

function setup() {
  const calls = [];
  const registry = new Map(
    CHANNELS.map((channel) => [
      channel,
      {
        fn: (_e, ...args) => {
          calls.push([channel, ...args]);
          return { ok: true };
        },
      },
    ]),
  );
  return { api: createRemoteApi({ getHandler: (channel) => registry.get(channel) || null }), calls };
}

test('a phone asks which of Git and Mercurial a project has, where the computer can tell', async () => {
  const { api, calls } = setup();
  assert.ok(api.capabilities().includes('get-project-vcs'));
  assert.deepEqual(await api.call('get-project-vcs', ['p1']), { result: { ok: true } });
  assert.deepEqual(calls, [['get-project-vcs', 'p1']]);
  assert.match((await api.call('get-project-vcs', [7])).error, /Wrong parameter 1/);
  assert.match((await api.call('get-project-vcs', ['p1', 'x'])).error, /Wrong parameters/);
});

test('the Git methods take a project id scoped to Mercurial and pass it on as it is', async () => {
  const { api, calls } = setup();
  const asked = [
    ['get-project-git-info', [HG]],
    ['get-project-git-diff', [HG, '/code/app', 'a.py', 'unstaged']],
    ['stage-project-git-files', [HG, '/code/app', ['a.py'], true]],
    ['get-project-git-graph', [HG, '/code/app', {}]],
  ];
  for (const [method, params] of asked) assert.deepEqual(await api.call(method, params), { result: { ok: true } }, method);
  assert.deepEqual(
    calls.map(([channel, id]) => [channel, id]),
    asked.map(([method]) => [method, HG]),
  );
});

/** A repository folder with one shelve, as hg keeps it: the patch's header names the shelved commit. */
function shelved(t, name, hash) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-remote-hg-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, '.hg', 'shelved'), { recursive: true });
  fs.writeFileSync(path.join(root, '.hg', 'shelved', `${name}.patch`), `# HG changeset patch\n# Node ID ${hash}\n# Parent  ${'0'.repeat(40)}\nwip\n`);
  return root;
}

test('on Mercurial a stash action names a shelve, which must still be the one the phone saw', async (t) => {
  const { api } = setup();
  // The action runs through the window's handler, which the phone's method finds in the IPC registry.
  const ran = [];
  const ipc = { handle: () => {}, on: () => {} };
  require(srcPaths.file('ipc-registry')).install(ipc);
  ipc.handle('run-git-graph-action', (_e, ...args) => {
    ran.push(args);
    return { ok: true };
  });
  const hash = 'a'.repeat(40);
  const root = shelved(t, 'default', hash);
  const pop = (stashRef, stashHash) => api.call('run-git-graph-action', [HG, root, 'stashPop', { stashRef, stashHash }]);
  assert.deepEqual(await pop('default', hash), { result: { ok: true } });
  assert.deepEqual(ran, [[HG, root, 'stashPop', { stashRef: 'default' }]]);
  assert.match((await pop('default', 'b'.repeat(40))).result.error, /stashes changed/);
  assert.match((await pop('gone', hash)).result.error, /stashes changed/);
  assert.equal(ran.length, 1);
});

test('a GitLab host is not set from a Mercurial screen', () => {
  assert.match(wiring.setGitLabHost(HG, '/code/app', 'gitlab.example.com').error, /Git repositories only/);
});

const change = (file, code, status) => ({ path: file, code, indexStatus: code[0], worktreeStatus: code[1], status });
const tracked = change('a.py', ' M', 'modified');
const fresh = change('new.py', '??', 'untracked');

test('the questions of the Changes list name Mercurial and .hgignore on its screen', () => {
  assert.match(Actions.discardPlan([fresh], null, false, { vcs: 'hg' }).question.detail, /^It is not tracked by Mercurial/);
  assert.match(Actions.discardPlan([tracked], null, false, { vcs: 'hg' }).question.detail, /^It goes back to its last committed version/);
  assert.match(Actions.discardPlan([tracked, fresh], null, false, { vcs: 'hg', trash: 'Bin' }).question.detail, /last committed version.*to the Bin/);
  assert.match(Actions.discardPlan([tracked], null).question.detail, /^It goes back to its last staged or committed version/);
  const file = Actions.untrackQuestion('a.py', false, 'hg');
  assert.equal(file.title, 'Add “a.py” to .hgignore and remove it from Mercurial?');
  assert.equal(file.confirm, 'Add and Remove from Mercurial');
  assert.match(file.detail, /Mercurial stops tracking it/);
  assert.match(Actions.untrackQuestion('src', true, 'hg').detail, /Mercurial stops tracking them/);
  assert.match(Actions.editNote(tracked, 'hg'), /differs from the last commit/);
  assert.match(Actions.editNote(tracked), /differs from the staged copy/);
});

test('the Worktrees view of the Mercurial screen reads the env files of a repository the window lists', async (t) => {
  require(srcPaths.file('remote-worktrees'));
  const early = await createRemoteApi({ getHandler: () => null }).call('list-env-files', [HG, '/code/app']);
  assert.match(early.error, /Not a repository of this project/);
  // A plain id is still looked up among Git's repositories, which this test has not set up.
  assert.ok((await createRemoteApi({ getHandler: () => null }).call('list-env-files', ['p1', '/code/app'])).error);
  const ipc = { handle: () => {}, on: () => {} };
  require(srcPaths.file('ipc-registry')).install(ipc);
  const listed = [];
  ipc.handle('get-project-worktrees', (_e, id) => {
    listed.push(id);
    return { repositories: [{ mainPath: root, worktrees: [{ path: share }] }, { mainPath: '/code/other' }] };
  });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-remote-env-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, '.env'), 'A=1\n');
  const share = `${root}-share`;

  const api = createRemoteApi({ getHandler: () => null });
  const { listedRepository } = require(srcPaths.file('remote-worktrees'));
  await assert.rejects(listedRepository(() => undefined)(HG, root), /Not a repository of this project/);
  for (const folder of [root, share]) {
    const answer = await api.call('list-env-files', [HG, folder]);
    assert.equal(answer.result?.ok, true, JSON.stringify(answer));
    assert.deepEqual(answer.result.files, ['.env']);
  }
  assert.match((await api.call('list-env-files', [HG, '/code/elsewhere'])).error, /Not a repository of this project/);
  assert.deepEqual(listed, [HG, HG, HG]);
});
