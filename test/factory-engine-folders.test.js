// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders of a project in the engine (src/main/factory/engine-folders.ts, engine-steps.ts, engine-actions.ts): the base
// branch a job starts from, the folder views of the state, the submodules of a new worktree and the escalations about them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRig } = require('../testing/factory-engine-rig');
const { defaultFolderSettings } = require('../src/common/factory/settings.ts');
const BUILT_IN = require('../src/common/factory/protected-paths.ts').builtInProtectedPaths();

const tick = () => new Promise((resolve) => setImmediate(resolve));
const MINUTE = 60 * 1000;

/** The engine, with the base branch git says for each folder. */
function rigWithBases(bases, settings = {}) {
  const h = createRig();
  h.enable(settings);
  h.deps.gitOps.defaultBranch = async (dir) => {
    h.calls.push(['defaultBranch', dir]);
    return bases[dir] ?? 'main';
  };
  return h;
}

test('a job starts from the base branch the folder has when none is set, and from the one that is set otherwise', async () => {
  const h = rigWithBases(
    { '/repo': 'master' },
    {
      folders: {
        '/repo': { ...defaultFolderSettings(), checkCommand: 'npm test' },
        '/set': { ...defaultFolderSettings(), checkCommand: 'npm test', baseBranch: 'develop' },
      },
    },
  );
  h.item('todo:a');
  h.item('todo:b', { folder: '/set' });
  h.deps.projectFolders = () => ['/repo', '/set'];
  assert.deepEqual(await h.engine.enqueue(h.P, ['todo:a', 'todo:b'], { level: 'spec' }), { ok: true, jobs: ['001-item-a', '002-item-b'] });
  assert.equal(h.get('001-item-a').baseBranch, 'master');
  assert.equal(h.get('002-item-b').baseBranch, 'develop');
  assert.deepEqual(h.names('defaultBranch'), [['defaultBranch', '/repo']], 'a base that is set is not looked for');
  await h.settle();
  // the worktree starts from the detected base, on the remote
  assert.equal(h.names('addWorktree')[0][1].startPoint, 'origin/master');
  assert.deepEqual(h.names('fetch')[0], ['fetch', '/repo', ['master']]);
  h.cleanup();
});

test('a folder with no settings of its own is detected too, and a git that cannot be asked falls back to main with a log line', async () => {
  const h = rigWithBases({}, { folders: {} });
  h.item('todo:a');
  h.deps.gitOps.defaultBranch = async () => {
    throw new Error('git is gone');
  };
  await h.engine.enqueue(h.P, ['todo:a'], { level: 'spec' });
  assert.equal(h.get('001-item-a').baseBranch, 'main');
  assert.deepEqual(h.logs(), ['factory: base branch of /repo: git is gone']);
  h.deps.gitOps.defaultBranch = async () => {
    throw 'plain text';
  };
  h.item('todo:b');
  await h.engine.enqueue(h.P, ['todo:b'], { level: 'spec' });
  assert.equal(h.get('002-item-b').baseBranch, 'main');
  assert.equal(h.logs()[1], 'factory: base branch of /repo: plain text');
  h.cleanup();
});

test('the state shows the default folder in use and the folders with what was found, read in the background and kept for a minute', async () => {
  const h = rigWithBases({ '/repo': 'master' });
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'axiboard-folders-'));
  fs.writeFileSync(path.join(dir, 'Cargo.toml'), '');
  fs.writeFileSync(path.join(dir, '.gitmodules'), '');
  h.deps.projectFolders = () => ['/repo', dir];
  const first = h.engine.state(h.P);
  assert.equal(first.defaultFolder, '/repo');
  assert.deepEqual(first.folders, [], 'the first state does not wait for git');
  const emitted = h.names('emit').length;
  await tick();
  assert.equal(h.names('emit').length, emitted + 1, 'the state is sent again when the folders are read');
  const { folders } = h.engine.state(h.P);
  assert.deepEqual(folders, [
    { path: '/repo', baseBranch: 'master', baseAuto: true, checkCommand: 'npm test', checkAuto: false, submodules: false, builtInPaths: BUILT_IN, reviewSwitches: true, screenshots: true },
    { path: dir, baseBranch: 'main', baseAuto: true, checkCommand: 'cargo test', checkAuto: true, submodules: true, builtInPaths: BUILT_IN, reviewSwitches: true, screenshots: true },
  ]);
  // kept for a minute, whatever the number of state calls
  for (let i = 0; i < 5; i += 1) h.engine.state(h.P);
  await tick();
  assert.equal(h.names('defaultBranch').length, 2);
  assert.equal(h.names('emit').length, emitted + 1);
  // after a minute they are read again; nothing changed, so the state is not sent again
  h.clock.t += MINUTE;
  h.engine.state(h.P);
  await tick();
  assert.equal(h.names('defaultBranch').length, 4);
  assert.equal(h.names('emit').length, emitted + 1);
  fs.rmSync(dir, { recursive: true, force: true });
  h.cleanup();
});

test('a change of the folder settings or of the folders is read at once, and a read that runs is not started twice', async () => {
  const h = rigWithBases({ '/repo': 'master' });
  h.engine.state(h.P);
  h.engine.state(h.P);
  await tick();
  assert.equal(h.names('defaultBranch').length, 1, 'two calls while it reads: one read');
  assert.equal(h.engine.state(h.P).folders[0].baseBranch, 'master');
  h.engine.saveSettings(h.P, { folders: { '/repo': { baseBranch: 'develop', checkCommand: 'make ci' } } });
  h.engine.state(h.P);
  await tick();
  assert.deepEqual(h.engine.state(h.P).folders, [{ path: '/repo', baseBranch: 'develop', baseAuto: false, checkCommand: 'make ci', checkAuto: false, submodules: false, builtInPaths: BUILT_IN, reviewSwitches: true, screenshots: true }]);
  h.deps.projectFolders = () => ['/repo', '/second'];
  h.engine.state(h.P);
  await tick();
  assert.deepEqual(
    h.engine.state(h.P).folders.map((folder) => folder.path),
    ['/repo', '/second'],
  );
  // a project with no git folder has none to show
  h.deps.projectFolders = () => [];
  h.engine.state(h.P);
  await tick();
  assert.deepEqual(h.engine.state(h.P).folders, []);
  h.cleanup();
});

test('a read of the folders that fails is logged', async () => {
  const h = rigWithBases({});
  h.deps.emit = () => {
    throw new Error('window is gone');
  };
  h.engine.state(h.P);
  await tick();
  assert.deepEqual(h.logs(), ['factory: folders of p1: window is gone']);
  assert.equal(h.engine.state(h.P).folders.length, 1, 'what was read stays');
  h.cleanup();
});

/** The rig, with a worktree that has these files once it is added. */
function rigWithTree(files) {
  const h = createRig();
  h.enable({ level: 'spec' });
  h.state.repo = null;
  h.state.preflight = () => ({ ok: true, local: true, maxLevel: 'pr', repo: null, items: [] });
  const add = h.deps.gitOps.addWorktree;
  h.deps.gitOps.addWorktree = async (spec) => {
    fs.mkdirSync(spec.path, { recursive: true });
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(spec.path, name), text);
    return add(spec);
  };
  return h;
}

test('the submodules of a new worktree are checked out when the repository has a .gitmodules file, and only then', async () => {
  const withModules = rigWithTree({ '.gitmodules': '[submodule "lib"]\n' });
  await withModules.engine.enqueue(withModules.P, [withModules.item('todo:a').key]);
  await withModules.settle();
  const job = withModules.get('001-item-a');
  assert.equal(job.stage, 'needs-human');
  assert.deepEqual(withModules.names('initSubmodules'), [['initSubmodules', job.worktree]]);
  withModules.cleanup();

  const without = rigWithTree({ 'a.txt': 'x' });
  await without.engine.enqueue(without.P, [without.item('todo:a').key]);
  await without.settle();
  assert.equal(without.get('001-item-a').stage, 'needs-human');
  assert.deepEqual(without.names('initSubmodules'), []);
  without.cleanup();
});

test('a worktree whose submodules cannot be checked out is removed, and the job says why', async () => {
  const h = rigWithTree({ '.gitmodules': '' });
  h.deps.gitOps.initSubmodules = async () => {
    throw new Error('git submodule update failed: no access');
  };
  await h.engine.enqueue(h.P, [h.item('todo:a').key]);
  await h.settle();
  const job = h.get('001-item-a');
  assert.equal(job.stage, 'needs-human');
  assert.equal(job.humanReason, 'error');
  assert.match(job.error, /no access/);
  // The tree and its branch are removed at once, though no job names them yet: a reject would have nothing to find.
  const [removal] = h.names('removeWorktree');
  const [added] = h.names('addWorktree');
  assert.equal(h.names('removeWorktree').length, 1);
  assert.equal(removal[2], added[1].path);
  assert.equal(removal[3].deleteBranch, added[1].branch);
  assert.equal(job.worktree, undefined);
  assert.equal(job.branch, undefined);
  h.cleanup();
});

/** A job at the approval of an approved change, with what the git commands say of it. */
async function approveWith({ changes = [], pkg = {}, moved = [] }) {
  const h = createRig();
  h.enable();
  h.deps.gitOps.changes = async () => changes;
  h.deps.gitOps.packageChanges = async () => ({ dependencies: false, scripts: false, version: false, sharedRef: false, ...pkg });
  h.deps.gitOps.submoduleChanges = async () => moved;
  h.job({ stage: 'approve', round: 1, worktree: '/wt/job', branch: 'job/001-job' });
  await h.settle();
  const job = h.get('001-job');
  h.cleanup();
  return job;
}

test('a submodule that moves to another commit sends an approved change to the person', async () => {
  const job = await approveWith({ moved: ['vendor/lib'] });
  assert.equal(job.stage, 'needs-human');
  assert.equal(job.humanReason, 'escalation');
  assert.equal(job.question, 'This change needs a person: A submodule moves to another commit.');
  assert.equal((await approveWith({ moved: [] })).stage, 'pr-ready');
});

test('shared/ and companion/ in one job, and a change of the sharedRef pin, send an approved change to the person', async () => {
  const both = await approveWith({
    changes: [
      { status: 'M', path: 'shared/src/a.ts' },
      { status: 'M', path: 'companion/src/b.ts' },
    ],
  });
  assert.equal(both.stage, 'needs-human');
  assert.match(both.question, /The change touches shared\/ and companion\/ together/);
  const pin = await approveWith({ pkg: { sharedRef: true } });
  assert.equal(pin.stage, 'needs-human');
  assert.equal(pin.question, 'This change needs a person: The pin of shared/ (sharedRef) changes.');
});

test('an issue is built in the folder of the repository it was read from: another folder is refused, the same one or none is not', async () => {
  const h = createRig();
  h.enable();
  h.deps.projectFolders = () => ['/repo', '/other'];
  h.item('issue:12', { folder: '/repo' });
  h.item('todo:a');
  const refused = await h.engine.enqueue(h.P, ['issue:12'], { folder: '/other', level: 'spec' });
  assert.match(refused.error, /^issue:12 belongs to the repository of the project's default folder/);
  assert.deepEqual(h.engine.state(h.P).jobs, [], 'nothing was queued');
  assert.equal((await h.engine.enqueue(h.P, ['issue:12'], { folder: '/repo', level: 'spec' })).ok, true);
  h.deps.store.saveJob({ ...h.get('001-item-12'), stage: 'rejected' });
  assert.equal((await h.engine.enqueue(h.P, ['issue:12'], { level: 'spec' })).ok, true);
  const mixed = await h.engine.enqueue(h.P, ['todo:a'], { folder: '/other', level: 'spec' });
  assert.equal(mixed.ok, true, 'a todo may go to any folder of the project');
  assert.equal(h.get(mixed.jobs[0]).folder, '/other');
  assert.equal(
    h.engine
      .state(h.P)
      .jobs.filter((job) => job.item.key === 'issue:12')
      .every((job) => job.folder === '/repo'),
    true,
  );
  h.cleanup();
});
