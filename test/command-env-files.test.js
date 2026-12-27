// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The local.sh files in front of a command run without a session (command-env-files.ts): a task of tasks.json and a
// worktree's post-create and pre-remove commands.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { commandEnvFiles, withEnvFiles } = require(srcPaths.file('src/main/command-env-files'));
const { createTaskManager } = require(srcPaths.file('task-manager'));
const worktrees = require(srcPaths.file('worktrees'));

const POSIX = { skip: process.platform === 'win32' && 'POSIX shell' };

/** A project with an attached folder and one nested in it, a folder outside them, and the local.sh files asked for. */
function world(t, withFiles = ['root', 'repo', 'nested']) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-env-files-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const dirs = { root: 'project', repo: 'repo', nested: 'repo/nested', outside: 'outside', other: 'other' };
  for (const [name, dir] of Object.entries(dirs)) {
    dirs[name] = path.join(base, dir);
    fs.mkdirSync(dirs[name], { recursive: true });
  }
  for (const name of withFiles) fs.writeFileSync(path.join(dirs[name], 'local.sh'), `ORDER="$ORDER ${name}"\n`);
  const projects = [
    { id: 'p1', root: dirs.root },
    { id: 'p2', root: dirs.other },
  ];
  const folders = [
    { projectId: 'p1', path: dirs.nested },
    { projectId: 'p1', path: dirs.repo },
  ];
  const db = { listProjects: () => projects, listAllProjectFolders: () => folders };
  const files = (...names) => names.map((name) => path.join(dirs[name], 'local.sh'));
  return { base, dirs, db, projects, folders, files };
}

test('the files are those a session of the folder sources, in the same order', (t) => {
  const { dirs, db, files } = world(t);
  assert.deepEqual(commandEnvFiles(db, dirs.root), files('root'));
  assert.deepEqual(commandEnvFiles(db, dirs.repo), files('root', 'repo'));
  assert.deepEqual(commandEnvFiles(db, dirs.nested), files('root', 'repo', 'nested'), 'the innermost last');
});

test('a file that is missing is left out, and a folder of no project has none', (t) => {
  const { dirs, db, files } = world(t, ['nested']);
  assert.deepEqual(commandEnvFiles(db, dirs.nested), files('nested'));
  assert.deepEqual(commandEnvFiles(db, dirs.outside), []);
});

test('a worktree made outside its repository counts as the repository folder', (t) => {
  const { dirs, db, folders, files } = world(t);
  assert.deepEqual(commandEnvFiles(db, dirs.outside, dirs.repo), files('root', 'repo'));
  assert.deepEqual(commandEnvFiles(db, dirs.outside, dirs.root), files('root'), 'of the project folder itself');
  folders.push({ projectId: 'p1', path: dirs.outside });
  fs.writeFileSync(path.join(dirs.outside, 'local.sh'), '');
  assert.deepEqual(commandEnvFiles(db, dirs.outside, dirs.repo), files('root', 'outside'), 'attached, its own file');
});

test('a folder that two projects have alike gets the files of neither', (t) => {
  const { dirs, db, folders } = world(t);
  folders.push({ projectId: 'p2', path: dirs.repo });
  assert.deepEqual(commandEnvFiles(db, dirs.repo), []);
});

test('the project whose own root the folder is comes before those that have it attached', (t) => {
  const { dirs, db, projects, folders, files } = world(t, ['root', 'other']);
  folders.push({ projectId: 'p2', path: dirs.root });
  assert.deepEqual(commandEnvFiles(db, dirs.root), files('root'));
  folders.push({ projectId: 'p1', path: dirs.other });
  assert.deepEqual(commandEnvFiles(db, dirs.other), files('other'), 'the other way round');
  projects.push({ id: 'p3', root: dirs.root });
  assert.deepEqual(commandEnvFiles(db, dirs.root), [], 'two projects with that root');
});

test('the command goes after the files, for a POSIX shell only; what cannot be read is left out', (t) => {
  const { dirs, db, files } = world(t, ['root']);
  assert.equal(withEnvFiles(db, '/bin/sh', 'make', { folder: dirs.root }), `set -a; . '${files('root')[0]}'; set +a; make`);
  assert.equal(withEnvFiles(db, 'cmd.exe', 'make', { folder: dirs.root }), 'make');
  t.mock.method(console, 'warn', () => {});
  assert.equal(withEnvFiles(undefined, '/bin/sh', 'make', { folder: dirs.root }), 'make');
  assert.equal(console.warn.mock.callCount(), 1);
});

test('a task of tasks.json sources the files of its project folder before it starts', async (t) => {
  const { dirs } = world(t, []);
  const spawns = [];
  const task = { label: 'dev', type: 'shell', executable: 'make', args: [], cwd: dirs.root, env: {}, dependsOn: [], dependsOrder: 'parallel', supported: true };
  const asked = [];
  const manager = createTaskManager({
    pty: {
      spawn: (file, args) => {
        spawns.push(args.at(-1));
        return { onData() {}, onExit() {}, kill() {} };
      },
    },
    loadProjectTasks: () => [task],
    getShellProfile: () => ({ path: '/bin/zsh', args: [] }),
    envFiles: (folder) => {
      asked.push(folder);
      return ['/demo/local.sh'];
    },
    log: { info() {}, warn() {} },
  });
  manager.startTask(dirs.root, 'dev');
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  assert.deepEqual(asked, [dirs.root]);
  assert.deepEqual(spawns, ["set -a; . '/demo/local.sh'; set +a; make"]);
});

test('a worktree hook sources the files too, also when one of their commands fails', POSIX, async (t) => {
  const { dirs, db } = world(t);
  fs.appendFileSync(path.join(dirs.root, 'local.sh'), 'false\n');
  const shell = process.env.SHELL;
  process.env.SHELL = '/bin/sh';
  t.after(() => {
    if (shell === undefined) delete process.env.SHELL;
    else process.env.SHELL = shell;
  });
  worktrees.init({ db, projects: {}, commandEnv: () => ({ PATH: process.env.PATH, HOME: dirs.outside }) });
  const ran = await worktrees.runUserCommand('echo "ran$ORDER"', dirs.outside, { AXIBOARD_MAIN_WORKTREE: dirs.nested });
  assert.equal(ran.ok, true, ran.output);
  assert.equal(ran.output, 'ran root nested');
});
