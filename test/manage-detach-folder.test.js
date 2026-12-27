// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// detach_project_folder over testing/manage-app.js, with folders that are really there.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const srcPaths = require('../testing/paths');
const { createManageApp, createWorld } = require('../testing/manage-app');
const { createDetachProjectFolder } = require(srcPaths.file('src/main/manage/detach-project-folder'));
const { presenceOf, SYSTEM_MOUNTS } = require(srcPaths.file('src/main/manage/folder-presence'));

const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-detach-')));
after(() => fs.rmSync(base, { recursive: true, force: true }));
const at = (name) => path.join(base, name);
const dir = (name) => {
  fs.mkdirSync(at(name), { recursive: true });
  return at(name);
};

/** An app where "Shop" has these folders, and detaching one takes it off. */
function appWith(paths, mode = 'in-place') {
  const world = createWorld();
  world.folders.shop = paths.map((folder) => ({ path: folder, mode }));
  world.handlers['detach-project-folder'] = (id, folder) => {
    world.folders[id] = world.folders[id].filter((row) => row.path !== folder);
    return { ok: true };
  };
  world.reply = () => true;
  return { ...createManageApp(world), sent: () => world.asked.filter(([name]) => name === 'detach-project-folder') };
}

const rows = (question) => question.details.slice(0, -1).map((row) => [row.label, row.value]);
const UNTOLD = 'cannot tell whether it is gone: its disk may not be mounted, or it cannot be read';

test('the folders that are gone are detached after one yes, and the log keeps their paths', async () => {
  const there = dir('there');
  const gone = at('gone');
  const { use, world, sent } = appWith([there, gone]);
  const done = await use('detach_project_folder', { project: 'shop', missing: true });
  assert.deepEqual([done.project, done.detached, done.notDetached], [{ id: 'shop', name: 'Shop' }, [gone], []]);
  assert.deepEqual(sent(), [['detach-project-folder', 'shop', gone]]);
  assert.equal(world.questions.length, 1);
  assert.equal(world.questions[0].title, 'Detach folders from the project "Shop"');
  assert.deepEqual(rows(world.questions[0]), [['Folder that no longer exists', gone]]);
  assert.match(world.questions[0].details.at(-1).value, /Nothing on disk is deleted/);
  const row = world.changes.get(done.changeId);
  assert.deepEqual([row.op, row.targetProjectId, row.confirmed, row.before, row.after], ['detach_folder', 'shop', true, { folders: [gone] }, {}]);
});

test('a folder that is there is detached when it is named, and stays on disk with its worktree', async () => {
  const tree = dir('tree');
  const { use, world, sent } = appWith([tree], 'worktree');
  const done = await use('detach_project_folder', { project: 'Shop', folders: [tree, tree] });
  assert.deepEqual(done.detached, [tree]);
  assert.deepEqual(rows(world.questions[0]), [['Folder', tree]]);
  // No options: removeWorktree is never asked for.
  assert.deepEqual(sent(), [['detach-project-folder', 'shop', tree]]);
  assert.ok(fs.statSync(tree).isDirectory());
});

test('a path that is not attached is said, and the others are still detached', async () => {
  const one = dir('one');
  const { use, world } = appWith([one]);
  const done = await use('detach_project_folder', { project: 'Shop', folders: [at('other'), one] });
  assert.deepEqual([done.detached, done.notDetached], [[one], [`${at('other')}: not attached to this project`]]);
  assert.equal(world.questions.length, 1);
  const none = await use('detach_project_folder', { project: 'Shop', folders: [one] });
  assert.deepEqual([none.detached, none.changeId, world.questions.length], [[], undefined, 1]);
});

test("the caller's own project when none is named, and nothing is asked when nothing is gone", async () => {
  const { use, world } = appWith([]);
  world.folders.app = [{ path: dir('own'), mode: 'in-place' }];
  const done = await use('detach_project_folder', { missing: true });
  assert.deepEqual(done, { project: { id: 'app', name: 'App' }, detached: [], notDetached: [] });
  assert.deepEqual(world.questions, []);
});

test('a folder on a disk that is not mounted, or behind a link to nothing, is not counted as gone', async () => {
  const away = at(path.join('disk-out', 'project'));
  const link = at('link');
  fs.symlinkSync(at('nowhere'), link);
  const { use, world } = appWith([away, link]);
  const done = await use('detach_project_folder', { project: 'Shop', missing: true });
  assert.deepEqual([done.detached, done.notDetached], [[], [`${away}: ${UNTOLD}`, `${link}: ${UNTOLD}`]]);
  assert.deepEqual(world.questions, []);
  await use('detach_project_folder', { project: 'Shop', folders: [away] });
  assert.deepEqual(rows(world.questions[0]), [['Folder that cannot be reached', away]]);
});

test('what counts as gone', () => {
  const holder = dir('holder');
  const deep = path.join(holder, 'repos', 'x');
  assert.equal(presenceOf(deep, []), 'unknown');
  assert.equal(presenceOf(deep, [holder]), 'gone');
  assert.equal(presenceOf(deep, [at('disk-out')]), 'unknown');
  const file = at('file');
  fs.writeFileSync(file, '');
  assert.equal(presenceOf(file, []), 'there');
  // ENOTDIR, not ENOENT.
  assert.equal(presenceOf(path.join(file, 'x'), []), 'unknown');
  fs.symlinkSync(holder, at('to-holder'));
  assert.equal(presenceOf(at('to-holder'), []), 'there');
});

test('under a place where disks are mounted, a disk must be seen', () => {
  const volumes = dir('Volumes');
  const point = dir(path.join('Volumes', 'usb'));
  const inside = path.join(point, 'project');
  const mounts = (deviceOf) => ({ roots: [volumes], deviceOf });
  const mounted = mounts((folder) => (folder === point ? 2 : 1));
  assert.equal(presenceOf(inside, [], mounted), 'gone');
  // An empty mount point is on the disk of what holds it.
  assert.equal(
    presenceOf(
      inside,
      [point],
      mounts(() => 1),
    ),
    'unknown',
  );
  assert.equal(presenceOf(path.join(volumes, 'other-disk'), [], mounted), 'unknown');
  assert.equal(
    presenceOf(
      inside,
      [],
      mounts(() => {
        throw new Error('no access');
      }),
    ),
    'unknown',
  );
  assert.equal(SYSTEM_MOUNTS.deviceOf(base), fs.statSync(base).dev);
});

test('a no detaches nothing and logs nothing', async () => {
  const gone = at('gone-no');
  const { refused, world, sent } = appWith([gone]);
  world.reply = () => false;
  assert.equal(await refused('detach_project_folder', { project: 'Shop', missing: true }), 'The user said no, so nothing was done.');
  assert.deepEqual(sent(), []);
  assert.equal(world.changes, undefined);
});

test('fifty paths are listed in one question, and one more is refused', async () => {
  const paths = Array.from({ length: 50 }, (_, index) => at(`many-${index}`));
  const { use, refused, world } = appWith(paths);
  assert.equal(await refused('detach_project_folder', { project: 'Shop', folders: [...paths, at('more')] }), '"folders" must be a list of 1 to 50 absolute paths.');
  const done = await use('detach_project_folder', { project: 'Shop', folders: paths });
  assert.deepEqual(done.detached, paths);
  assert.equal(world.questions.length, 1);
  assert.deepEqual(
    rows(world.questions[0]).map(([, value]) => value),
    paths,
  );
});

test('what is refused before the user is asked', async () => {
  const { refused, world } = appWith([]);
  const detach = (args) => refused('detach_project_folder', args);
  const oneOfTwo = 'Give "folders" or "missing": true, one of the two.';
  assert.equal(await detach({ project: 'Shop' }), oneOfTwo);
  assert.equal(await detach({ project: 'Shop', missing: false }), oneOfTwo);
  assert.equal(await detach({ project: 'Shop', missing: true, folders: [at('a')] }), oneOfTwo);
  assert.equal(await detach({ project: 'Shop', folders: ['here'] }), 'A folder "path" must be absolute.');
  assert.equal(await detach({ project: 'none', missing: true }), 'No project named "none".');
  world.rows.get('lead').projectId = null;
  for (const session of [world.cached.get('lead'), world.live.get('lead')]) session.projectPath = '/tmp/loose';
  assert.equal(await detach({ missing: true }), 'This session is not in a project: name one with "project".');
  assert.deepEqual(world.questions, []);
});

test("what changed while the user was asked is left, and the handler's error is said", async () => {
  const back = at('back');
  const off = at('off');
  const bad = at('bad');
  const { use, world } = appWith([back, off, bad]);
  world.reply = () => {
    fs.mkdirSync(back);
    world.folders.shop = world.folders.shop.filter((row) => row.path !== off);
    return true;
  };
  world.handlers['detach-project-folder'] = () => ({ error: 'Project not found' });
  const done = await use('detach_project_folder', { project: 'Shop', missing: true });
  assert.deepEqual([done.detached, done.changeId], [[], undefined]);
  assert.deepEqual(done.notDetached, [`${back}: no longer known to be gone`, `${off}: not attached to this project`, `${bad}: Project not found`]);
});

test('the mounts of the system are used when none are given', async () => {
  const gone = at('gone-default');
  const detach = createDetachProjectFolder({
    app: { ask: () => ({ ok: true }) },
    projects: { listProjects: () => [{ id: 'p', name: 'P' }], listProjectFolders: () => [{ path: gone }] },
    reads: { projectOfSession: () => null },
    askUser: async () => {},
    record: () => 7,
    refuse: (message) => {
      throw new Error(message);
    },
  });
  assert.equal((await detach({ id: 'lead' }, { project: 'p', missing: true })).changeId, 7);
});
