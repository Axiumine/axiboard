// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A task that goes on although it was stopped: that is said, and stopping it again kills it with all it started.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { createTaskManager } = require(srcPaths.file('task-manager'));

/** A program that ignores the hangup: only SIGKILL ends it, or on Windows, where it takes no signal, a second plain kill. */
class DeafProcess {
  constructor(pid, { windows = false, broken = false } = {}) {
    this.pid = pid;
    this.windows = windows;
    this.broken = broken;
    this.signals = [];
    this.exitListeners = [];
  }
  onData() {}
  onExit(listener) {
    this.exitListeners.push(listener);
  }
  write() {}
  resize() {}
  kill(signal) {
    this.signals.push(signal ?? 'plain');
    if (this.broken) throw new Error('no such process');
    if (this.windows && signal) throw new Error('Signals not supported on windows.');
    if (signal === 'SIGKILL' || (this.windows && this.signals.length > 2)) this.exit();
  }
  exit() {
    this.exitListeners.forEach((listener) => listener({ exitCode: 1, signal: 9 }));
  }
}

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

const processTask = (label) => ({ label, type: 'process', executable: 'node', args: [label], cwd: process.cwd(), env: {}, useShell: false, dependsOn: [], dependsOrder: 'parallel', supported: true });
const both = { label: 'all', type: 'compound', dependsOn: ['api', 'web'], dependsOrder: 'parallel', supported: true };

function makeManager(t, { programs = [{}], killTree } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const spawned = [];
  const warned = [];
  const manager = createTaskManager({
    pty: {
      spawn() {
        const options = programs[spawned.length % programs.length];
        const child = new DeafProcess('pid' in options ? options.pid : 100 + spawned.length, options);
        spawned.push(child);
        return child;
      },
    },
    loadProjectTasks: () => [processTask('api'), processTask('web'), both],
    getShellProfile: () => ({ id: 'test', path: '/bin/zsh', args: [] }),
    baseEnv: { PATH: '/usr/bin' },
    log: { info() {}, warn: (line) => warned.push(line) },
    ...(killTree && { killTree }),
  });
  const start = async (label = 'api') => {
    manager.startTask('/project', label);
    await nextTurn();
  };
  const stop = async (label = 'api') => {
    assert.deepEqual(manager.stopTask('/project', label), { ok: true });
    await nextTurn();
  };
  const run = (label = 'api') => manager.getRun('/project', label);
  const said = (label) => run(label).output.match(/The task did not stop\. Stop it again to kill it and all it started\./g)?.length ?? 0;
  return { manager, spawned, warned, start, stop, run, said };
}

test('a task that does not stop is said to after a moment, and stopped again it is killed with all it started', async (t) => {
  const killed = [];
  const { spawned, start, stop, run, said } = makeManager(t, { killTree: async (pid) => killed.push(pid) });
  await start();
  await stop();
  // Before it is said, another stop asks as the first did: a task that is ending is not cut short.
  await stop();
  t.mock.timers.tick(4999);
  assert.equal(said(), 0);
  t.mock.timers.tick(1);
  assert.equal(said(), 1);
  assert.equal(run().running, true);
  assert.deepEqual(spawned[0].signals, ['plain', 'plain']);
  await stop();
  assert.deepEqual(killed, [100]);
  assert.deepEqual(spawned[0].signals, ['plain', 'plain', 'SIGKILL']);
  assert.equal(run().state, 'stopped');
});

test('a task that ends in time says nothing, also when it was started again meanwhile', async (t) => {
  const { spawned, start, stop, run, said } = makeManager(t);
  await start();
  await stop();
  spawned[0].exit();
  t.mock.timers.tick(5000);
  assert.equal(said(), 0);
  await start();
  await stop();
  spawned[1].exit();
  await start();
  t.mock.timers.tick(5000);
  assert.deepEqual([said(), run().running, spawned.length], [0, true, 3]);
});

test('"stop all" kills the tasks that did not stop, those of a compound too', async (t) => {
  const killed = [];
  const { manager, spawned, start, run, said } = makeManager(t, { killTree: async (pid) => killed.push(pid) });
  await start('all');
  manager.stopAllTasks('/project');
  manager.stopAllTasks('/project');
  await nextTurn();
  assert.deepEqual(
    spawned.map((child) => child.signals),
    [['plain'], ['plain']],
  );
  t.mock.timers.tick(5000);
  assert.equal(said('all'), 2);
  manager.stopAllTasks('/project');
  await nextTurn();
  assert.deepEqual(killed.sort(), [100, 101]);
  assert.equal(run('all').state, 'stopped');
});

test('a tree that cannot be listed, a program that takes no signal and one with no pid are still ended', async (t) => {
  const programs = [{ windows: true }, { pid: undefined }];
  const killTree = async () => {
    throw new Error('no ps');
  };
  const { spawned, warned, start, stop, run } = makeManager(t, { programs, killTree });
  await start('api');
  await start('web');
  await stop('api');
  await stop('web');
  t.mock.timers.tick(5000);
  await stop('api');
  await stop('web');
  assert.deepEqual(spawned[0].signals, ['plain', 'SIGKILL', 'plain']);
  assert.deepEqual(spawned[1].signals, ['plain', 'SIGKILL']);
  assert.deepEqual(warned, ['[task] stop api: no ps']);
  assert.deepEqual([run('api').state, run('web').state], ['stopped', 'stopped']);
});

test('a kill that fails is logged, on the first stop and on the one that forces it', async (t) => {
  const { warned, start, stop, run } = makeManager(t, { programs: [{ broken: true }] });
  await start();
  await stop();
  t.mock.timers.tick(5000);
  await stop();
  assert.deepEqual(warned, ['[task] stop api: no such process', '[task] stop api: no such process']);
  assert.equal(run().running, true);
});
