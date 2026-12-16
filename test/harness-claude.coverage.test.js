// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Claude harness where its other tests do not go: project folders with a broken transcript or an unreadable
// session folder, the head of a launch transcript, a session file that changes under the reader, and the rows
// of a cached session that carry no value.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const claude = require(srcPaths.file('harnesses/claude'));

const dirs = [];
function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-cov-'));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  mock.restoreAll();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const line = (obj) => JSON.stringify(obj) + '\n';
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };

// --- the project of a folder ---

test('a transcript line that is not JSON is skipped on the way to the line that has the cwd', () => {
  const root = tmp();
  write(path.join(root, 'a.jsonl'), 'not json at all\n' + line({ cwd: '/work/after-garbage' }));
  assert.equal(claude.deriveProjectPath(root), '/work/after-garbage');
});

test('a listed transcript that cannot be opened gives no project', () => {
  const root = tmp();
  const original = fs.readdirSync;
  mock.method(fs, 'readdirSync', (dir, options) => (dir === root
    ? [{ name: 'ghost.jsonl', isFile: () => true, isDirectory: () => false }]
    : original(dir, options)));
  assert.equal(claude.deriveProjectPath(root), null);
});

test('a session folder that cannot be listed is passed over for the next one', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, 'locked'));
  write(path.join(root, 'open', 'b.jsonl'), line({ cwd: '/work/open' }));
  const original = fs.readdirSync;
  mock.method(fs, 'readdirSync', (dir, options) => {
    if (dir === path.join(root, 'locked')) throw Object.assign(new Error('denied'), { code: 'EACCES' });
    return original(dir, options);
  });
  assert.equal(claude.deriveProjectPath(root), '/work/open');
});

// --- the head of a transcript a launch wrote ---

const FILE_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

test('a blank line and a torn line in the head are skipped, and an assistant line ends the head', () => {
  const dir = tmp();
  const file = path.join(dir, FILE_ID + '.jsonl');
  write(file, '\n{"type":"user","mess\n' + line({ type: 'assistant', cwd: '/proj', timestamp: '2026-08-28T07:00:01Z' })
    + line({ type: 'user', cwd: '/not-read', forkedFrom: { sessionId: 'later' } }));
  const signals = claude.readLaunchSignals(file);
  assert.equal(signals.sessionId, FILE_ID);
  assert.equal(signals.cwd, '/proj');
  assert.equal(signals.startedAt, '2026-08-28T07:00:01Z');
  assert.equal(signals.forkedFrom, null);
});

test('a fork that wrote no time is not claimed', () => {
  const signals = { sessionId: 'new', forkedFrom: 'parent', startedAt: null, cwd: '/p', isSubagent: false };
  assert.equal(claude.matchesLaunch(signals, { forkFrom: 'parent', spawnedAt: 0 }), false);
});

// --- reading a session file ---

const FOLDER = 'folder';
const PROJECT = '/work/project';

test('an empty file is no session', () => {
  const file = path.join(tmp(), 'empty.jsonl');
  write(file, '');
  assert.equal(claude.readSessionFile(file, FOLDER, PROJECT), null);
});

test('a head that is shorter than the size said is a read error: no row', () => {
  const file = path.join(tmp(), 'short.jsonl');
  write(file, line({ type: 'user', message: 'hello' }));
  mock.method(fs, 'readSync', () => 0);
  assert.equal(claude.readSessionFile(file, FOLDER, PROJECT), null);
});

test('message records count by their role, a scheduled task names its summary, other roles are not messages', () => {
  const file = path.join(tmp(), 'message.jsonl');
  write(file, line({ type: 'message', role: 'user', message: { content: '<scheduled-task name="nightly-report"> run' } })
    + line({ type: 'message', role: 'assistant', message: 'done' })
    + line({ type: 'message', role: 'system', message: 'ignored' }));
  const row = claude.readSessionFile(file, FOLDER, PROJECT);
  assert.equal(row.summary, 'Scheduled: nightly-report');
  assert.equal(row.messageCount, 2);
  assert.match(row.textContent, /done/);
  assert.doesNotMatch(row.textContent, /ignored/);
});

test('a cached row that holds no value resumes from zero counts and the lines after it', () => {
  const file = path.join(tmp(), 'resume.jsonl');
  // Longer than the 4096 bytes the head hash covers, so an appended line leaves the hash as it was.
  write(file, line({ type: 'user', message: 'first ' + 'x'.repeat(5000) }));
  const first = claude.readSessionFile(file, FOLDER, PROJECT);
  assert.ok(first.indexedBytes > 0);
  const prev = { ...first, summary: '', messageCount: 0, textContent: '', slug: null, customTitle: null, aiTitle: null, firstTimestamp: null, lastTimestamp: null };
  fs.appendFileSync(file, line({ type: 'user', message: 'second' }));
  const resumed = claude.readSessionFile(file, FOLDER, PROJECT, prev);
  assert.equal(resumed.summary, 'second');
  assert.equal(resumed.messageCount, 1);
  assert.equal(resumed.textContent, 'second');
  assert.equal(resumed.slug, null);
  assert.equal(resumed.bytesRead < first.indexedBytes, true, 'only the appended line was read after the head');
});

test('a file touched while it is read gives no row', () => {
  const file = path.join(tmp(), 'touched.jsonl');
  write(file, line({ type: 'user', message: 'hello' }));
  const original = fs.fstatSync;
  let calls = 0;
  mock.method(fs, 'fstatSync', (fd) => {
    const stat = original(fd);
    calls += 1;
    return calls === 1 ? stat : { size: stat.size, mtimeMs: stat.mtimeMs + 1000 };
  });
  assert.equal(claude.readSessionFile(file, FOLDER, PROJECT), null);
  assert.equal(calls, 2);
});

test('a descriptor that will not close does not lose the row', () => {
  const file = path.join(tmp(), 'close.jsonl');
  write(file, line({ type: 'user', message: 'hello' }));
  const original = fs.closeSync;
  mock.method(fs, 'closeSync', (fd) => {
    original(fd);
    throw new Error('EIO');
  });
  assert.equal(claude.readSessionFile(file, FOLDER, PROJECT).summary, 'hello');
});

// --- notifications ---

test('a notification with no text means nothing', () => {
  assert.equal(claude.classifyNotification(undefined), null);
  assert.equal(claude.classifyNotification(''), null);
});
