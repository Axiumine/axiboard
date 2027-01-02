// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// add_project_folder over testing/manage-app.js, with folders that are really there.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const srcPaths = require('../testing/paths');
const { createManageApp, createWorld } = require('../testing/manage-app');
const { createAddProjectFolder } = require(srcPaths.file('src/main/manage/add-project-folder'));

const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-folders-')));
after(() => fs.rmSync(base, { recursive: true, force: true }));
const dir = (name) => {
  const folder = path.join(base, name);
  fs.mkdirSync(folder, { recursive: true });
  return folder;
};
const one = dir('one');
const two = dir('two');

function appWith() {
  const world = createWorld();
  Object.assign(world.handlers, {
    'create-project': ({ name }) => ({ project: { id: 'new', name }, errors: [] }),
    'attach-project-folder': () => ({ ok: true }),
  });
  world.reply = () => true;
  return { ...createManageApp(world), sent: (channel) => world.asked.filter(([name]) => name === channel) };
}

test('a project is made after a yes to its name and real folders, and no .env is copied', async () => {
  const { use, world, sent } = appWith();
  const link = path.join(base, 'link');
  fs.symlinkSync(one, link);
  const done = await use('add_project_folder', { op: 'create_project', name: ' Tools ', folders: [{ path: link }, { path: two, mode: 'worktree', branch: 'next' }] });
  assert.deepEqual(done.project, { id: 'new', name: 'Tools' });
  assert.deepEqual(sent('create-project'), [
    [
      'create-project',
      {
        name: 'Tools',
        folders: [
          { path: one, mode: 'in-place' },
          { path: two, mode: 'worktree', branch: 'next' },
        ],
      },
    ],
  ]);
  const [question] = world.questions;
  assert.equal(question.title, 'Create the project "Tools"');
  assert.deepEqual(question.details.map((row) => [row.label, row.value]).slice(0, 2), [
    ['Folder', one],
    ['New worktree of', `${two} on the branch "next"`],
  ]);
  assert.match(question.details.at(-1).value, /will trust these folders in every account/);
  const row = world.changes.get(done.changeId);
  assert.deepEqual([row.op, row.targetType, row.confirmed, row.after], ['create_project', 'project', true, { folders: [one, two] }]);
});

test('a project with no folder, and one whose folders were not all attached', async () => {
  const { use, world } = appWith();
  world.handlers['create-project'] = () => ({ project: { id: 'new' }, errors: ['two: not a repository'] });
  assert.deepEqual((await use('add_project_folder', { op: 'create_project', name: 'Empty' })).notAttached, ['two: not a repository']);
  world.handlers['create-project'] = () => ({ project: { id: 'new' } });
  assert.equal((await use('add_project_folder', { op: 'create_project', name: 'Bare' })).notAttached, undefined);
  world.handlers['create-project'] = () => ({ error: 'There is a project of this name.' });
  await assert.rejects(use('add_project_folder', { op: 'create_project', name: 'App' }), /There is a project of this name/);
});

test('folders are attached one at a time, and one that fails says why', async () => {
  const { use, refused, world } = appWith();
  world.handlers['attach-project-folder'] = (id, folder) => (folder.path === two ? { error: 'taken' } : { ok: true });
  const done = await use('add_project_folder', { op: 'attach_folder', project: 'shop', folders: [{ path: one }, { path: two }] });
  assert.deepEqual([done.attached, done.notAttached], [[one], [`${two}: taken`]]);
  assert.equal(world.changes.get(done.changeId).op, 'attach_folder');
  assert.equal((await use('add_project_folder', { op: 'attach_folder', project: 'Shop', folders: [{ path: one }] })).notAttached, undefined);
  assert.equal(await refused('add_project_folder', { op: 'attach_folder', project: 'Shop', folders: [{ path: two }] }), `${two}: taken`);
});

test('a worktree that is there although its hook failed is attached, and the answer says it', async () => {
  const { use, world } = appWith();
  world.handlers['create-project'] = () => ({ project: { id: 'new' }, errors: [], warnings: ['two: the hook failed'] });
  const made = await use('add_project_folder', { op: 'create_project', name: 'Hooked' });
  assert.deepEqual([made.warnings, made.notAttached], [['two: the hook failed'], undefined]);
  world.handlers['attach-project-folder'] = () => ({ ok: true, warning: 'the hook failed' });
  const done = await use('add_project_folder', { op: 'attach_folder', project: 'shop', folders: [{ path: one, mode: 'worktree' }] });
  assert.deepEqual([done.attached, done.warnings], [[one], [`${one}: the hook failed`]]);
});

test('what is refused before the user is asked', async () => {
  const { refused, world } = appWith();
  const attach = (more) => refused('add_project_folder', { op: 'attach_folder', project: 'Shop', ...more });
  const create = (more) => refused('add_project_folder', { op: 'create_project', ...more });
  assert.equal(await create({}), '"create_project" needs "name".');
  assert.equal(await create({ name: '  ' }), '"create_project" needs "name".');
  assert.match(await create({ name: 'a\nb' }), /name/);
  assert.equal(await refused('add_project_folder', { op: 'attach_folder' }), '"attach_folder" needs "project".');
  assert.equal(await refused('add_project_folder', { op: 'attach_folder', project: 'none' }), 'No project named "none".');
  assert.equal(await attach({}), '"attach_folder" needs "folders".');
  assert.equal(await attach({ folders: [{ path: 'here' }] }), 'A folder "path" must be absolute.');
  assert.equal(await attach({ folders: [{ path: path.join(base, 'none') }] }), `There is no folder at ${path.join(base, 'none')}.`);
  fs.writeFileSync(path.join(base, 'file'), '');
  assert.equal(await attach({ folders: [{ path: path.join(base, 'file') }] }), `There is no folder at ${path.join(base, 'file')}.`);
  for (const wide of [os.homedir(), path.dirname(os.homedir()), path.parse(base).root]) assert.match(await attach({ folders: [{ path: wide }] }), /too wide to attach/);
  assert.deepEqual(world.questions, []);
});

test('a folder that changed while the user was asked is not attached', async () => {
  const { refused, world, sent } = appWith();
  const gone = dir('gone');
  world.reply = () => {
    fs.rmdirSync(gone);
    return true;
  };
  assert.equal(await refused('add_project_folder', { op: 'attach_folder', project: 'Shop', folders: [{ path: gone }] }), 'A folder changed after the user was asked, so nothing was done.');
  assert.deepEqual(sent('attach-project-folder'), []);
});

test('a home folder that is not there still keeps what is above it out', async () => {
  const add = createAddProjectFolder({
    app: { ask: () => ({}) },
    projects: { listProjects: () => [] },
    askUser: async () => {},
    record: () => 1,
    refuse: (message) => {
      throw new Error(message);
    },
    home: () => path.join(base, 'one', 'no-home'),
  });
  await assert.rejects(add({ id: 'lead' }, { op: 'create_project', name: 'x', folders: [{ path: one }] }), /too wide/);
});

test('the home folder and what is above it are refused by another path too', async () => {
  const home = dir(path.join('disk', 'Users', 'me'));
  const other = dir('volume');
  // A second way to the same folders, which the real path does not undo: as a firmlink of macOS.
  fs.symlinkSync(path.dirname(home), path.join(other, 'Users'));
  const add = createAddProjectFolder({
    app: { ask: () => ({}) },
    projects: { listProjects: () => [] },
    askUser: async () => {},
    record: () => 1,
    refuse: (message) => {
      throw new Error(message);
    },
    home: () => home,
  });
  await assert.rejects(add({ id: 'lead' }, { op: 'create_project', name: 'x', folders: [{ path: other }] }), /too wide/);
});

test('a caller outside every project attaches a folder, and the log says it has none', async () => {
  const { world, use } = appWith();
  world.rows.get('lead').projectId = null;
  for (const session of [world.cached.get('lead'), world.live.get('lead')]) session.projectPath = '/tmp/loose';
  const done = await use('add_project_folder', { op: 'attach_folder', project: 'Shop', folders: [{ path: one }] });
  assert.equal(world.changes.get(done.changeId).projectId, null);
});
