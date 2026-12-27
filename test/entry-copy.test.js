// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/entry-copy.ts and the explorer's duplicate and paste: copies and moves that do not stop the app, that remove only what a failed
// copy made, and that cannot mix when two of them go to one folder at once.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { copyEntry, moveEntry, inOrder } = require(srcPaths.file('entry-copy'));
const { duplicateProjectEntry, pasteProjectEntry } = require(srcPaths.file('file-management'));

const posix = { skip: process.platform === 'win32' };

function folder(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-entry-copy-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function tree(dir, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
}
const names = (dir) => fs.readdirSync(dir).sort();
const gone = (t) => t.mock.method(console, 'error', () => {});
// Someone makes something at the target while the copy runs: `make` is called when the copy looks at `from`, as a name taken after it was checked free.
function takenOnTheWay(t, from, make) {
  const lstat = fs.promises.lstat;
  t.mock.method(fs.promises, 'lstat', async (at, ...rest) => {
    const stat = await lstat.call(fs.promises, at, ...rest);
    if (at === from) make();
    return stat;
  });
}

test('a file, a link and a folder are copied whole, the folder with its mode', posix, async (t) => {
  const dir = folder(t);
  tree(dir, { 'src/a.txt': 'a', 'src/deep/b.txt': 'b', 'one.txt': 'one' });
  fs.symlinkSync('one.txt', path.join(dir, 'link.txt'));
  fs.chmodSync(path.join(dir, 'src'), 0o750);
  await copyEntry(path.join(dir, 'one.txt'), path.join(dir, 'one copy.txt'));
  await copyEntry(path.join(dir, 'link.txt'), path.join(dir, 'link copy.txt'));
  await copyEntry(path.join(dir, 'src'), path.join(dir, 'src copy'));
  assert.equal(fs.readFileSync(path.join(dir, 'one copy.txt'), 'utf8'), 'one');
  assert.equal(fs.readlinkSync(path.join(dir, 'link copy.txt')), 'one.txt');
  assert.equal(fs.readFileSync(path.join(dir, 'src copy', 'deep', 'b.txt'), 'utf8'), 'b');
  assert.equal(fs.statSync(path.join(dir, 'src copy')).mode & 0o777, 0o750);
});

test('a name that is taken is never written over, and what is there stays', async (t) => {
  const dir = folder(t);
  tree(dir, { 'src/a.txt': 'new', 'taken/old.txt': 'old', 'file.txt': 'new', 'file taken.txt': 'old' });
  await assert.rejects(copyEntry(path.join(dir, 'src'), path.join(dir, 'taken')), { code: 'EEXIST' });
  assert.deepEqual(names(path.join(dir, 'taken')), ['old.txt']);
  await assert.rejects(copyEntry(path.join(dir, 'file.txt'), path.join(dir, 'file taken.txt')), { code: 'EEXIST' });
  assert.equal(fs.readFileSync(path.join(dir, 'file taken.txt'), 'utf8'), 'old');
});

test('a folder copy that fails half way removes what it made, and only that', async (t) => {
  const dir = folder(t);
  tree(dir, { 'src/a.txt': 'a', 'src/deep/b.txt': 'b', 'src/c.txt': 'c', 'other/keep.txt': 'mine' });
  const copyFile = fs.promises.copyFile;
  let copied = 0;
  t.mock.method(fs.promises, 'copyFile', async (from, to, ...rest) => {
    if (copied === 2) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    await copyFile.call(fs.promises, from, to, ...rest);
    copied += 1;
  });
  await assert.rejects(copyEntry(path.join(dir, 'src'), path.join(dir, 'src copy')), { code: 'ENOSPC' });
  assert.equal(copied, 2, 'the copy had gone as far as the second file');
  assert.deepEqual(names(dir), ['other', 'src']);
  assert.deepEqual(names(path.join(dir, 'src')), ['a.txt', 'c.txt', 'deep']);
  assert.deepEqual(names(path.join(dir, 'other')), ['keep.txt']);
});

test('a file copy that fails leaves nothing of it; one whose name was taken meanwhile leaves that file alone', async (t) => {
  const dir = folder(t);
  tree(dir, { 'big.bin': 'content' });
  t.mock.method(fs.promises, 'copyFile', async () => {
    throw Object.assign(new Error('EIO: i/o error'), { code: 'EIO' });
  });
  await assert.rejects(copyEntry(path.join(dir, 'big.bin'), path.join(dir, 'big copy.bin')), { code: 'EIO' });
  assert.deepEqual(names(dir), ['big.bin']);
  t.mock.restoreAll();
  takenOnTheWay(t, path.join(dir, 'big.bin'), () => fs.writeFileSync(path.join(dir, 'big copy.bin'), 'someone else'));
  await assert.rejects(copyEntry(path.join(dir, 'big.bin'), path.join(dir, 'big copy.bin')), { code: 'EEXIST' });
  assert.equal(fs.readFileSync(path.join(dir, 'big copy.bin'), 'utf8'), 'someone else');
});

test('what a failed copy made that cannot be removed is told, and the error of the copy is the one thrown', async (t) => {
  const dir = folder(t);
  tree(dir, { 'src/a.txt': 'a' });
  const told = [];
  t.mock.method(console, 'error', (...args) => told.push(args.map(String).join(' ')));
  t.mock.method(fs.promises, 'copyFile', async () => {
    throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' });
  });
  t.mock.method(fs.promises, 'rmdir', async () => {
    throw new Error('EBUSY');
  });
  await assert.rejects(copyEntry(path.join(dir, 'src'), path.join(dir, 'src copy')), { code: 'ENOSPC' });
  assert.equal(told.length, 1);
  assert.match(told[0], /could not remove what a copy that failed had made: .*src copy.*EBUSY/);
});

test('a move is a rename; across volumes it is a copy and then the removal of the original, which stays when the copy fails', async (t) => {
  const dir = folder(t);
  gone(t);
  tree(dir, { 'one.txt': 'one', 'src/a.txt': 'a', 'src/b.txt': 'b' });
  await moveEntry(path.join(dir, 'one.txt'), path.join(dir, 'moved.txt'));
  assert.deepEqual(names(dir), ['moved.txt', 'src']);
  const rename = t.mock.method(fs.promises, 'rename', async () => {
    throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' });
  });
  await moveEntry(path.join(dir, 'src'), path.join(dir, 'across'));
  assert.deepEqual(names(dir), ['across', 'moved.txt']);
  assert.equal(fs.readFileSync(path.join(dir, 'across', 'b.txt'), 'utf8'), 'b');
  const copyFile = fs.promises.copyFile;
  let copied = 0;
  t.mock.method(fs.promises, 'copyFile', async (from, to, ...rest) => {
    copied += 1;
    if (copied === 2) throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' });
    return copyFile.call(fs.promises, from, to, ...rest);
  });
  await assert.rejects(moveEntry(path.join(dir, 'across'), path.join(dir, 'again')), { code: 'ENOSPC' });
  assert.deepEqual(names(dir), ['across', 'moved.txt'], 'the original stays, and nothing of the copy');
  rename.mock.mockImplementation(async () => {
    throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
  });
  await assert.rejects(moveEntry(path.join(dir, 'moved.txt'), path.join(dir, 'x.txt')), { code: 'EACCES' });
});

test('tasks of one key run one after the other, even after one that failed; other keys do not wait', async () => {
  const order = [];
  const slow = inOrder('a', async () => {
    order.push('a1 start');
    await new Promise((resolve) => setTimeout(resolve, 30));
    order.push('a1 end');
    return 1;
  });
  const failing = inOrder('a', async () => {
    order.push('a2 start');
    throw new Error('no');
  });
  const third = inOrder('a', async () => {
    order.push('a3');
    return 3;
  });
  const other = inOrder('b', async () => {
    order.push('b');
    return 4;
  });
  assert.deepEqual(await Promise.all([slow, failing.catch((err) => err.message), third, other]), [1, 'no', 3, 4]);
  assert.deepEqual(order, ['a1 start', 'b', 'a1 end', 'a2 start', 'a3']);
  assert.equal(await inOrder('a', async () => 'again'), 'again');
});

test('two copies of one entry made at once get two names and are whole', async (t) => {
  const dir = folder(t);
  tree(dir, { 'src/a.txt': 'a', 'src/deep/b.txt': 'b', 'note.md': 'note' });
  const copies = await Promise.all([duplicateProjectEntry(dir, 'src'), duplicateProjectEntry(dir, 'src'), duplicateProjectEntry(dir, 'note.md'), duplicateProjectEntry(dir, 'note.md')]);
  assert.deepEqual(copies.map((copy) => copy.newRelativePath).sort(), ['note copy 2.md', 'note copy.md', 'src copy', 'src copy 2']);
  for (const copy of ['src copy', 'src copy 2']) {
    assert.equal(fs.readFileSync(path.join(dir, copy, 'a.txt'), 'utf8'), 'a');
    assert.equal(fs.readFileSync(path.join(dir, copy, 'deep', 'b.txt'), 'utf8'), 'b');
  }
  assert.equal(fs.readFileSync(path.join(dir, 'note copy 2.md'), 'utf8'), 'note');
});

test('two pastes of one entry into one folder made at once get two names, and a move waits for the copy before it', async (t) => {
  const dir = folder(t);
  tree(dir, { 'src/a.txt': 'a', 'target/.keep': '' });
  const [first, second, third] = await Promise.all([
    pasteProjectEntry({ projectPath: dir, relativePath: 'src' }, { projectPath: dir, folderRelative: 'target' }, 'copy'),
    pasteProjectEntry({ projectPath: dir, relativePath: 'src' }, { projectPath: dir, folderRelative: 'target' }, 'copy'),
    pasteProjectEntry({ projectPath: dir, relativePath: 'src/a.txt' }, { projectPath: dir, folderRelative: 'target' }, 'move'),
  ]);
  assert.deepEqual([first.newRelativePath, second.newRelativePath, third.newRelativePath], [path.join('target', 'src'), path.join('target', 'src copy'), path.join('target', 'a.txt')]);
  assert.deepEqual(names(path.join(dir, 'target')), ['.keep', 'a.txt', 'src', 'src copy']);
  assert.equal(fs.readFileSync(path.join(dir, 'target', 'src copy', 'a.txt'), 'utf8'), 'a');
});

test('the app keeps answering while a big folder is copied: the loop of the thread runs between the steps', async (t) => {
  const dir = folder(t);
  const files = {};
  for (let n = 0; n < 300; n += 1) files[`big/f${n}.txt`] = 'x'.repeat(100);
  tree(dir, files);
  let ticks = 0;
  const timer = setInterval(() => {
    ticks += 1;
  }, 0);
  try {
    await duplicateProjectEntry(dir, 'big');
  } finally {
    clearInterval(timer);
  }
  assert.equal(fs.readdirSync(path.join(dir, 'big copy')).length, 300);
  assert.ok(ticks > 2, `the loop ran ${ticks} times during the copy`);
});

test('a file whose target became a folder meanwhile is not copied, and the folder of the user, with what is in it, stays', async (t) => {
  const dir = folder(t);
  gone(t);
  tree(dir, { 'note.txt': 'note' });
  const target = path.join(dir, 'note copy.txt');
  takenOnTheWay(t, path.join(dir, 'note.txt'), () => {
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, 'mine.txt'), 'mine');
  });
  await assert.rejects(copyEntry(path.join(dir, 'note.txt'), target), { code: 'EEXIST' });
  assert.equal(fs.readFileSync(path.join(target, 'mine.txt'), 'utf8'), 'mine');
});

test('a link, and a folder, whose target someone took meanwhile are not written over either', posix, async (t) => {
  const dir = folder(t);
  tree(dir, { 'one.txt': 'one', 'src/a.txt': 'a' });
  fs.symlinkSync('one.txt', path.join(dir, 'link.txt'));
  fs.symlinkSync(path.join(dir, 'nowhere'), path.join(dir, 'dangling'));
  await assert.rejects(copyEntry(path.join(dir, 'link.txt'), path.join(dir, 'dangling')), { code: 'EEXIST' });
  await assert.rejects(copyEntry(path.join(dir, 'src'), path.join(dir, 'dangling')), { code: 'EEXIST' });
  assert.equal(fs.readlinkSync(path.join(dir, 'dangling')), path.join(dir, 'nowhere'));
});

test('a name that someone takes inside the folder being copied stays, with what the copy had made there removed', async (t) => {
  const dir = folder(t);
  const told = [];
  t.mock.method(console, 'error', (...args) => told.push(args.map(String).join(' ')));
  tree(dir, { 'src/a.txt': 'a', 'src/b.txt': 'b' });
  const target = path.join(dir, 'src copy');
  takenOnTheWay(t, path.join(dir, 'src', 'b.txt'), () => fs.writeFileSync(path.join(target, 'b.txt'), 'mine'));
  await assert.rejects(copyEntry(path.join(dir, 'src'), target), { code: 'EEXIST' });
  assert.deepEqual(names(target), ['b.txt'], 'a.txt, which the copy made, is gone; the file of the user is not');
  assert.equal(fs.readFileSync(path.join(target, 'b.txt'), 'utf8'), 'mine');
  assert.equal(told.length, 1, 'the folder that is not empty is told');
  assert.match(told[0], /could not remove what a copy that failed had made: .*src copy/);
});

test('a move across volumes whose target someone took meanwhile stops: the original is whole and what is at the target is not touched', async (t) => {
  const dir = folder(t);
  gone(t);
  tree(dir, { 'src/a.txt': 'a', 'src/deep/b.txt': 'b', 'one.txt': 'one' });
  t.mock.method(fs.promises, 'rename', async () => {
    throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' });
  });
  const target = path.join(dir, 'one moved.txt');
  takenOnTheWay(t, path.join(dir, 'one.txt'), () => {
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, 'mine.txt'), 'mine');
  });
  await assert.rejects(moveEntry(path.join(dir, 'one.txt'), target), { code: 'EEXIST' });
  assert.equal(fs.readFileSync(path.join(dir, 'one.txt'), 'utf8'), 'one');
  assert.equal(fs.readFileSync(path.join(target, 'mine.txt'), 'utf8'), 'mine');
  fs.mkdirSync(path.join(dir, 'there'));
  fs.writeFileSync(path.join(dir, 'there', 'mine.txt'), 'mine');
  await assert.rejects(moveEntry(path.join(dir, 'src'), path.join(dir, 'there')), { code: 'EEXIST' });
  assert.deepEqual(names(path.join(dir, 'there')), ['mine.txt']);
  assert.deepEqual(names(path.join(dir, 'src')), ['a.txt', 'deep']);
});

test('what is neither a file, a folder nor a link is not copied, and the error says so', async (t) => {
  const dir = folder(t);
  gone(t);
  tree(dir, { 'src/a.txt': 'a', 'src/pipe': '' });
  const lstat = fs.promises.lstat;
  const pipe = path.join(dir, 'src', 'pipe');
  t.mock.method(fs.promises, 'lstat', async (at, ...rest) => (at === pipe ? { isDirectory: () => false, isSymbolicLink: () => false, isFile: () => false } : lstat.call(fs.promises, at, ...rest)));
  await assert.rejects(copyEntry(path.join(dir, 'src'), path.join(dir, 'src copy')), { code: 'ERR_UNSUPPORTED_ENTRY', message: /pipe: it is not a file, a folder or a link/ });
  assert.deepEqual(names(dir), ['src']);
});

test('a folder that cannot be written to is copied with its mode, which it gets once everything is in it', posix, async (t) => {
  const dir = folder(t);
  tree(dir, { 'src/ro/a.txt': 'a', 'src/ro/deep/b.txt': 'b', 'src/z.txt': 'z' });
  fs.chmodSync(path.join(dir, 'src', 'ro', 'deep'), 0o500);
  fs.chmodSync(path.join(dir, 'src', 'ro'), 0o500);
  try {
    await copyEntry(path.join(dir, 'src'), path.join(dir, 'src copy'));
    assert.equal(fs.statSync(path.join(dir, 'src copy', 'ro')).mode & 0o777, 0o500);
    assert.equal(fs.statSync(path.join(dir, 'src copy', 'ro', 'deep')).mode & 0o777, 0o500);
    assert.equal(fs.readFileSync(path.join(dir, 'src copy', 'ro', 'deep', 'b.txt'), 'utf8'), 'b');
  } finally {
    // The folders could not be removed by the clean-up of the test while they cannot be written to.
    for (const at of ['src/ro', 'src/ro/deep', 'src copy/ro', 'src copy/ro/deep']) fs.chmodSync(path.join(dir, at), 0o700);
  }
});
