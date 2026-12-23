// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shell-run.ts: the stdout of a run goes to onStdout as text, besides being collected.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { runThroughShell } = require(srcPaths.file('shell-run'));

function fakeChild() {
  const child = new EventEmitter();
  Object.assign(child, {
    pid: 4242,
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    stdin: Object.assign(new EventEmitter(), { end() {} }),
  });
  return child;
}

test('onStdout gets every stdout chunk as text and the result still holds all of it', async () => {
  const child = fakeChild();
  const chunks = [];
  const running = runThroughShell(
    { binary: 'claude', args: ['-p'], stdin: '', cwd: '/tmp', env: {}, launch: { shell: '/bin/zsh' }, onStdout: (c) => chunks.push(c) },
    { spawn: () => child, platform: 'linux' },
  );
  child.stdout.emit('data', Buffer.from('one\n'));
  child.stdout.emit('data', 'two\n');
  child.emit('close', 0);
  const result = await running;
  assert.deepEqual(chunks, ['one\n', 'two\n']);
  assert.equal(result.stdout, 'one\ntwo\n');
  assert.equal(result.code, 0);
});

test('`started` hears of the process as soon as there is one, and not of a spawn that gave none', async () => {
  const heard = [];
  for (const pid of [4242, undefined]) {
    const child = Object.assign(fakeChild(), { pid });
    const running = runThroughShell({ binary: 'claude', args: [], launch: { shell: '/bin/zsh' } }, { spawn: () => child, platform: 'linux', started: (id) => heard.push(id) });
    child.emit('close', 0);
    await running;
  }
  assert.deepEqual(heard, [4242]);
});
