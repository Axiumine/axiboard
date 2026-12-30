// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Changes tab's pure helpers (changes-model.ts): the state of a new tab, names, the lists by side, the
// selection, the warnings, the diff notes and the compact tree, with the inputs that take each branch.
// Run: npx vitest run src/renderer/views/git-changes/changes-model.coverage.test.tsx
import { expect, test } from 'vitest';
import type { ParsedDiff } from '../../../../shared/src/git-diff-model';
import { buildGitChangeTree, gitChangeCode, gitCodeClass, gitDiffKey, gitDiffNote, gitDiffSide, gitDiffSideLabel, gitEditKey, gitRepoName, gitSelectedItem, gitSelectionKey, gitSideCode, gitSideItems, gitSideLists, gitSyncText, gitTreeRows, gitWarnings, newTabState, pathBasename } from './changes-model';
import type { GitChange, GitRepo, Item } from './changes-model';
import { unchecked } from '../../../../testing/stand-in';
import { wireGitChanges } from '../../app/wire/git-changes';

wireGitChanges();

const change = (path: string, extra: Partial<GitChange> = {}): GitChange => ({ path, status: 'modified', ...extra });
const repo = (extra: Partial<GitRepo> = {}): GitRepo => ({
  path: '/r',
  git: true,
  ahead: 0,
  behind: 0,
  commits: [],
  stats: { insertions: 0, deletions: 0 },
  changes: [],
  ...extra,
});

test('a new tab starts on the history view with nothing selected', () => {
  const state = newTabState();
  expect(state.workspaceView).toBe('history');
  expect(state.repositories).toBeNull();
  expect(state.selectedRepo).toBeNull();
  expect(state.busy).toBe(false);
  expect(state.request).toBe(0);
  expect(state.error).toBe('');
  expect(state.selectedFiles.size + state.selectionHint.size + state.diffs.size + state.picked.size + state.editors.size).toBe(0);
});

test('pathBasename is the last part of a path of either kind, and the path itself when it has no part', () => {
  expect(pathBasename('/a/b/c.txt')).toBe('c.txt');
  expect(pathBasename('C:\\a\\b')).toBe('b');
  expect(pathBasename('/')).toBe('/');
  expect(pathBasename('')).toBe('');
  expect(pathBasename(null)).toBe('');
  expect(pathBasename(undefined)).toBe('');
});

test('a repository is named by its label, else its folder, else its path', () => {
  expect(gitRepoName({ path: '/a/b', label: 'project' })).toBe('project');
  expect(gitRepoName({ path: '/a/b', label: '' })).toBe('b');
  expect(gitRepoName({ path: '/a/b', label: 3 })).toBe('b');
  expect(gitRepoName({ path: '/a/b' })).toBe('b');
  expect(gitRepoName({ path: '' })).toBe('');
});

test('the sync text says no upstream, up to date, or what is ahead and behind', () => {
  expect(gitSyncText(repo({ ahead: null, behind: null }))).toBe('No upstream');
  expect(gitSyncText(repo({ ahead: 1, behind: null }))).toBe('No upstream');
  expect(gitSyncText(repo({ ahead: null, behind: 2 }))).toBe('No upstream');
  expect(gitSyncText(repo())).toBe('Up to date');
  expect(gitSyncText(repo({ ahead: 2 }))).toBe('2 ahead');
  expect(gitSyncText(repo({ behind: 3 }))).toBe('3 behind');
  expect(gitSyncText(repo({ ahead: 2, behind: 3 }))).toBe('2 ahead · 3 behind');
});

test('the code of a change is its status letter, M for a status it does not know', () => {
  const letters = { conflicted: '!', untracked: '?', added: 'A', deleted: 'D', renamed: 'R', modified: 'M' };
  for (const [status, letter] of Object.entries(letters)) expect(gitChangeCode(change('f', { status }))).toBe(letter);
  expect(gitChangeCode(change('f', { status: 'copied' }))).toBe('M');
});

test('the lists by side: merge, staged, unstaged, a file changed again in both of the last two', () => {
  const lists = gitSideLists([
    change('c', { status: 'conflicted', indexStatus: 'U', worktreeStatus: 'U' }),
    change('s', { indexStatus: 'M', worktreeStatus: ' ' }),
    change('both', { indexStatus: 'A', worktreeStatus: 'M' }),
    change('u', { status: 'untracked', indexStatus: '?', worktreeStatus: '?' }),
    change('old'),
    change('old-untracked', { status: 'untracked' }),
  ]);
  expect(lists.merge.map((item) => item.path)).toEqual(['c']);
  expect(lists.staged.map((item) => item.path)).toEqual(['s', 'both']);
  expect(lists.unstaged.map((item) => item.path)).toEqual(['both', 'u', 'old', 'old-untracked']);
});

test('the letter a side shows: merge, untracked, its own letter, else the status letter', () => {
  expect(gitSideCode(change('f'), 'merge')).toBe('!');
  expect(gitSideCode(change('f', { status: 'conflicted' }), 'staged')).toBe('!');
  expect(gitSideCode(change('f', { status: 'untracked' }), 'unstaged')).toBe('U');
  expect(gitSideCode(change('f', { indexStatus: 'A', worktreeStatus: 'D' }), 'staged')).toBe('A');
  expect(gitSideCode(change('f', { indexStatus: 'A', worktreeStatus: 'D' }), 'unstaged')).toBe('D');
  expect(gitSideCode(change('f', { status: 'renamed', indexStatus: 'X' }), 'staged')).toBe('R');
  expect(gitSideCode(change('f', { status: 'added' }), 'unstaged')).toBe('A');
});

test('the class of a code, and the side and label of a diff', () => {
  expect(['A', 'U', 'D', 'R', 'C', '!', 'M', 'T'].map(gitCodeClass)).toEqual(['added', 'untracked', 'deleted', 'renamed', 'renamed', 'conflicted', 'modified', 'modified']);
  expect(gitDiffSide('staged')).toBe('staged');
  expect(gitDiffSide('merge')).toBe('unstaged');
  expect(gitDiffSideLabel('merge', change('f'))).toBe('Merge conflict');
  expect(gitDiffSideLabel('staged', change('f'))).toBe('Staged');
  expect(gitDiffSideLabel('unstaged', change('f', { status: 'untracked' }))).toBe('Untracked');
  expect(gitDiffSideLabel('unstaged', change('f'))).toBe('Unstaged');
});

test('the items of every side come in the order merge, staged, unstaged', () => {
  const items = gitSideItems([change('u', { worktreeStatus: 'M' }), change('s', { indexStatus: 'M' }), change('c', { status: 'conflicted' })]);
  expect(items.map((item) => `${item.side}:${item.change.path}`)).toEqual(['merge:c', 'staged:s', 'unstaged:u']);
});

test('the selected item: the remembered one, one near where it was, the first, or none', () => {
  const state = newTabState();
  const target = { path: '/r' };
  const items: Item[] = [
    { side: 'staged', change: change('a') },
    { side: 'staged', change: change('b') },
    { side: 'unstaged', change: change('c') },
  ];
  // Nothing remembered: the first.
  expect(gitSelectedItem(state, target, items)).toBe(items[0]);
  expect(gitSelectedItem(state, target, [])).toBeNull();
  // The remembered key is there.
  state.selectedFiles.set('/r', 'unstaged\0c');
  expect(gitSelectedItem(state, target, items)).toBe(items[2]);
  // Gone, no hint: the first.
  state.selectedFiles.set('/r', 'staged\0gone');
  expect(gitSelectedItem(state, target, items)).toBe(items[0]);
  // Gone, hint at an index past the end of its side: the last of the side.
  state.selectionHint.set('/r', { side: 'staged', path: 'gone', index: 9 });
  expect(gitSelectedItem(state, target, items)).toBe(items[1]);
  // Gone, hint for a side with no item left: the same path elsewhere, else none of them (the first).
  state.selectionHint.set('/r', { side: 'merge', path: 'c', index: 0 });
  expect(gitSelectedItem(state, target, items)).toBe(items[2]);
  state.selectionHint.set('/r', { side: 'merge', path: 'nowhere', index: 0 });
  expect(gitSelectedItem(state, target, items)).toBe(items[0]);
  expect(gitSelectedItem(state, target, [])).toBeNull();
});

test('the warnings: an operation, conflicts (one or more), a detached head with or without a name', () => {
  expect(gitWarnings(repo())).toBe('');
  expect(gitWarnings(repo({ operation: 'rebase' }))).toBe('Rebase in progress');
  expect(gitWarnings(repo({ changes: [change('a', { status: 'conflicted' })] }))).toBe('1 conflicted file');
  expect(gitWarnings(repo({ changes: [change('a', { status: 'conflicted' }), change('b', { status: 'conflicted' })] }))).toBe('2 conflicted files');
  expect(gitWarnings(repo({ detached: true, head: 'abc123' }))).toBe('Detached at abc123');
  expect(gitWarnings(repo({ detached: true }))).toBe('Detached at HEAD');
  expect(gitWarnings(repo({ operation: 'merge', detached: true, head: 'x', changes: [change('a', { status: 'conflicted' })] }))).toBe('Merge in progress · 1 conflicted file · Detached at x');
});

test('the note of a diff names a new, deleted, renamed or mode-changed file and a binary one', () => {
  expect(gitDiffNote(null)).toBe('');
  expect(gitDiffNote(undefined)).toBe('');
  const lines = ['new file mode 100644', 'deleted file mode 100644', 'rename from old.txt', 'old mode 100644', 'new mode 100755', 'index 1..2', '--- a', '+++ b'];
  const parsed = unchecked<ParsedDiff>({ header: lines.map((_, index) => index), lines, binary: true });
  expect(gitDiffNote(parsed)).toBe('New file · Deleted file · Renamed from old.txt · Mode 100644 · → 100755 · Binary file');
  expect(gitDiffNote(unchecked<ParsedDiff>({ header: [], lines: [], binary: false }))).toBe('');
});

test('the tree puts folders first, merges a folder with a single folder child, and lists a file with no path as itself', () => {
  const tree = buildGitChangeTree([change('src/app/a.ts'), change('src/app/b.ts'), change('z.txt'), change('src/main/x.ts'), change('docs/10.md'), change('docs/2.md'), change('/'), change('')]);
  expect(tree.map((node) => `${node.kind}:${node.name}`)).toEqual(['folder:docs', 'folder:src', 'file:', 'file:/', 'file:z.txt']);
  const rows = gitTreeRows(tree, new Set(['src']), '');
  expect(rows.map((row) => `${row.depth}:${row.kind}:${row.key}`)).toEqual(['0:folder:docs', '1:file:docs/2.md', '1:file:docs/10.md', '0:folder:src', '0:file:', '0:file:/', '0:file:z.txt']);
  expect(rows.find((row) => row.kind === 'folder' && row.key === 'src')).toMatchObject({ count: 3, collapsed: true });
  expect(
    gitTreeRows(tree, new Set(), 'staged')
      .map((row) => row.key)
      .slice(0, 2),
  ).toEqual(['staged/docs', 'staged/docs/2.md']);
});

test('a folder whose only child is a folder is one row of the tree, like the compact folders of an editor', () => {
  const tree = buildGitChangeTree([change('a/b/c/file.ts')]);
  expect(tree).toMatchObject([{ kind: 'folder', name: 'a/b/c', children: [{ kind: 'file', name: 'file.ts' }] }]);
});

test('the keys of a selection, a diff and an edit are told apart by a NUL, with the diff on its staged or unstaged side', () => {
  expect(gitSelectionKey('staged', 'a.ts')).toBe('staged\0a.ts');
  expect(gitDiffKey({ path: '/r' }, 'staged', 'a.ts')).toBe('/r\0staged\0a.ts');
  expect(gitDiffKey({ path: '/r' }, 'merge', 'a.ts')).toBe('/r\0unstaged\0a.ts');
  expect(gitEditKey({ path: '/r' }, 'a.ts')).toBe('/r\0a.ts');
});
