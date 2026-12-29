// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const tree = require('../shared/src/files-tree.ts');

const entry = (relativePath, type = 'file') => ({ name: relativePath.split('/').pop(), relativePath, type, size: 1, viewable: true, previewType: 'text' });

test('a project has its folder and every attached one as roots', () => {
  const folders = [{ path: '/w/app', mode: 'worktree', branch: 'feat' }, { path: '/w/lib', mode: 'in-place', branch: 'lib' }, { path: '/w/app', mode: 'in-place' }, { path: '/p', mode: 'in-place' }, null];
  assert.deepEqual(tree.filesRoots({ root: '/p', folders }), [
    { path: '/p', label: 'Project', kind: 'project' },
    { path: '/w/app', label: 'app · feat', kind: 'worktree', name: 'app', branch: 'feat' },
    { path: '/w/lib', label: 'lib', kind: 'folder', name: 'lib' },
  ]);
  assert.equal(tree.filesRoots({ root: '/p' }).length, 1);
  assert.deepEqual(tree.folderParts('/', null), { name: '/' });
});

test('the rows of a tree: hidden names left out, open folders followed', () => {
  const listings = { '': [entry('.git', 'directory'), entry('src', 'directory'), entry('a.md')], src: [entry('src/b.ts'), entry('src/c', 'directory')] };
  const rows = tree.treeRows(listings, new Set(['src', 'src/c']));
  assert.deepEqual(
    rows.map((row) => [row.entry.relativePath, row.depth]),
    [
      ['src', 0],
      ['src/b.ts', 1],
      ['src/c', 1],
      ['a.md', 0],
    ],
  );
  assert.deepEqual(tree.treeRows({}, new Set()), []);
  assert.ok(tree.HIDDEN_NAMES.has('.DS_Store'));
});

test('only folders whose parents are open are listed', () => {
  assert.deepEqual(tree.foldersToList(new Set(['b/c', 'b', 'x/y', 'a'])), ['', 'a', 'b', 'b/c']);
});

test('sizes, parents, paste targets and renamed folders', () => {
  assert.equal(tree.byteSize(512), '512 B');
  assert.equal(tree.byteSize(34 * 1024), '34 KB');
  assert.equal(tree.byteSize(2.5 * 1024 * 1024), '2.5 MB');
  assert.equal(tree.parentRelative('a/b/c'), 'a/b');
  assert.equal(tree.parentRelative('a'), '');
  assert.equal(tree.pasteTarget(null), '');
  assert.equal(tree.pasteTarget(entry('a/b', 'directory')), 'a/b');
  assert.equal(tree.pasteTarget(entry('a/b.md')), 'a');
  assert.deepEqual(tree.remapExpanded(['a', 'a/b', 'ab'], 'a', 'z'), ['z', 'z/b', 'ab']);
  assert.deepEqual(tree.remapExpanded(['a', 'a/b', 'ab'], 'a', null), ['ab']);
});
