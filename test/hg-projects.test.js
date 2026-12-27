// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Mercurial tab's calls as the page makes them: through the wiring, with the project's id scoped to Mercurial.
'use strict';
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { skip, hg, write, exists, tempDir, commit } = require('../testing/hg-fixtures');

const { wireVcs } = require(srcPaths.file('src/main/vcs-wiring'));
const { hgFolders } = require(srcPaths.file('src/main/hg-folders'));
const hgGraph = require(srcPaths.file('src/main/hg-graph'));

/** A project folder under Mercurial, an attached repository, a folder holding one and a folder with none. */
function world(t) {
  const base = tempDir(t);
  const at = (name) => path.join(base, name);
  for (const name of ['project', 'attached', 'holder/inner', 'plain']) fs.mkdirSync(at(name), { recursive: true });
  for (const name of ['project', 'attached', 'holder/inner']) hg(at(name), ['init']);
  commit(at('attached'), 'init', { 'a.txt': 'one\n' });
  const folders = [{ path: at('attached'), mode: 'in-place' }, { path: at('holder') }, { path: at('plain') }, { path: at('attached') }];
  const db = {
    getProject: (id) => (id === 'p1' ? { id, root: at('project') } : null),
    listProjectFolders: () => folders,
  };
  return { at, db, folders };
}

/** The wiring over a Git side that answers nothing, with what was sent to the page. */
function wired(db) {
  const handlers = new Map();
  const sent = [];
  const shared = {};
  for (const name of ['getGitGraphRepoConfig', 'setGitGraphRepoConfig', 'trustGitGraphRepoConfig', 'exportGitGraphRepoConfig', 'setGitGraphAvatarsSelfHostedGitLabHost', 'getGitGraphAvatarUrl']) {
    shared[name] = (...args) => ({ name, args });
  }
  const gitWatched = [];
  const vcs = wireVcs(
    { handle: (channel, handler) => handlers.set(channel, handler) },
    { guarded: (fn) => fn },
    {
      db,
      git: { folderGitInfo: async () => ({ git: false }) },
      gitWatch: async (dir) => {
        gitWatched.push(dir);
      },
      send: (...args) => sent.push(args),
      graph: shared,
    },
  );
  return { ...vcs, handlers, sent, gitWatched };
}

test('the repositories of a project: its folder first, then the attached ones and those inside them', { skip }, (t) => {
  const { at, db } = world(t);
  assert.deepEqual(
    hgFolders(db, 'p1').map((f) => [f.path, f.project === true]),
    [
      [at('project'), true],
      [at('attached'), false],
      [at('holder/inner'), false],
    ],
  );
  assert.throws(() => hgFolders(db, 'other'), /Project not found/);
  const plain = { getProject: () => ({ id: 'p2', root: at('plain') }), listProjectFolders: () => [{ path: at('project') }] };
  assert.deepEqual(
    hgFolders(plain, 'p2').map((f) => f.path),
    [at('project')],
  );
  const same = { getProject: () => ({ id: 'p3', root: at('project') }), listProjectFolders: () => [{ path: at('project'), branch: 'x' }] };
  assert.deepEqual(
    hgFolders(same, 'p3').map((f) => [f.path, f.project]),
    [[at('project'), true]],
  );
});

test('which tabs a project has', { skip }, (t) => {
  const { db } = world(t);
  const vcs = wired(db);
  const answer = vcs.handlers.get('get-project-vcs');
  assert.deepEqual(answer('p1'), { ok: true, git: false, hg: true });
  assert.deepEqual(answer('hg:p1'), { ok: true, git: false, hg: true });
  assert.throws(() => answer('nope'), /Project not found/);
});

test('status, overview, changes and commit of a repository through the scoped id', { skip }, async (t) => {
  const { at, db } = world(t);
  const { projects } = wired(db);
  const repo = at('attached');
  write(repo, { 'a.txt': 'two\n', 'b.txt': 'b\n' });

  const info = await projects.projectGitInfo('hg:p1', { patient: true });
  assert.equal(info.ok, true);
  assert.deepEqual(info.projectFolder, { path: at('project'), git: true });
  assert.equal(info.repositories.find((r) => r.path === repo).changes.length, 2);
  assert.equal((await projects.projectGitInfo('hg:p1')).repositories.length, 3);

  const status = await projects.folderGitStatus('hg:p1');
  assert.equal(status.byPath[repo].dirty, true);
  assert.equal((await projects.folderGitStatus('hg:p1', { force: true })).byPath[repo].dirty, true);
  // Read a moment ago: answered from what was read.
  assert.equal((await projects.folderGitStatus('hg:p1')).byPath[repo].dirty, true);
  assert.equal((await projects.projectGitCommitMessage('hg:p1', at('project'))).empty, true);
  assert.deepEqual(await projects.folderGitInfo(at('plain')), { git: false });

  assert.match((await projects.projectGitDiff('hg:p1', repo, 'a.txt')).diff, /\+two/);
  assert.match((await projects.projectGitDiff('hg:p1', repo, 'a.txt', 'unstaged')).diff, /\+two/);
  assert.deepEqual(await projects.stageProjectGitFiles('hg:p1', repo, ['a.txt'], true), { ok: true });
  assert.match((await projects.projectGitDiff('hg:p1', repo, 'a.txt', 'staged')).diff, /\+two/);
  const message = await projects.projectGitCommitMessage('hg:p1', repo);
  assert.equal(message.empty, false);
  assert.match((await projects.stageProjectGitLines('hg:p1', repo, { filePath: 'a.txt', side: 'unstaged', diffId: 'id', lines: [1] })).error, /./);
  assert.equal((await projects.readProjectGitEditFile('hg:p1', repo, 'a.txt')).ok, true);
  const read = await projects.readProjectGitEditFile('hg:p1', repo, 'a.txt');
  assert.equal((await projects.saveProjectGitEditFile('hg:p1', repo, { filePath: 'a.txt', content: 'three\n', version: read.version })).ok, true);
  assert.equal((await projects.saveProjectGitEditFile('hg:p1', repo, { filePath: 'a.txt', content: 'four\n' })).ok, true);

  const committed = await projects.runProjectGitGraphAction('hg:p1', repo, 'commitStaged', { message: 'chosen only' });
  assert.equal(committed.ok, true);
  assert.equal(hg(repo, ['log', '-r', '.', '-T', '{desc}']), 'chosen only');
  await projects.ignoreProjectGitPaths('hg:p1', repo, ['b.txt'], {});
  assert.equal(exists(repo, '.hgignore'), true);
  const trashed = [];
  await projects.discardProjectGitFiles('hg:p1', repo, ['.hgignore'], {
    trash: async (file) => {
      trashed.push(file);
      fs.rmSync(file);
    },
  });
  assert.equal(trashed.length, 1);
  // What is not a list of names asks for nothing.
  await assert.rejects(async () => projects.discardProjectGitFiles('hg:p1', repo, 'a.txt'), /No files to discard/);
  await assert.rejects(async () => projects.discardProjectGitFiles('hg:p1', repo, [1]), /No files to discard/);
  await assert.rejects(async () => projects.ignoreProjectGitPaths('hg:p1', repo, null, {}));
  write(repo, { 'a.txt': 'five\n' });
  // b.txt is untracked again: with no way to the trash, discarding every change is refused.
  await assert.rejects(async () => projects.discardProjectGitFiles('hg:p1', repo, null), /cannot be moved to the Trash/);
  assert.equal((await projects.discardProjectGitFiles('hg:p1', repo, ['a.txt'])).ok, true);
  assert.equal(hg(repo, ['status', '-mard']), '');
  assert.match(projects.initProjectGit('hg:p1').error, /Mercurial/);
  await assert.rejects(async () => projects.projectGitDiff('hg:p1', at('plain'), 'x'), /not attached/);
});

test('history, details, settings, watch and progress of a repository through the scoped id', { skip }, async (t) => {
  const { at, db } = world(t);
  const vcs = wired(db);
  t.after(() => hgGraph.stopAllRepoWatches());
  const { projects } = vcs;
  const repo = at('attached');
  write(repo, { '.hg/hgrc': `[paths]\ndefault = ${at('project')}\n` });

  const graph = await projects.projectGitGraph('hg:p1', repo);
  assert.equal(graph.ok, true);
  const hash = graph.commits[0].hash;
  assert.equal((await projects.projectGitGraphCommitDetail('hg:p1', repo, hash)).ok, true);
  assert.equal((await projects.projectGitGraphCompareDetail('hg:p1', repo, hash)).ok, true);
  assert.equal((await projects.projectGitGraphFileAtRevision('hg:p1', repo, hash, 'a.txt')).ok, true);
  assert.equal((await projects.projectGitGraphFileDiffBetween('hg:p1', repo, { fromRev: hash, toRevOrNull: null, filePath: 'a.txt' })).ok, true);
  assert.equal((await projects.projectGitGraphUserDetails('hg:p1', repo)).ok, true);
  assert.equal((await projects.projectGitGraphRemotes('hg:p1', repo)).ok, true);
  await assert.rejects(projects.projectGitGraphTagDetails('hg:p1', repo, 'none'), /Tag not found/);

  assert.equal(projects.projectGitGraphRepoConfig('hg:p1', repo).name, 'getGitGraphRepoConfig');
  assert.deepEqual(projects.setProjectGitGraphRepoConfig('hg:p1', repo).args, [repo, {}]);
  assert.deepEqual(projects.trustProjectGitGraphRepoConfig('hg:p1', repo, 1).args, [repo, true]);
  assert.equal(projects.exportProjectGitGraphRepoConfig('hg:p1', repo).name, 'exportGitGraphRepoConfig');
  assert.deepEqual(projects.setProjectGitGraphAvatarsSelfHostedGitLabHost('hg:p1', repo, null).args, [repo, null]);
  assert.deepEqual(projects.projectGitGraphAvatarUrl('hg:p1', repo, 'a@b.c').args, [repo, 'a@b.c']);

  const pushed = await projects.runProjectGitGraphAction('hg:p1', repo, 'pushBranch', { remote: 'default', name: 'x' });
  assert.equal(typeof pushed, 'object');
  const fetched = await projects.runProjectGitGraphAction('hg:p1', repo, 'fetchAllRemotes');
  assert.equal(typeof fetched, 'object');
  assert.match((await projects.runProjectGitGraphAction('hg:p1', repo, '')).error, /./);
  assert.deepEqual(projects.cancelProjectGitGraphAction('hg:p1', repo, 'pushBranch'), { ok: true, cancelled: false });
  assert.deepEqual(projects.cancelProjectGitGraphAction('hg:p1', repo), { ok: true, cancelled: false });
  assert.equal(
    vcs.sent.every(([channel]) => channel.startsWith('git-graph-')),
    true,
  );
});

test('each folder is watched by the watcher of its kind', { skip }, async (t) => {
  const { at, db } = world(t);
  const vcs = wired(db);
  t.after(() => hgGraph.stopAllRepoWatches());
  await vcs.watchRepo(at('attached'));
  assert.deepEqual(vcs.gitWatched, []);
  vcs.stopWatches();
  await vcs.watchRepo(at('plain'));
  fs.mkdirSync(path.join(at('attached'), '.git'));
  await vcs.watchRepo(at('attached'));
  assert.deepEqual(vcs.gitWatched, [at('plain'), at('attached')]);
});

test('a repository hg cannot read gets no badge', { skip }, async (t) => {
  const { at, db } = world(t);
  const { projects } = wired(db);
  fs.writeFileSync(path.join(at('attached'), '.hg', 'requires'), 'something-unknown\n');
  assert.deepEqual(await projects.folderGitInfo(at('attached')), { git: false });
});
