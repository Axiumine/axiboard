// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A run of the prompt improver (shell-run.ts runThroughShell) that is
// timed out or cancelled ends the whole tree of the shell and is over even
// when the tree keeps the pipes of the child open, so that the session is not
// "already being improved" for ever and the installers' queue goes on. Also
// kill-tree.ts, which does the ending.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { createPromptImprover } = require(srcPaths.file('prompt-improver'));
const { runThroughShell } = require(srcPaths.file('shell-run'));
const { endTree } = require(srcPaths.file('kill-tree'));

function fakeChild(options = {}) {
  const pid = 'pid' in options ? options.pid : 4242;
  const child = new EventEmitter();
  Object.assign(child, {
    pid,
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    stdin: Object.assign(new EventEmitter(), { end() {} }),
    killed: [],
    kill(signal) {
      child.killed.push(signal);
    },
  });
  return child;
}

const SPEC = { binary: 'claude', args: ['-p'], stdin: 'text', cwd: '/tmp', env: {}, timeoutMs: 100, launch: { shell: '/bin/zsh' } };

test('a run that times out ends the process group, politely and then for good, and is over when the pipes are still held', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sent = [];
  t.mock.method(process, 'kill', (pid, signal) => {
    sent.push([pid, signal]);
  });
  const child = fakeChild();
  const running = runThroughShell(SPEC, { spawn: () => child, platform: 'linux' });
  child.stdout.emit('data', 'half an answer');
  t.mock.timers.tick(100);
  assert.deepEqual(sent, [[-4242, 'SIGTERM']]);
  t.mock.timers.tick(2000);
  assert.deepEqual(sent, [
    [-4242, 'SIGTERM'],
    [-4242, 'SIGKILL'],
  ]);
  let settled = false;
  running.then(() => {
    settled = true;
  });
  await Promise.resolve();
  assert.equal(settled, false, 'the pipes may still close');
  t.mock.timers.tick(2000);
  assert.deepEqual(await running, { code: -1, stdout: 'half an answer', stderr: '', timedOut: true, cancelled: false });
  assert.deepEqual(child.killed, []);
});

test('a run that is cancelled and then times out is ended once, and a close that does come cancels the rest', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sent = [];
  t.mock.method(process, 'kill', (pid, signal) => {
    sent.push([pid, signal]);
  });
  const child = fakeChild();
  let stop;
  const running = runThroughShell(
    {
      ...SPEC,
      onKill: (kill) => {
        stop = kill;
      },
    },
    { spawn: () => child, platform: 'linux' },
  );
  stop();
  t.mock.timers.tick(100);
  assert.deepEqual(sent, [[-4242, 'SIGTERM']], 'the timeout does not end it a second time');
  child.emit('close', 143);
  const result = await running;
  assert.deepEqual([result.code, result.cancelled, result.timedOut], [143, true, true]);
  t.mock.timers.tick(10_000);
  assert.deepEqual(sent, [[-4242, 'SIGTERM']], 'nothing is sent to a tree that is gone');
});

test('the improver is free for the same session again after a run that never closed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(process, 'kill', () => {});
  const child = fakeChild();
  const improver = createPromptImprover({
    getSettings: () => ({ enabled: true, engine: 'session', timeoutSec: 1 }),
    getContext: async () => ({ runtime: 'claude', isPlainTerminal: false, project: 'demo', version: '2.1.332', entries: [] }),
    run: (spec) => runThroughShell({ ...spec, launch: { shell: '/bin/zsh' } }, { spawn: () => child, platform: 'linux' }),
    newOpencodeId: () => 'ses_helper',
    log: { warn() {}, error() {} },
  });
  const first = improver.improve('s1', 'fix login');
  for (let turn = 0; turn < 5; turn++) await Promise.resolve();
  assert.equal(improver.isRunning('s1'), true);
  assert.equal((await improver.improve('s1', 'again')).error, 'This prompt is already being improved.');
  assert.equal(improver.cancel('s1'), true);
  t.mock.timers.tick(2000);
  t.mock.timers.tick(2000);
  assert.deepEqual(await first, { ok: false, cancelled: true, error: 'Cancelled.' });
  assert.equal(improver.isRunning('s1'), false);
});

test('endTree signals a child without a pid, or one whose group cannot be signalled, the plain way', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const unused = () => {
    throw new Error('no taskkill here');
  };
  const options = { platform: 'linux', spawn: unused, graceMs: 10, settleMs: 10, onGiveUp() {} };
  const noPid = fakeChild({ pid: undefined });
  endTree(noPid, options).cancel();
  assert.deepEqual(noPid.killed, ['SIGTERM']);
  t.mock.method(process, 'kill', () => {
    throw new Error('ESRCH');
  });
  const grouped = fakeChild();
  endTree(grouped, options).cancel();
  assert.deepEqual(grouped.killed, ['SIGTERM']);
  const winNoPid = fakeChild({ pid: undefined });
  endTree(winNoPid, { ...options, platform: 'win32' }).cancel();
  assert.deepEqual(winNoPid.killed, ['SIGTERM']);
  const brokenTaskkill = fakeChild();
  endTree(brokenTaskkill, { ...options, platform: 'win32' }).cancel();
  assert.deepEqual(brokenTaskkill.killed, ['SIGTERM'], 'a spawn that throws also falls back on the child');
  const gone = fakeChild();
  gone.kill = () => {
    throw new Error('already gone');
  };
  assert.doesNotThrow(() => endTree(gone, options).cancel());
});
