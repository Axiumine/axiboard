// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

// What Claude Code's registry of the sessions that run (sessions/<pid>.json of an account's folder) says of one session,
// as claude.liveStatus reads it.
const { liveStatus } = require(srcPaths.file('src/main/harnesses/claude.ts'));

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-live-status-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));
let count = 0;
/** A Claude account's folder, with the registry's files given as [name, content]. */
function account(files = []) {
  const dir = path.join(root, `account-${++count}`);
  fs.mkdirSync(path.join(dir, 'sessions'), { recursive: true });
  for (const [name, content] of files) fs.writeFileSync(path.join(dir, 'sessions', name), typeof content === 'string' ? content : JSON.stringify(content));
  return dir;
}
const entry = (sessionId, status, more = {}) => ({ pid: process.pid, sessionId, status, ...more });

// A process that is gone (it ran and ended), and one that runs until the test ends.
const gone = spawnSync(process.execPath, ['-e', '']).pid;
const runner = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
after(() => runner.kill());
const put = (dir, name, content) => fs.writeFileSync(path.join(dir, 'sessions', name), JSON.stringify(content));

test('a session is found by its id in the folder of its account, and what it does is read', () => {
  const dir = account([
    ['10.json', entry('other', 'waiting', { waitingFor: 'input needed' })],
    ['11.json', entry('busy-one', 'busy')],
    ['12.json', entry('idle-one', 'idle')],
    ['13.json', entry('ask-one', 'waiting', { waitingFor: 'input needed' })],
    ['14.json', entry('permission-one', 'waiting', { waitingFor: 'permission prompt' })],
    ['15.json', entry('waiting-one', 'waiting')],
    ['16.json', entry('sandbox-one', 'waiting', { waitingFor: 'sandbox request' })],
    ['17.json', entry('worker-one', 'waiting', { waitingFor: 'worker request' })],
    ['18.json', entry('dialog-one', 'waiting', { waitingFor: 'dialog open' })],
  ]);
  assert.deepEqual(liveStatus(dir, 'busy-one'), { busy: true, waiting: false });
  assert.deepEqual(liveStatus(dir, 'idle-one'), { busy: false, waiting: false });
  // Whatever Claude asks of the user is waiting: a question, a permission (or the approval of a plan), a sandbox, a worker.
  for (const id of ['ask-one', 'permission-one', 'waiting-one', 'sandbox-one', 'worker-one']) assert.deepEqual(liveStatus(dir, id), { busy: false, waiting: true }, id);
  // A dialog that the user opened asks nothing.
  assert.deepEqual(liveStatus(dir, 'dialog-one'), { busy: false, waiting: false });
  assert.equal(liveStatus(dir, 'nobody'), null);
});

test('what is read is what the file says now, and a file that goes is looked for again', () => {
  const dir = account([['20.json', entry('moving', 'busy')]]);
  assert.equal(liveStatus(dir, 'moving').busy, true);
  fs.writeFileSync(path.join(dir, 'sessions', '20.json'), JSON.stringify(entry('moving', 'waiting', { waitingFor: 'input needed' })));
  assert.equal(liveStatus(dir, 'moving').waiting, true);
  // The process ends, and its session is resumed by another, with a file of its own.
  fs.rmSync(path.join(dir, 'sessions', '20.json'));
  assert.equal(liveStatus(dir, 'moving'), null);
  fs.writeFileSync(path.join(dir, 'sessions', '21.json'), JSON.stringify(entry('moving', 'idle')));
  assert.deepEqual(liveStatus(dir, 'moving'), { busy: false, waiting: false });
});

test('of two files of one session, the one written last is read; what is not a file of the registry is left alone', () => {
  const dir = account([
    ['30.json', entry('twice', 'busy', { updatedAt: 100 })],
    ['31.json', entry('twice', 'idle', { updatedAt: 200 })],
    ['32.json', entry('twice', 'waiting', { updatedAt: 50 })],
    ['33.json', entry('undated', 'busy')],
    ['34.json', entry('undated', 'idle', { updatedAt: 1 })],
    ['notes.txt', entry('twice', 'waiting')],
    ['half.json', '{"sessionId": "twice", "stat'],
    ['null.json', 'null'],
    ['number.json', entry('twice', 7)],
  ]);
  assert.equal(liveStatus(dir, 'twice').busy, false);
  assert.equal(liveStatus(dir, 'twice').waiting, false);
  assert.equal(liveStatus(dir, 'undated').busy, false);
});

test('a folder with no registry says nothing', () => {
  assert.equal(liveStatus(path.join(root, 'no-such-account'), 'any'), null);
  assert.equal(liveStatus(account(), 'any'), null);
});

test("the folder is the account's: its id when it is a folder, ~/.claude for the default account, the app's own when it is not known yet", () => {
  const was = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR };
  const home = fs.mkdtempSync(path.join(root, 'home-'));
  const own = account([['40.json', entry('in-env', 'busy')]]);
  fs.mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'sessions', '41.json'), JSON.stringify(entry('in-home', 'waiting', { waitingFor: 'input needed' })));
  try {
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    process.env.CLAUDE_CONFIG_DIR = own;
    assert.equal(liveStatus('default', 'in-home').waiting, true);
    assert.equal(liveStatus('default', 'in-env'), null);
    assert.equal(liveStatus(undefined, 'in-env').busy, true);
    assert.equal(liveStatus(undefined, 'in-home'), null);
    delete process.env.CLAUDE_CONFIG_DIR;
    assert.equal(liveStatus(undefined, 'in-home').waiting, true);
  } finally {
    for (const [name, value] of Object.entries(was)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test('a file of a process that is gone is not used, and a pid that is not a pid is no process', () => {
  const dir = account([
    ['50.json', entry('ghost', 'waiting', { pid: gone, waitingFor: 'input needed', updatedAt: 9 })],
    ['51.json', entry('nopid', 'waiting', { pid: undefined })],
    ['52.json', entry('zero', 'waiting', { pid: 0 })],
    ['53.json', entry('negative', 'waiting', { pid: -1 })],
    ['54.json', entry('text', 'waiting', { pid: String(process.pid) })],
    ['55.json', entry('fraction', 'waiting', { pid: process.pid + 0.5 })],
    ['56.json', entry('alive', 'waiting', { pid: runner.pid })],
  ]);
  for (const id of ['ghost', 'nopid', 'zero', 'negative', 'text', 'fraction']) assert.equal(liveStatus(dir, id), null, id);
  assert.equal(liveStatus(dir, 'alive').waiting, true);
  // The leftover of a process that is gone, beside the file of the one that runs, is not what is read, even when it is newer than it.
  put(dir, '57.json', entry('ghost', 'idle', { updatedAt: 1 }));
  assert.deepEqual(liveStatus(dir, 'ghost'), { busy: false, waiting: false });
});

test('a process of another user (EPERM) runs, and one that is not found (ESRCH or anything else) does not', () => {
  const dir = account([
    ['60.json', entry('other-user', 'busy', { pid: 4242 })],
    ['61.json', entry('lost', 'busy', { pid: 4243 })],
  ]);
  const kill = mock.method(process, 'kill', (pid, signal) => {
    assert.equal(signal, 0);
    throw Object.assign(new Error('kill'), { code: pid === 4242 ? 'EPERM' : 'ESRCH' });
  });
  try {
    assert.equal(liveStatus(dir, 'other-user').busy, true);
    assert.equal(liveStatus(dir, 'lost'), null);
  } finally {
    kill.mock.restore();
  }
});

test('a retried session reuses its id with a new pid: the file its first process left, killed hard, is not read any more', () => {
  const dir = account();
  const first = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  after(() => first.kill());
  put(dir, `${first.pid}.json`, entry('retried', 'waiting', { pid: first.pid, waitingFor: 'permission prompt', updatedAt: 1000 }));
  assert.deepEqual(liveStatus(dir, 'retried'), { busy: false, waiting: true });
  first.kill('SIGKILL');
  // Its file stays, as a process killed hard leaves it; the retried process writes its own.
  put(dir, `${process.pid}.json`, entry('retried', 'idle', { updatedAt: 2000 }));
  return new Promise((resolve) => first.once('exit', resolve)).then(() => {
    assert.deepEqual(liveStatus(dir, 'retried'), { busy: false, waiting: false });
    fs.rmSync(path.join(dir, 'sessions', `${process.pid}.json`));
    assert.equal(liveStatus(dir, 'retried'), null);
  });
});

test('a new file of a process that runs wins over the one it used, even when the old one still looks alive (its pid taken by another program)', () => {
  const dir = account([['70.json', entry('reused', 'waiting', { pid: runner.pid, waitingFor: 'input needed', updatedAt: 1000 })]]);
  assert.equal(liveStatus(dir, 'reused').waiting, true);
  put(dir, '71.json', entry('reused', 'idle', { updatedAt: 2000 }));
  assert.deepEqual(liveStatus(dir, 'reused'), { busy: false, waiting: false });
  // And the other way: an older file that comes later does not take its place.
  put(dir, '72.json', entry('reused', 'busy', { pid: runner.pid, updatedAt: 500 }));
  assert.deepEqual(liveStatus(dir, 'reused'), { busy: false, waiting: false });
});

test('while the file it used is the one of a process that runs, and no file came or went, it reads that file alone, and never a .key one', () => {
  const dir = account([
    ['80.json', entry('cheap', 'busy')],
    ['81.json', entry('neighbour-1', 'idle')],
    ['82.json', entry('neighbour-2', 'idle')],
    ['82.0123abcd.key', 'secret'],
  ]);
  assert.equal(liveStatus(dir, 'cheap').busy, true);
  const read = mock.method(fs, 'readFileSync');
  try {
    put(dir, '80.json', entry('cheap', 'waiting', { waitingFor: 'input needed' }));
    for (let i = 0; i < 3; i++) assert.equal(liveStatus(dir, 'cheap').waiting, true);
    assert.deepEqual(
      read.mock.calls.map((call) => path.basename(call.arguments[0])),
      ['80.json', '80.json', '80.json'],
    );
    // A file that comes is looked at: the folder is read again, the .key files still left alone.
    put(dir, '83.json', entry('cheap', 'idle', { updatedAt: Date.now() + 1000 }));
    assert.equal(liveStatus(dir, 'cheap').waiting, false);
    assert.ok(read.mock.calls.length > 3);
    assert.ok(read.mock.calls.every((call) => !String(call.arguments[0]).endsWith('.key')));
  } finally {
    read.mock.restore();
  }
});

// Writes a file's time as the registry's writer would have moved it, whatever the clock's step.
let ticks = 0;
function touch(dir, name) {
  const when = new Date(Date.now() + ++ticks * 5000);
  fs.utimesSync(path.join(dir, 'sessions', name), when, when);
}

test('another file of a process that runs with the same id, written since, is looked at: the newest wins although no file came or went', () => {
  const dir = account([
    ['90.json', entry('twins', 'idle', { updatedAt: 1000 })],
    ['91.json', entry('twins', 'idle', { pid: runner.pid, updatedAt: 900 })],
  ]);
  assert.deepEqual(liveStatus(dir, 'twins'), { busy: false, waiting: false });
  put(dir, '91.json', entry('twins', 'waiting', { pid: runner.pid, waitingFor: 'input needed', updatedAt: 2000 }));
  touch(dir, '91.json');
  assert.equal(liveStatus(dir, 'twins').waiting, true);
  // The file it uses now is the other one: the one it left is a peer, and the same holds the other way.
  put(dir, '90.json', entry('twins', 'busy', { updatedAt: 3000 }));
  touch(dir, '90.json');
  assert.deepEqual(liveStatus(dir, 'twins'), { busy: true, waiting: false });
});

test('a peer that did not change costs no read of it, and one written older is looked at once and leaves the cached file in place', () => {
  const dir = account([
    ['92.json', entry('peers', 'busy', { updatedAt: 2000 })],
    ['93.json', entry('peers', 'idle', { pid: runner.pid, updatedAt: 1000 })],
  ]);
  assert.equal(liveStatus(dir, 'peers').busy, true);
  const read = mock.method(fs, 'readFileSync');
  const names = () => read.mock.calls.map((call) => path.basename(call.arguments[0]));
  try {
    for (let i = 0; i < 3; i++) assert.equal(liveStatus(dir, 'peers').busy, true);
    assert.deepEqual(names(), ['92.json', '92.json', '92.json']);
    put(dir, '93.json', entry('peers', 'waiting', { pid: runner.pid, waitingFor: 'input needed', updatedAt: 1500 }));
    touch(dir, '93.json');
    read.mock.resetCalls();
    assert.equal(liveStatus(dir, 'peers').busy, true);
    assert.deepEqual(names(), ['92.json', '93.json']);
    read.mock.resetCalls();
    assert.equal(liveStatus(dir, 'peers').busy, true);
    assert.deepEqual(names(), ['92.json']);
  } finally {
    read.mock.restore();
  }
});

test('a name of the registry that is not a file that can be read (a link to nothing) is left out, and the session is still found', () => {
  const dir = account([['94.json', entry('linked', 'busy')]]);
  fs.symlinkSync(path.join(dir, 'nothing'), path.join(dir, 'sessions', '95.json'));
  assert.equal(liveStatus(dir, 'linked').busy, true);
  assert.equal(liveStatus(dir, 'other'), null);
});
