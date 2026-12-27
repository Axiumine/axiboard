// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// file-management.ts: the answers of the explorer's actions to what the usual
// cases leave out: a folder the system cannot open, a rename to the same name,
// a name the file system cannot hold, a name that is not text, a copy name that
// is never free and a link that is pasted.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { manageProjectEntry, createProjectEntry, copyName, entryExists, checkEntryName, resolveTargetFolder, pasteProjectEntry } = require(srcPaths.file('file-management'));

function fixture(t) {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-file-cov-')));
  const root = path.join(temp, 'project');
  fs.mkdirSync(root);
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const shell = { showItemInFolder: () => {}, openPath: async () => '', trashItem: async () => {} };
  return { root, shell, run: (rel, action, name) => manageProjectEntry(root, rel, { action, newName: name }, { shell, confirmTrash: async () => true }) };
}

const TOO_LONG = 'n'.repeat(300);

test('a folder the system cannot open says why, and a rename to the name it has is cancelled', async (t) => {
  const { root, shell, run } = fixture(t);
  fs.mkdirSync(path.join(root, 'docs'));
  shell.openPath = async () => 'No application is set to open it';
  await assert.rejects(run('docs', 'open-folder'), { message: 'No application is set to open it' });
  const same = await run('docs', 'rename', 'docs');
  assert.equal(same.cancelled, true);
  assert.equal(fs.existsSync(path.join(root, 'docs')), true);
});

test('a name the file system cannot hold stops a rename, an existence check and a new entry with its own error', { skip: process.platform === 'win32' }, async (t) => {
  const { root, run } = fixture(t);
  fs.writeFileSync(path.join(root, 'a.txt'), 'keep');
  await assert.rejects(run('a.txt', 'rename', TOO_LONG), { code: 'ENAMETOOLONG' });
  assert.throws(() => entryExists(path.join(root, TOO_LONG)), { code: 'ENAMETOOLONG' });
  assert.throws(() => createProjectEntry(root, '', TOO_LONG, 'file'), { code: 'ENAMETOOLONG' });
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'keep');
});

test('a target folder that is not a project-relative path, and a name that is not text, are refused', (t) => {
  const { root } = fixture(t);
  assert.throws(() => resolveTargetFolder(root, path.join(root, 'abs')), /Invalid project-relative path/);
  assert.throws(() => resolveTargetFolder(root, 7), /Invalid project-relative path/);
  assert.deepEqual(resolveTargetFolder(root), { root, folder: root });
  assert.throws(() => createProjectEntry(root, '', 5, 'file'), /Enter a name/);
  assert.throws(() => createProjectEntry(root, '', ' / ', 'file'), /Enter a name/);
});

test('a copy name is searched up to 9999 and then the search ends with an error', (t) => {
  const { root } = fixture(t);
  assert.equal(copyName(root, 'a.txt', false), 'a copy.txt');
  const real = fs.lstatSync;
  t.mock.method(fs, 'lstatSync', (file, ...rest) => (String(file).startsWith(root + path.sep) ? {} : real.call(fs, file, ...rest)));
  assert.throws(() => copyName(root, 'a.txt', false), /Could not find a free name for the copy/);
});

test('a link is pasted as a link, never followed', { skip: process.platform === 'win32' }, async (t) => {
  const { root } = fixture(t);
  fs.mkdirSync(path.join(root, 'to'));
  fs.writeFileSync(path.join(root, 'real.txt'), 'target');
  fs.symlinkSync('real.txt', path.join(root, 'link.txt'));
  const pasted = await pasteProjectEntry({ projectPath: root, relativePath: 'link.txt' }, { projectPath: root, folderRelative: 'to' }, 'copy');
  assert.equal(pasted.newRelativePath, path.join('to', 'link.txt'));
  assert.equal(fs.lstatSync(path.join(root, 'to', 'link.txt')).isSymbolicLink(), true);
  assert.equal(fs.readlinkSync(path.join(root, 'to', 'link.txt')), 'real.txt');
});

test('an entry name is one name: text, not empty, not a dot, and with no separator', () => {
  assert.doesNotThrow(() => checkEntryName('notes.md'));
  for (const bad of [5, null, '', '  ', '.', '..', 'a/b', 'a\\b', 'a\0b']) assert.throws(() => checkEntryName(bad), /without path separators/, String(bad));
});
