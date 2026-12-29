// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { DEFAULT_FILE_VIEW, fileRows, type PullRequestFile } from '../model';

// The rest of the model is shared with the terminal interface and tested there (test/pulls-models.test.js).
describe('the files of a pull request on the phone', () => {
  const file = (path: string, lines: number | null, extra: Partial<PullRequestFile> = {}): PullRequestFile => ({
    path,
    oldPath: null,
    status: 'modified',
    insertions: 1,
    deletions: 0,
    patch: lines === null ? null : Array.from({ length: lines }, () => '+x').join('\n'),
    ...extra,
  });

  it('shows them as a tree at first, folders first and a chain of single folders on one row', () => {
    expect(DEFAULT_FILE_VIEW).toBe('tree');
    const files = [file('README.md', 1), file('apps/web/src/b.js', 1), file('apps/web/src/a.js', 1), file('apps/api/x.js', 1)];
    const show = (rows: ReturnType<typeof fileRows>) => rows.map((row) => (row.kind === 'folder' ? `${'  '.repeat(row.depth)}${row.name}/ (${row.count})${row.collapsed ? ' closed' : ''}` : `${'  '.repeat(row.depth)}${row.item.path}`));
    expect(show(fileRows(files, 'tree'))).toEqual(['apps/ (3)', '  api/ (1)', '    apps/api/x.js', '  web / src/ (2)', '    apps/web/src/a.js', '    apps/web/src/b.js', 'README.md']);
    expect(show(fileRows(files, 'tree', new Set(['apps/web/src'])))).toEqual(['apps/ (3)', '  api/ (1)', '    apps/api/x.js', '  web / src/ (2) closed', 'README.md']);
  });

  it("as a list, keeps GitHub's order, every file at the top level", () => {
    const files = [file('b/two.js', 1), file('a/one.js', 1)];
    expect(fileRows(files, 'list').map((row) => [row.kind, row.depth, row.name])).toEqual([
      ['file', 0, 'two.js'],
      ['file', 0, 'one.js'],
    ]);
  });
});
