// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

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
const entry = (sessionId, status, more = {}) => ({ pid: 1, sessionId, status, ...more });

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
