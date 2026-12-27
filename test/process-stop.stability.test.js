// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager's Stop (process-monitor.ts stopTree, ipc/task-manager.ts)
// when `ps` fails: the owner is still stopped, what is known of the tree is
// still signalled, and the window is told what could not be done.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createProcessMonitor } = require(srcPaths.file('process-monitor'));
const { register } = require(srcPaths.file('ipc/task-manager'));

const TABLE = ['    1     0   1000   0.0 Ss   /sbin/launchd', '  100     1  20000   1.5 S    /bin/a', '  101   100  30000   1.5 S    /bin/b'].join('\n');

/** A monitor whose `ps` answers the table until its `failFrom`-th call, and fails from then on. */
function monitorWith(failFrom) {
  let calls = 0;
  const sent = [];
  const monitor = createProcessMonitor({
    platform: 'linux',
    exec: async () => {
      calls++;
      if (calls >= failFrom) throw new Error('ps: fork failed');
      return TABLE;
    },
    sleep: async () => {},
    kill: (pid, signal) => sent.push([pid, signal]),
  });
  return { monitor, sent };
}

test('a Stop when ps fails at once still stops the owner, and says that the rest could not be done', async () => {
  const { monitor, sent } = monitorWith(1);
  let stopped = 0;
  assert.deepEqual(
    await monitor.stopTree(100, () => {
      stopped += 1;
    }),
    { ok: false, error: 'Stopped it, but could not list what it started: ps: fork failed' },
  );
  assert.equal(stopped, 1);
  assert.deepEqual(sent, []);
});

test('a Stop when ps fails afterwards signals the root, which is known, and says what could not be checked', async () => {
  const { monitor, sent } = monitorWith(2);
  const result = await monitor.stopTree(100, () => {}, { graceMs: 1, termMs: 1 });
  assert.deepEqual(result, { ok: false, error: 'Stopped it, but could not check what was left of it: ps: fork failed' });
  assert.deepEqual(sent, [
    [100, 'SIGTERM'],
    [100, 'SIGKILL'],
  ]);
});

test('a Stop that can check the first time and not the second still ends with SIGKILL for the root', async () => {
  const { monitor, sent } = monitorWith(3);
  const result = await monitor.stopTree(100, () => {}, { graceMs: 1, termMs: 1 });
  assert.equal(result.ok, false);
  assert.deepEqual(sent, [
    [101, 'SIGTERM'],
    [100, 'SIGTERM'],
    [100, 'SIGKILL'],
  ]);
});

/** The Task Manager's handlers, with a process monitor that does as `stopTree` says. */
function handlers(stopTree) {
  const registered = new Map();
  const ipcMain = { handle: (channel, listener) => registered.set(channel, listener), on() {} };
  register(ipcMain, () => ({
    isProcessOwner: () => true,
    mainWindow: null,
    ownerRootPid: () => 4242,
    processMonitor: { stopTree, killInTree() {}, killTree() {} },
    taskManager: { stopTask() {} },
    ownedSession: () => ({ stopRequested: false, pty: { kill() {} } }),
  }));
  return registered;
}

test('a Stop that throws answers with the reason, as the window shows it, and a Stop that works answers as it did', async () => {
  const failing = handlers(async () => {
    throw new Error('the PTY is gone');
  });
  assert.deepEqual(await failing.get('stop-owner')({}, { kind: 'session', id: 's1' }), { ok: false, error: 'Could not stop it: the PTY is gone' });
  const working = handlers(async () => ({ ok: true, terminated: 0, killed: 0 }));
  assert.deepEqual(await working.get('stop-owner')({}, { kind: 'session', id: 's1' }), { ok: true, terminated: 0, killed: 0 });
});
