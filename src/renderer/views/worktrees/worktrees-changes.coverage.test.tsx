// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A value in a quoted attribute with nothing in it, a changed file with no name, and the folder of the project's own
// worktree when the project has no folder of its own.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-changes.coverage.test.tsx
import { expect, test, vi } from 'vitest';
import { pageDeps } from './page-deps';
import { wtAttr, wtChangeRowParts } from './worktrees-changes';
import { wtFolderFor } from './worktrees-menus';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireShell();

test('an empty value is an empty attribute, and the rest is escaped', () => {
  expect(wtAttr(null)).toBe('');
  expect(wtAttr(undefined)).toBe('');
  expect(wtAttr(`a"b<c>&'`)).toBe('a&quot;b&lt;c&gt;&amp;&#39;');
});

test('a changed file with no path has no name, no folder and the icon of an empty name', () => {
  const icon = vi.spyOn(pageDeps, 'fileIconHtml').mockReturnValue('<i></i>');
  const parts = wtChangeRowParts({ path: '', status: 'modified' });
  expect(parts.name).toBe('');
  expect(parts.dir).toBe('');
  expect(parts.icon).toBe('<i></i>');
  expect(icon).toHaveBeenCalledWith('');
  expect(wtChangeRowParts({ path: 'src/a.ts', oldPath: 'src/b.ts', status: 'renamed' })).toMatchObject({ name: 'a.ts', dir: 'src', title: 'src/b.ts → src/a.ts\nUnstaged' });
  vi.restoreAllMocks();
});

test("the project folder's own worktree is its root, or its own path when the project has none", () => {
  const wt = { path: '/code/app', projectFolder: true };
  expect(wtFolderFor({ id: 'p', root: '/home/u/proj', folders: [] }, wt)).toEqual({ path: '/home/u/proj' });
  expect(wtFolderFor({ id: 'p', folders: [] }, wt)).toEqual({ path: '/code/app' });
  expect(wtFolderFor({ id: 'p', root: '', folders: null }, wt)).toEqual({ path: '/code/app' });
  expect(wtFolderFor({ id: 'p', root: '/x', folders: [] }, { path: '/code/app' })).toBeNull();
});
