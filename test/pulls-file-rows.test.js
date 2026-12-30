// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The changed files of a pull request as rows: a tree of folders, or GitHub's list.
'use strict';
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { fileRows } = require('../shared/src/pulls-detail-model.ts');

describe('the files of a pull request as rows', () => {
  const file = (path) => ({ path, oldPath: null, status: 'modified', insertions: 1, deletions: 0, patch: null });
  const line = (row) => {
    const indent = '  '.repeat(row.depth);
    if (row.kind === 'file') return `${indent}${row.item.path}`;
    return `${indent}${row.name}/ (${row.count})${row.collapsed ? ' closed' : ''}`;
  };
  const show = (rows) => rows.map(line);
  const files = [file('README.md'), file('apps/web/src/b.js'), file('apps/web/src/a.js'), file('apps/api/x.js')];

  it('shows them as a tree, folders first and a chain of single folders on one row', () => {
    assert.deepEqual(show(fileRows(files, 'tree')), ['apps/ (3)', '  api/ (1)', '    apps/api/x.js', '  web / src/ (2)', '    apps/web/src/a.js', '    apps/web/src/b.js', 'README.md']);
    assert.deepEqual(show(fileRows(files, 'tree', new Set(['apps/web/src']))), ['apps/ (3)', '  api/ (1)', '    apps/api/x.js', '  web / src/ (2) closed', 'README.md']);
  });

  it("as a list, keeps GitHub's order, every file at the top level", () => {
    assert.deepEqual(
      fileRows([file('b/two.js'), file('a/'), file('a/one.js')], 'list').map((row) => [row.kind, row.depth, row.name]),
      [
        ['file', 0, 'two.js'],
        ['file', 0, 'a/'],
        ['file', 0, 'one.js'],
      ],
    );
    assert.equal(fileRows([file('/')], 'list')[0].name, '/');
  });
});
