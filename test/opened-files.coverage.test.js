// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const files = require(srcPaths.file('opened-files'));
const { normalizeOpenedFiles, addOpened, setPinned, setProjectPinned, checkDroppedPaths } = files;

const A = path.resolve('/demo/notes/a.md');
const B = path.resolve('/demo/notes/b.ts');
const C = path.resolve('/demo/notes/c.md');

test('the setting, the limits and the checks of a path and of a project key are the ones the app stores with', () => {
  assert.equal(files.OPENED_FILES_SETTING, 'openedFiles');
  assert.deepEqual([files.MAX_OPENED_FILES, files.MAX_PINNED_FILES, files.MAX_PINNED_PROJECTS], [200, 200, 200]);
  assert.equal(files.isFilePath(A), true);
  assert.equal(files.isFilePath('relative/a.md'), false);
  assert.equal(files.isFilePath(''), false);
  assert.equal(files.isFilePath(path.resolve('/') + 'x'.repeat(4097)), false);
  assert.equal(files.isProjectKey('-work-app'), true);
  assert.equal(files.isProjectKey(''), false);
  assert.equal(files.isProjectKey('k'.repeat(4097)), false);
  assert.equal(files.isProjectKey(7), false);
});

test('a stored list of pins or groups is cut at the limit, the first ones kept', () => {
  const many = Array.from({ length: 205 }, (_, i) => path.resolve(`/demo/pins/file-${i}.md`));
  const groups = Array.from({ length: 205 }, (_, i) => `-group-${i}`);
  const state = normalizeOpenedFiles({ pinned: many, pinnedProjects: groups });
  assert.equal(state.pinned.length, files.MAX_PINNED_FILES);
  assert.equal(state.pinned.at(-1), many[files.MAX_PINNED_FILES - 1]);
  assert.equal(state.pinnedProjects.length, files.MAX_PINNED_PROJECTS);
  assert.equal(state.pinnedProjects.at(-1), groups[files.MAX_PINNED_PROJECTS - 1]);
});

test('paths to open that are not a list, or none of them a file path, leave the opened files as they were', () => {
  const state = { opened: [{ filePath: A, openedAt: '2026-01-01T10:00:00.000Z' }], pinned: [], pinnedProjects: [] };
  assert.deepEqual(addOpened(state, 'not a list'), state);
  assert.deepEqual(addOpened(state, ['relative.md', 7, null]), state);
  assert.deepEqual(addOpened(undefined, undefined), { opened: [], pinned: [], pinnedProjects: [] });
});

test('unpinning what is not pinned changes nothing', () => {
  const state = { opened: [], pinned: [A], pinnedProjects: ['-one'] };
  assert.deepEqual(setPinned(state, B, false).pinned, [A]);
  assert.deepEqual(setProjectPinned(state, '-other', false).pinnedProjects, ['-one']);
  assert.deepEqual(setPinned(state, A, false).pinned, []);
});

test('dropped paths: a list is needed, an empty entry is named empty, and what is neither a file nor a folder is not a file', async () => {
  assert.deepEqual(await checkDroppedPaths('nope'), { files: [], rejected: [] });
  assert.deepEqual(await checkDroppedPaths([undefined, 0]), {
    files: [],
    rejected: [
      { filePath: '', reason: 'Not an absolute path' },
      { filePath: '', reason: 'Not an absolute path' },
    ],
  });
  const neither = { isFile: () => false, isDirectory: () => false };
  const folder = { isFile: () => false, isDirectory: () => true };
  const stat = async (filePath) => (filePath === A ? neither : folder);
  assert.deepEqual((await checkDroppedPaths([A, B], { stat })).rejected, [
    { filePath: A, reason: 'Not a file' },
    { filePath: B, reason: 'Folders cannot be opened' },
  ]);
});

test('a dropped file comes under its real path, so that a link to it or another spelling is the same file', async () => {
  const stat = async () => ({ isFile: () => true });
  const realpath = async () => B;
  assert.deepEqual(await checkDroppedPaths([A, B], { stat, realpath }), { files: [B], rejected: [], linked: [[A, B]] });
  // One whose real path cannot be had stays as it was given.
  const broken = async () => {
    throw new Error('gone');
  };
  assert.deepEqual(await checkDroppedPaths([A], { stat, realpath: broken }), { files: [A], rejected: [] });
});

test('a file opened through a symbolic link and by its own path is one file', { skip: process.platform === 'win32' && 'symbolic links' }, async (t) => {
  const fs = require('node:fs');
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-real-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(fs.realpathSync(dir), 'note.md');
  fs.writeFileSync(file, 'hi');
  const link = path.join(dir, 'link.md');
  fs.symlinkSync(file, link);
  assert.deepEqual(await checkDroppedPaths([link, file]), { files: [file], rejected: [], linked: [[link, file]] });
});

test('an entry and a pin saved under the path of a link become the real path when the file is opened again', () => {
  const state = { opened: [{ filePath: A, openedAt: '2026-01-01T00:00:00.000Z' }], pinned: [A, C] };
  const next = addOpened(state, [B], undefined, [[A, B]]);
  assert.deepEqual(
    next.opened.map((entry) => entry.filePath),
    [B],
  );
  assert.deepEqual(next.pinned, [B, C], 'the pin stays where it was');
  // Both spellings saved already: one stays.
  const both = addOpened({ opened: [{ filePath: B }, { filePath: A }], pinned: [A, B] }, [B], undefined, [[A, B]]);
  assert.deepEqual([both.opened.map((entry) => entry.filePath), both.pinned], [[B], [B]]);
  // A pin of a file that was never opened is a row of its own (an agent file): it keeps its path.
  assert.deepEqual(addOpened({ pinned: [A] }, [B], undefined, [[A, B]]).pinned, [A]);
});
