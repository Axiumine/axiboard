// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The functions of the editor tabs that do not need a bar (editor-tabs.tsx): the labels of the tabs, the folder a
// file belongs to, which tabs a close action closes, the order of the pinned ones, what is remembered, the mark of a
// syntax check.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { app } from '../../app/shell/state';
import { exactly, must } from '../../../../testing/test-dom';
import { announceEditorTabs, editorFileName, editorPinnedFirst, editorProjectName, editorProjectRoot, editorRelativePath, editorTabLabels, editorTabSyntax, editorTabsAfterPin, editorTabsToClose, storedEditorTabs } from './editor-tabs';
import { unchecked } from '../../../../testing/stand-in';

beforeEach(() => localStorage.clear());
afterEach(() => {
  app.cachedProjectTreeAll = { projects: [] };
});

const labels = (...files: [string, string?][]): string[] => editorTabLabels(files.map(([filePath, project]) => (project === undefined ? { filePath } : { filePath, project })));

describe('editorTabLabels', () => {
  test('is the name of a file when no other has it', () => {
    expect(labels(['/a/one.md'], ['/b/two.md'])).toEqual(['one.md', 'two.md']);
  });

  test('adds the folders of files of one name, back to where their paths differ', () => {
    expect(labels(['/a/src/index.ts'], ['/a/lib/index.ts'], ['/a/src/other.ts'])).toEqual(['src/index.ts', 'lib/index.ts', 'other.ts']);
    expect(labels(['/x/a/src/index.ts'], ['/x/b/src/index.ts'])).toEqual(['a/src/index.ts', 'b/src/index.ts']);
    expect(labels(['/a/index.ts'], ['/index.ts'])).toEqual(['a/index.ts', 'index.ts']);
  });

  test('says the whole path of a file that is the end of another path', () => {
    expect(labels(['/a/b.ts'], ['/a/b.ts'])).toEqual(['a/b.ts', 'a/b.ts']);
    expect(labels(['/'])).toEqual(['/']);
  });

  test('puts the project first for files of one name in different projects', () => {
    expect(labels(['/p/one/index.ts', 'One'], ['/p/two/index.ts', 'Two'])).toEqual(['One · index.ts', 'Two · index.ts']);
    expect(labels(['/p/one/index.ts', 'One'], ['/p/two/index.ts', 'Two'], ['/p/one/lib/index.ts', 'One'])).toEqual(['One · one/index.ts', 'Two · index.ts', 'One · lib/index.ts']);
    expect(labels(['/p/one/index.ts', 'One'], ['/p/two/index.ts'])).toEqual(['One · index.ts', 'two/index.ts']);
  });

  test('keeps the label of a file without a project that two projects share with a copy of itself', () => {
    expect(labels(['/a/index.ts', 'X'], ['/b/index.ts'], ['/b/index.ts'])).toEqual(['X · index.ts', 'b/index.ts', 'b/index.ts']);
  });

  test('tells apart the files two projects of one name have', () => {
    expect(labels(['/p/a/index.ts', 'Same'], ['/q/b/index.ts', 'Same'], ['/r/c/index.ts', 'Other'])).toEqual(['Same · a/index.ts', 'Same · b/index.ts', 'Other · index.ts']);
  });
});

describe('editorRelativePath', () => {
  test('is the path under a root, with the separators the path has', () => {
    expect(editorRelativePath('/repo', '/repo/src/a.ts')).toBe('src/a.ts');
    expect(editorRelativePath('/repo/', '/repo/src/a.ts')).toBe('src/a.ts');
    expect(editorRelativePath('C:\\repo', 'C:\\repo\\src\\a.ts')).toBe('src\\a.ts');
  });

  test('is null without a root, outside it, or for the root itself', () => {
    expect(editorRelativePath(null, '/repo/a.ts')).toBeNull();
    expect(editorRelativePath(undefined, '/repo/a.ts')).toBeNull();
    expect(editorRelativePath('', '/repo/a.ts')).toBeNull();
    expect(editorRelativePath('/repo', '/repository/a.ts')).toBeNull();
    expect(editorRelativePath('/repo', '/repo/')).toBeNull();
  });
});

describe('editorProjectRoot', () => {
  test('is the deepest folder of a project that holds the file, with its project', () => {
    Object.assign(app, {
      cachedProjectTreeAll: {
        projects: [
          { id: 'p1', name: 'One', root: '/work/one', folders: [{ path: '/work/one/deep' }, null, { path: undefined }] },
          { id: 'p2', name: 'Two', root: '/work' },
          { id: 'p3', name: 'Three', folders: [{ path: '/elsewhere' }] },
        ],
      },
    });
    expect(editorProjectRoot('/work/one/deep/a.ts')).toEqual({ root: '/work/one/deep', projectId: 'p1', name: 'One' });
    expect(editorProjectRoot('/work/one/a.ts')).toEqual({ root: '/work/one', projectId: 'p1', name: 'One' });
    expect(editorProjectRoot('/work/other/a.ts')).toEqual({ root: '/work', projectId: 'p2', name: 'Two' });
    expect(editorProjectRoot('/elsewhere/a.ts')).toEqual({ root: '/elsewhere', projectId: 'p3', name: 'Three' });
    expect(editorProjectRoot('/nowhere/a.ts')).toBeNull();
    expect(editorProjectName('/work/one/a.ts')).toBe('One');
    expect(editorProjectName('/nowhere/a.ts')).toBe('');
  });

  test('is null for a window without a project tree', () => {
    app.cachedProjectTreeAll = unchecked(null);
    expect(editorProjectRoot('/work/a.ts')).toBeNull();
    app.cachedProjectTreeAll = unchecked({});
    expect(editorProjectRoot('/work/a.ts')).toBeNull();
  });
});

describe('editorTabsToClose', () => {
  type T = { name: string; pinned?: boolean };
  const [a, b, c, d] = exactly(4, [{ name: 'a' }, { name: 'b', pinned: true }, { name: 'c' }, { name: 'd' }] as T[]);
  const tabs = [a, b, c, d];
  const names = (list: T[]): string[] => list.map((tab) => tab.name);

  test('closes every tab for all, the clicked one for close, the unpinned others for others', () => {
    expect(names(editorTabsToClose(tabs, 'all', c))).toEqual(['a', 'b', 'c', 'd']);
    expect(names(editorTabsToClose(tabs, 'close', b))).toEqual(['b']);
    expect(names(editorTabsToClose(tabs, 'others', c))).toEqual(['a', 'd']);
    expect(names(editorTabsToClose(tabs, 'right', a))).toEqual(['c', 'd']);
  });

  test('closes the saved tabs that are not pinned, and nothing for an unknown tab or action', () => {
    expect(names(editorTabsToClose(tabs, 'saved', a, (tab) => tab === c))).toEqual(['a', 'd']);
    expect(names(editorTabsToClose(tabs, 'saved', a))).toEqual(['a', 'c', 'd']);
    expect(editorTabsToClose(tabs, 'others', { name: 'x' })).toEqual([]);
    expect(editorTabsToClose(tabs, 'sideways', a)).toEqual([]);
    expect(names(editorTabsToClose(tabs, 'all', { name: 'x' }))).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('pinning', () => {
  type T = { name: string; pinned?: boolean };
  test('puts the pinned tabs first, each group in its order', () => {
    const tabs: T[] = [{ name: 'a' }, { name: 'b', pinned: true }, { name: 'c' }, { name: 'd', pinned: true }];
    expect(editorPinnedFirst(tabs).map((tab) => tab.name)).toEqual(['b', 'd', 'a', 'c']);
  });

  test('moves a tab to where the pinned ones end when it is pinned or let go', () => {
    const [b, a, c] = exactly(3, [{ name: 'b', pinned: true }, { name: 'a' }, { name: 'c' }] as T[]);
    const pinned = editorTabsAfterPin([b, a, c], c, true);
    expect(pinned.map((tab) => tab.name)).toEqual(['b', 'c', 'a']);
    expect(c.pinned).toBe(true);
    const unpinned = editorTabsAfterPin(pinned, b, 0);
    expect(unpinned.map((tab) => tab.name)).toEqual(['c', 'b', 'a']);
    expect(b.pinned).toBe(false);
  });
});

describe('editorFileName', () => {
  test('is the last part of a path with either separator, else the path', () => {
    expect(editorFileName('/a/b/c.ts')).toBe('c.ts');
    expect(editorFileName('C:\\a\\c.ts')).toBe('c.ts');
    expect(editorFileName('/a/b/')).toBe('/a/b/');
    expect(editorFileName(null)).toBe('');
    expect(editorFileName(undefined)).toBe('');
  });
});

describe('storedEditorTabs', () => {
  test('reads the files remembered, and only those with a path', () => {
    localStorage.setItem('k', JSON.stringify({ files: [{ path: '/a', used: 2 }, null, { path: '' }, { path: 5 }, { path: '/b', pinned: true }] }));
    expect(storedEditorTabs('k')).toEqual([
      { path: '/a', used: 2 },
      { path: '/b', pinned: true },
    ]);
  });

  test('is empty for nothing remembered, for something that is not a list, and for text that is not JSON', () => {
    expect(storedEditorTabs('missing')).toEqual([]);
    localStorage.setItem('k', JSON.stringify({ files: 'no' }));
    expect(storedEditorTabs('k')).toEqual([]);
    localStorage.setItem('k', 'null');
    expect(storedEditorTabs('k')).toEqual([]);
    localStorage.setItem('k', '{broken');
    expect(storedEditorTabs('k')).toEqual([]);
  });
});

describe('announceEditorTabs', () => {
  test('tells the window, and stays quiet in one that cannot be told', () => {
    const heard = vi.fn();
    window.addEventListener('editor-tabs-changed', heard);
    announceEditorTabs();
    expect(heard).toHaveBeenCalledTimes(1);
    const original = window.dispatchEvent;
    Object.defineProperty(window, 'dispatchEvent', { configurable: true, value: undefined });
    announceEditorTabs();
    Object.defineProperty(window, 'dispatchEvent', { configurable: true, value: original });
    window.removeEventListener('editor-tabs-changed', heard);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe('editorTabSyntax', () => {
  test('is null without a check, else the mark with whether the file is valid', () => {
    expect(editorTabSyntax(null)).toBeNull();
    expect(editorTabSyntax(undefined)).toBeNull();
    const valid = must(editorTabSyntax({ errors: 0, warnings: 1 }));
    expect([valid.valid, valid.element.className, valid.element.title]).toEqual([true, 'editor-tab-syntax valid', 'Valid syntax (1 warning)']);
    const invalid = must(editorTabSyntax({ errors: 2, first: 'line 4' }));
    expect([invalid.valid, invalid.element.className, invalid.element.title]).toEqual([false, 'editor-tab-syntax invalid', '2 syntax errors: line 4']);
  });
});
