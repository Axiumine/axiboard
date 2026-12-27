// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/task-manager.ts, the branches the other tests leave: a manager made with nothing but a shell profile, errors that are
// not Errors, tasks with no env, no executable or no arguments, a variable a task takes away, output that comes back to a run
// that has it already, a compound that fails, stopped when a child has ended, and what is told of a run that started at time 0.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createTaskManager } = require(srcPaths.file('task-manager'));

class FakeProcess {
  constructor() {
    this.dataListeners = [];
    this.exitListeners = [];
    this.writes = [];
  }
  onData(listener) {
    this.dataListeners.push(listener);
  }
  onExit(listener) {
    this.exitListeners.push(listener);
  }
  write(data) {
    this.writes.push(data);
  }
  resize() {}
  kill() {
    this.exit(0, 15);
  }
  output(data) {
    this.dataListeners.forEach((listener) => listener(data));
  }
  exit(exitCode, signal = 0) {
    this.exitListeners.forEach((listener) => listener({ exitCode, signal }));
  }
}

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

const leaf = (label, extra = {}) => ({
  label,
  type: 'process',
  executable: 'node',
  args: [label],
  cwd: process.cwd(),
  env: {},
  useShell: false,
  dependsOn: [],
  dependsOrder: 'parallel',
  supported: true,
  ...extra,
});
const compound = (label, dependsOn) => ({ label, type: 'compound', dependsOn, dependsOrder: 'parallel', supported: true });

function makeManager(tasks, extra = {}) {
  const spawns = [];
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
    send: () => {},
    log: { info() {}, warn() {} },
    ...extra,
  });
  return { manager, spawns };
}

test('a manager made with a shell profile only reads the real tasks, and an empty folder has none to start', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'task-manager-branches-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const manager = createTaskManager({ getShellProfile: () => ({ path: '/bin/zsh' }) });
  const run = manager.startTask(root, 'build');
  assert.deepEqual([run.state, run.running], ['failed', false]);
  assert.match(run.error, /build/);
  assert.deepEqual(manager.listProcesses(), []);
  manager.shutdown();
});

test('an error that is not an Error is told as its text', () => {
  const { manager } = makeManager(() => {
    throw 'tasks file is locked';
  });
  const run = manager.startTask('/project', 'dev');
  assert.equal(run.error, 'tasks file is locked');
  assert.match(run.output, /Task failed to start: tasks file is locked/);
});

test('a task with no env gets the terminal variables, one that sets a variable to null or undefined takes it away, and the shell profile may have no arguments', async () => {
  const tasks = [leaf('plain', { env: undefined }), leaf('custom', { env: { KEEP: 'yes', DROP: null, LATER: undefined, PORT: 8080 } })];
  const { manager, spawns } = makeManager(tasks, {
    baseEnv: { PATH: '/usr/bin', DROP: 'base', LATER: 'base' },
    getShellProfile: () => ({ path: '/bin/zsh' }),
  });
  manager.startTask('/project', 'plain');
  manager.startTask('/project', 'custom');
  await nextTurn();
  const [plain, custom] = spawns.map((spawn) => spawn.options.env);
  assert.deepEqual(plain, { PATH: '/usr/bin', DROP: 'base', LATER: 'base', TERM: 'xterm-256color', COLORTERM: 'truecolor', FORCE_COLOR: '1' });
  assert.deepEqual(custom, { PATH: '/usr/bin', TERM: 'xterm-256color', COLORTERM: 'truecolor', FORCE_COLOR: '1', KEEP: 'yes', PORT: '8080' }, 'null and undefined both take a variable away');
  assert.deepEqual(spawns[0].args.slice(0, -1), ['-l', '-i', '-c'], 'a profile with no arguments adds none');
});

test('a task with no executable or no arguments is a command with only what it has', async () => {
  const tasks = [leaf('bare-shell', { type: 'shell', executable: undefined, args: undefined }), leaf('shell-args', { type: 'shell', executable: 'npm', args: ['run', 'dev'] }), leaf('bare-process', { executable: undefined, args: undefined }), leaf('no-args', { args: [] })];
  const { manager, spawns } = makeManager(tasks);
  for (const { label } of tasks) manager.startTask('/project', label);
  await nextTurn();
  assert.deepEqual(
    spawns.map((spawn) => spawn.args),
    [
      ['-l', '-i'],
      ['-l', '-i', '-c', "npm 'run' 'dev'"],
      ['-l', '-i', '-c', "''"],
      ['-l', '-i', '-c', "'node'"],
    ],
  );
});

test('output goes once to a run that two tasks send each other, so it does not go round', async () => {
  let tasks = [leaf('first'), compound('second', ['first'])];
  const { manager, spawns } = makeManager(() => tasks);
  manager.startTask('/project', 'second');
  await nextTurn();
  spawns[0].process.exit(0);
  tasks = [compound('first', ['second']), leaf('second')];
  manager.startTask('/project', 'first');
  await nextTurn();
  assert.equal(spawns.length, 2);
  spawns[1].process.output('hello\r\n');
  assert.equal(manager.getRun('/project', 'second').output, 'hello\r\n');
  assert.equal(manager.getRun('/project', 'first').output, 'hello\r\n');
});

test('a compound ends as failed when one of its tasks fails, and as exited when they all exit with 0', async () => {
  const { manager, spawns } = makeManager([leaf('api'), leaf('web'), compound('all', ['api', 'web'])]);
  manager.startTask('/project', 'all');
  await nextTurn();
  spawns[0].process.exit(0);
  spawns[1].process.exit(2);
  assert.equal(manager.getRun('/project', 'all').state, 'failed');
  assert.match(manager.getRun('/project', 'all').output, /\[Task exited with code 2]/);
  manager.startTask('/project', 'all');
  await nextTurn();
  spawns[2].process.exit(0);
  spawns[3].process.exit(0);
  assert.equal(manager.getRun('/project', 'all').state, 'exited');
});

test('stopping a compound leaves alone a task of it that has ended, and what is typed goes to the ones that run', async () => {
  const { manager, spawns } = makeManager([leaf('api'), leaf('web'), compound('all', ['api', 'web'])]);
  manager.startTask('/project', 'all');
  await nextTurn();
  spawns[1].process.exit(0);
  manager.sendInput('/project', 'all', 'rs\n');
  assert.deepEqual([spawns[0].process.writes, spawns[1].process.writes], [['rs\n'], []]);
  assert.deepEqual(manager.stopTask('/project', 'all'), { ok: true });
  assert.equal(manager.getRun('/project', 'api').state, 'stopped');
  assert.equal(manager.getRun('/project', 'web').state, 'exited');
  assert.equal(manager.getRun('/project', 'all').state, 'stopped');
});

test('a run that started at time 0 is listed with no start, and a process that cannot be killed does not stop the shutdown', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const { manager, spawns } = makeManager([leaf('dev')]);
  manager.startTask('/project', 'dev');
  await nextTurn();
  spawns[0].process.pid = 77;
  assert.deepEqual(
    manager.listProcesses().map(({ pid, startedAt }) => [pid, startedAt]),
    [[77, null]],
  );
  spawns[0].process.kill = () => {
    throw new Error('gone already');
  };
  assert.doesNotThrow(() => manager.shutdown());
});
