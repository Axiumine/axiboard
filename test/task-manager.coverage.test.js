// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/task-manager.ts where test/task-manager.test.js does not go: output that grows past what is kept, a task in a WSL
// shell, compounds that run in sequence, a task stopped before its process exists, restarts, terminal sizes, the watch of
// the tasks file of a project, and the list of the tasks of several projects.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createTaskManager, taskKey } = require(srcPaths.file('task-manager'));

class FakeProcess {
  constructor() {
    this.dataListeners = [];
    this.exitListeners = [];
    this.writes = [];
    this.resizes = [];
  }
  onData(listener) { this.dataListeners.push(listener); }
  onExit(listener) { this.exitListeners.push(listener); }
  write(data) { this.writes.push(data); }
  resize(cols, rows) {
    if (this.failResize) throw new Error('the pty is gone');
    this.resizes.push([cols, rows]);
  }
  kill() { this.exit(0, 15); }
  output(data) { this.dataListeners.forEach((listener) => listener(data)); }
  exit(exitCode, signal = 0) { this.exitListeners.forEach((listener) => listener({ exitCode, signal })); }
}

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

const leaf = (label, extra = {}) => ({
  label, type: 'process', executable: 'node', args: [label], cwd: process.cwd(), env: {},
  useShell: false, dependsOn: [], dependsOrder: 'parallel', supported: true, ...extra,
});

function makeManager(tasks, extra = {}) {
  const spawns = [];
  const events = [];
  const logged = [];
  const manager = createTaskManager({
    pty: {
      spawn(executable, args, options) {
        const process = new FakeProcess();
        spawns.push({ executable, args, options, process });
        return process;
      },
    },
    loadProjectTasks: typeof tasks === 'function' ? tasks : () => tasks,
    getShellProfile: () => ({ id: 'test', path: '/bin/zsh', args: [] }),
    baseEnv: { PATH: '/usr/bin' },
    send: (...event) => events.push(event),
    log: { info() {}, warn: (...a) => logged.push(a.join(' ')), debug: (...a) => logged.push(a.join(' ')) },
    ...extra,
  });
  return { manager, spawns, events, logged };
}

test('output that grows past 256 KB keeps the end of it, not the first lines', async () => {
  const { manager, spawns } = makeManager([leaf('dev')]);
  manager.startTask('/project', 'dev');
  await nextTurn();
  const chunk = 'x'.repeat(100 * 1024);
  for (const mark of ['A', 'B', 'C', 'D']) spawns[0].process.output(mark + chunk);
  const { output } = manager.getRun('/project', 'dev');
  assert.ok(output.length <= 3 * (100 * 1024 + 1));
  assert.ok(output.startsWith('B') || output.startsWith('C'), 'the first chunk is gone');
  assert.ok(output.includes('D'), 'the last one stays');
});

test('a task in a WSL shell runs in the Linux path of its folder, and the shell itself starts in the project', async () => {
  const task = leaf('wsl', { cwd: 'C:\\Users\\me\\app' });
  const { manager, spawns } = makeManager([task], { getShellProfile: () => ({ path: 'wsl.exe', args: ['-d', 'Ubuntu'] }) });
  const original = fs.existsSync;
  fs.existsSync = (file) => file === 'C:\\Users\\me\\app' || original(file);
  try {
    manager.startTask('C:\\Users\\me', 'wsl');
    await nextTurn();
  } finally {
    fs.existsSync = original;
  }
  assert.equal(spawns[0].executable, 'wsl.exe');
  assert.deepEqual(spawns[0].args.slice(0, 4), ['--cd', '/mnt/c/Users/me/app', '-d', 'Ubuntu']);
  assert.equal(spawns[0].options.cwd, 'C:\\Users\\me');
});

test('a compound in sequence starts each dependency when the one before has ended, and does not wait for a background one', async () => {
  const tasks = [
    leaf('one'), leaf('watch', { isBackground: true }), leaf('two'),
    { label: 'all', type: 'compound', dependsOn: ['one', 'watch', 'two'], dependsOrder: 'sequence', supported: true },
  ];
  const { manager, spawns } = makeManager(tasks);
  manager.startTask('/project', 'all');
  await nextTurn();
  assert.deepEqual(spawns.map((spawn) => spawn.args.at(-1)), ["'node' 'one'"]);
  spawns[0].process.exit(0);
  await nextTurn();
  assert.deepEqual(spawns.map((spawn) => spawn.args.at(-1)), ["'node' 'one'", "'node' 'watch'", "'node' 'two'"], 'the background one is not waited for');
  spawns[2].process.exit(0);
  spawns[1].process.exit(0);
  await nextTurn();
  assert.equal(manager.getRun('/project', 'all').state, 'exited');
});

test('a compound stopped while it is in sequence starts nothing more', async () => {
  const tasks = [leaf('one'), leaf('two'), { label: 'all', type: 'compound', dependsOn: ['one', 'two'], dependsOrder: 'sequence', supported: true }];
  const { manager, spawns } = makeManager(tasks);
  manager.startTask('/project', 'all');
  await nextTurn();
  assert.deepEqual(manager.stopTask('/project', 'all'), { ok: true });
  await nextTurn();
  assert.equal(spawns.length, 1);
  assert.equal(manager.getRun('/project', 'all').state, 'stopped');
});

test('a dependency that already runs, with output, shares it with the compound that wants it', async () => {
  const tasks = [leaf('api'), { label: 'all', type: 'compound', dependsOn: ['api'], dependsOrder: 'parallel', supported: true }];
  const { manager, spawns } = makeManager(tasks);
  manager.startTask('/project', 'api');
  await nextTurn();
  spawns[0].process.output('api ready\r\n');
  manager.startTask('/project', 'all');
  await nextTurn();
  assert.equal(spawns.length, 1, 'it is not started again');
  assert.match(manager.getRun('/project', 'all').output, /api ready/);
});

test('a task stopped before its process exists, and a compound stopped before it has children, end as stopped', async () => {
  const tasks = [leaf('dev'), { label: 'empty', type: 'compound', dependsOn: [], dependsOrder: 'parallel', supported: true }];
  const { manager, spawns } = makeManager(tasks);
  manager.startTask('/project', 'dev');
  assert.deepEqual(manager.stopTask('/project', 'dev'), { ok: true });
  await nextTurn();
  assert.equal(manager.getRun('/project', 'dev').state, 'stopped');
  assert.equal(spawns.length, 0, 'it was never started');
  assert.deepEqual(manager.stopTask('/project', 'dev'), { ok: false, error: 'Task is not running' });

  manager.startTask('/project', 'empty');
  assert.deepEqual(manager.stopTask('/project', 'empty'), { ok: true });
  assert.equal(manager.getRun('/project', 'empty').state, 'stopped');
});

test('a process that cannot be stopped is said in the log, and the task is stopped all the same', async () => {
  const { manager, spawns, logged } = makeManager([leaf('dev')]);
  manager.startTask('/project', 'dev');
  await nextTurn();
  spawns[0].process.kill = () => { throw new Error('EPERM'); };
  assert.deepEqual(manager.stopTask('/project', 'dev'), { ok: true });
  assert.ok(logged.some((line) => line.includes('[task] stop dev: EPERM')));
});

test('a restart stops a running task and starts it when it has ended; one that is not running just starts', async () => {
  const tasks = [leaf('dev'), leaf('other'), { label: 'all', type: 'compound', dependsOn: ['other'], dependsOrder: 'parallel', supported: true }];
  const { manager, spawns } = makeManager(tasks);
  assert.equal(manager.restartTask('/project', 'dev').running, true);
  await nextTurn();
  assert.deepEqual(manager.restartTask('/project', 'dev'), { ok: true, restarting: true });
  await nextTurn();
  await nextTurn();
  assert.equal(spawns.length, 2, 'started again after the first one ended');
  assert.equal(manager.getRun('/project', 'dev').state, 'running');

  manager.startTask('/project', 'all');
  await nextTurn();
  assert.deepEqual(manager.restartTask('/project', 'all'), { ok: true, restarting: true });
  await nextTurn();
  await nextTurn();
  assert.equal(manager.getRun('/project', 'all').state, 'running');
});

test('the size of the terminal reaches the running processes of a task and of its compound, and a process that fails to resize is left alone', async () => {
  const tasks = [leaf('api'), { label: 'all', type: 'compound', dependsOn: ['api'], dependsOrder: 'parallel', supported: true }];
  const { manager, spawns } = makeManager(tasks);
  manager.startTask('/project', 'all');
  await nextTurn();
  manager.resize('/project', 'all', 1, 0);
  assert.deepEqual(spawns[0].process.resizes, [[2, 1]], 'never under 2 columns and 1 row');
  manager.resize('/project', 'all', 100, 40);
  spawns[0].process.failResize = true;
  manager.resize('/project', 'all', 90, 30);
  manager.resize('/project', 'nothing', 90, 30);
  manager.sendInput('/project', 'nothing', 'x');
  spawns[0].process.exit(0);
  manager.resize('/project', 'api', 80, 24);
  assert.deepEqual(spawns[0].process.resizes, [[2, 1], [100, 40]], 'an ended process is not resized');
});

test('the tasks of several projects, each with its error when its file cannot be read', () => {
  const { manager } = makeManager((projectPath) => {
    if (projectPath === '/broken') throw new Error('tasks.json: bad');
    return [leaf('dev')];
  });
  const listed = manager.listTasksForProjects(['/good', '/broken']);
  assert.deepEqual(Object.keys(listed), ['/good', '/broken']);
  assert.equal(listed['/good'].tasks[0].label, 'dev');
  assert.equal(listed['/good'].error, null);
  assert.deepEqual([listed['/broken'].tasks, listed['/broken'].error], [[], 'tasks.json: bad']);
  assert.equal(taskKey('/p', 'x'), '/p\0x');
});

test('a folder that is not there is not watched, and a watch that cannot be made is said in the log', (t) => {
  const { manager, logged } = makeManager([leaf('dev')]);
  manager.listTasks('/no/such/folder/for/the/tasks');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'task-manager-cov-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, '.vscode'));
  t.mock.method(fs, 'watch', () => { throw new Error('ENOSPC: no watches left'); });
  manager.listTasks(root);
  assert.ok(logged.some((line) => line.includes(`could not watch ${root}: ENOSPC`)));
  manager.shutdown();
});

test('a change of the tasks file of a project, or of the one it inherits, is told once after 150 ms', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'task-manager-cov-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const parent = path.join(root, 'parent');
  const project = path.join(root, 'project');
  fs.mkdirSync(path.join(parent, '.vscode'), { recursive: true });
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(parent, '.vscode', 'tasks.json'), '{}');
  const watchers = [];
  const real = fs.watch;
  t.mock.method(fs, 'watch', (target, listener) => {
    const watcher = real(target, () => {});
    watchers.push({ target, listener, watcher });
    return watcher;
  });
  const { manager, events } = makeManager([leaf('dev')], { resolveWorktreeParent: () => parent });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  manager.listTasks(project);
  manager.listTasks(project);
  const targets = watchers.map((entry) => entry.target);
  assert.deepEqual(targets, [project, path.join(parent, '.vscode')], 'the project, and the folder of the file it inherits');
  const [projectWatch, parentWatch] = watchers;
  projectWatch.listener('rename', 'other.txt');
  parentWatch.listener('change', 'other.txt');
  t.mock.timers.tick(200);
  assert.equal(events.filter(([channel]) => channel === 'project-tasks-changed').length, 0, 'other files say nothing');
  fs.mkdirSync(path.join(project, '.vscode'));
  projectWatch.listener('rename', '.vscode');
  assert.equal(watchers.length, 3, 'the .vscode folder is watched when it appears');
  projectWatch.listener('rename', null);
  assert.equal(watchers.length, 3, 'once');
  parentWatch.listener('change', 'tasks.json');
  parentWatch.listener('change', null);
  watchers[2].listener('change', 'tasks.json');
  t.mock.timers.tick(150);
  assert.deepEqual(events.filter(([channel]) => channel === 'project-tasks-changed'), [['project-tasks-changed', project]]);
  manager.shutdown();
});

test('a task whose process cannot be started fails with the reason in its log, also inside a compound', async () => {
  const tasks = [leaf('dev'), { label: 'all', type: 'compound', dependsOn: ['dev'], dependsOrder: 'parallel', supported: true }];
  const { manager } = makeManager(tasks, { pty: { spawn() { throw new Error('posix_spawnp failed'); } } });
  manager.startTask('/project', 'dev');
  await nextTurn();
  const run = manager.getRun('/project', 'dev');
  assert.deepEqual([run.state, run.error], ['failed', 'posix_spawnp failed']);
  assert.match(run.output, /Task failed to start: posix_spawnp failed/);
  manager.startTask('/project', 'all');
  await nextTurn();
  await nextTurn();
  assert.equal(manager.getRun('/project', 'all').state, 'failed');
  assert.match(manager.getRun('/project', 'all').output, /Task failed: posix_spawnp failed/);
});

test('a tasks file that cannot be read, or a task that is not there, is kept as a failed run the log of which can be viewed', () => {
  const { manager } = makeManager(() => { throw new Error('tasks.json: bad'); });
  const run = manager.startTask('/project', 'dev');
  assert.deepEqual([run.state, run.error, run.virtual], ['failed', 'tasks.json: bad', false]);
  assert.match(run.output, /Task failed to start: tasks\.json: bad/);
});

test('a folder of .vscode that cannot be watched is said in the log, and the watch of the project stays', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'task-manager-cov-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, '.vscode'));
  const real = fs.watch;
  t.mock.method(fs, 'watch', (target, listener) => {
    if (String(target).endsWith('.vscode')) throw new Error('EMFILE: too many open files');
    return real(target, listener);
  });
  const { manager, logged } = makeManager([leaf('dev')]);
  manager.listTasks(root);
  assert.ok(logged.some((line) => line.includes('could not watch') && line.includes('EMFILE')));
  manager.shutdown();
});
