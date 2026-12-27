// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The corners of seven small modules of src/main: a notification that cannot be shown (desktop-notifications), a move
// between volumes (file-management), the history of a repository without commits (file-timeline), a folder that is not
// there (folder-index-state), a source the parser cannot read (genui-source), an id that is taken (genui-store), and
// the constant of the file-name search.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const notifications = require(srcPaths.file('desktop-notifications'));
const management = require(srcPaths.file('file-management'));
const { getFileTimeline } = require(srcPaths.file('file-timeline'));
const git = require(srcPaths.file('git'));
const { getFolderIndexMtimeMs } = require(srcPaths.file('folder-index-state'));
const { checkUiSource } = require(srcPaths.file('genui-source'));
const store = require(srcPaths.file('genui-store'));
const nameSearch = require(srcPaths.file('file-name-search'));

const dirs = [];
const realDataDir = process.env.AXIBOARD_DATA_DIR;
function tmp(prefix = 'small-cov-') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  mock.restoreAll();
  if (realDataDir === undefined) delete process.env.AXIBOARD_DATA_DIR;
  else process.env.AXIBOARD_DATA_DIR = realDataDir;
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

test('a notification that cannot be shown is logged with the reason, or with what was thrown', () => {
  assert.equal(notifications.AWAY_AFTER_SECONDS, 120);
  const warned = [];
  const make = (failure) => {
    class FakeNotification {
      static isSupported() {
        return true;
      }
      constructor() {
        throw failure;
      }
    }
    return notifications.createDesktopNotifications({ Notification: FakeNotification, enabled: () => true, open() {}, log: { warn: (message) => warned.push(message) } });
  };
  make(new Error('no notification daemon')).show({ sessionId: 's1', title: 'T', body: 'B' });
  make('plain text failure').show({ sessionId: 's1', title: 'T', body: 'B' });
  make(undefined).show({ sessionId: 's1', title: 'T', body: 'B' });
  assert.deepEqual(warned, ['[notifications] could not show one: no notification daemon', '[notifications] could not show one: plain text failure', '[notifications] could not show one: undefined']);
});

test('a move to another volume is a copy and then the removal of the original; any other failure to move is passed on', async () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, 'src'));
  fs.mkdirSync(path.join(root, 'docs'));
  fs.writeFileSync(path.join(root, 'src', 'a.txt'), 'content');
  fs.mkdirSync(path.join(root, 'src', 'dir'));
  fs.writeFileSync(path.join(root, 'src', 'dir', 'inner.txt'), 'inner');
  const rename = mock.method(fs.promises, 'rename', async () => {
    throw Object.assign(new Error('cross-device link'), { code: 'EXDEV' });
  });
  const moved = await management.pasteProjectEntry({ projectPath: root, relativePath: 'src/a.txt' }, { projectPath: root, folderRelative: 'docs' }, 'move');
  assert.equal(moved.action, 'move');
  assert.equal(fs.readFileSync(path.join(root, 'docs', 'a.txt'), 'utf8'), 'content');
  assert.equal(fs.existsSync(path.join(root, 'src', 'a.txt')), false);
  await management.pasteProjectEntry({ projectPath: root, relativePath: 'src/dir' }, { projectPath: root, folderRelative: 'docs' }, 'move');
  assert.equal(fs.readFileSync(path.join(root, 'docs', 'dir', 'inner.txt'), 'utf8'), 'inner');
  assert.equal(fs.existsSync(path.join(root, 'src', 'dir')), false);
  rename.mock.mockImplementation(() => {
    throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
  });
  fs.writeFileSync(path.join(root, 'src', 'b.txt'), 'b');
  await assert.rejects(management.pasteProjectEntry({ projectPath: root, relativePath: 'src/b.txt' }, { projectPath: root, folderRelative: 'docs' }, 'move'), /permission denied/);
  assert.equal(fs.existsSync(path.join(root, 'src', 'b.txt')), true);
});

test('the history of a file in a repository without commits is empty', async () => {
  const dir = tmp();
  await git.run(['init', '-q', '-b', 'main'], dir);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  const result = await getFileTimeline(dir, 'a.txt');
  assert.equal(result.ok, true);
  assert.deepEqual(result.entries, []);
});

test('the index time of a folder that is not there is 0, and of a path that is no folder is its own time', () => {
  const dir = tmp();
  assert.equal(getFolderIndexMtimeMs(path.join(dir, 'missing')), 0);
  const file = path.join(dir, 'a-file');
  fs.writeFileSync(file, 'x');
  assert.equal(getFolderIndexMtimeMs(file), fs.statSync(file).mtimeMs);
  fs.writeFileSync(path.join(dir, 'ignored.txt'), 'x');
  assert.equal(getFolderIndexMtimeMs(dir), fs.statSync(dir).mtimeMs, 'a file that is not a transcript does not count');
});

test('a source the parser cannot read is one problem with its reason', () => {
  const problems = checkUiSource(null);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^The source could not be read: /);
});

test('an id that is taken is drawn again, and any other failure to write is passed on', () => {
  process.env.AXIBOARD_DATA_DIR = tmp();
  assert.equal(store.MAX_AGE_MS, 30 * 24 * 60 * 60 * 1000);
  assert.equal(store.MAX_RECORDS, 500);
  const real = fs.writeFileSync;
  let attempts = 0;
  mock.method(fs, 'writeFileSync', (...args) => {
    attempts += 1;
    if (attempts < 3) throw Object.assign(new Error('exists'), { code: 'EEXIST' });
    return Reflect.apply(real, fs, args);
  });
  const record = store.save({ sessionId: 's1', projectId: null, title: 'T', source: 'root = Stack([])' });
  assert.equal(attempts, 3);
  assert.deepEqual(store.get(record.id), record);
  mock.method(fs, 'writeFileSync', () => {
    throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
  });
  assert.throws(() => store.save({ sessionId: 's1', projectId: null, title: 'T', source: 'x' }), /disk full/);
});

test('the file-name search finds at most 20 files', () => {
  assert.equal(nameSearch.MAX_MATCHES, 20);
});
