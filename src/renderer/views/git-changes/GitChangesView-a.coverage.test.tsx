// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Changes tab (GitChangesView.tsx), first part: the lists by side, their rows, folders and headings, driven the way
// a user drives them: clicks, keys, the right-click menu and the buttons of a row.
// Run: npx vitest run src/renderer/views/git-changes/GitChangesView-a.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { renderProjectGitTab } from './GitChangesView';
import { tabState } from './changes-store';
import { pageDeps } from './page-deps';
import type { GitChange, GitRepo } from './changes-model';
import { callsOf, first } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { wireGitChanges } from '../../app/wire/git-changes';

wireGitChanges();

const tick = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const DIFF = ['diff --git a/f b/f', '--- a/f', '+++ b/f', '@@ -1,2 +1,2 @@', ' keep', '-old', '+new', ''].join('\n');
const original = { ...pageDeps };
const confirm = vi.fn<(question: unknown) => Promise<boolean>>(() => Promise.resolve(true));
const showContextMenu = vi.fn();
const openCommitDialog = vi.fn();
let n = 0;
let calls: unknown[][];

/** A change whose two status letters (index, then working tree) are `codes`. */
const change = (path: string, status: string, codes: string, extra: Partial<GitChange> = {}): GitChange => ({ path, status, indexStatus: codes.charAt(0), worktreeStatus: codes.charAt(1), ...extra });
const CHANGES: GitChange[] = [change('src/app/a.ts', 'modified', ' M'), change('src/app/b.ts', 'modified', 'M '), change('src/app/c.ts', 'modified', 'MM'), change('docs/new.md', 'untracked', '??'), change('conflict.txt', 'conflicted', 'UU'), change('moved.ts', 'renamed', 'R ', { oldPath: 'old.ts' })];
const repoOf = (changes: GitChange[] = CHANGES): GitRepo => ({ path: '/work/shop', git: true, branch: 'main', ahead: 0, behind: 0, commits: [], stats: { insertions: 0, deletions: 0 }, changes });

function setApi(extra: Record<string, unknown> = {}, changes?: GitChange[]): void {
  calls = [];
  const method =
    (name: string, answer: unknown) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      return Promise.resolve(answer);
    };
  Object.assign(window, {
    api: {
      getProjectGitInfo: method('info', { ok: true, repositories: [repoOf(changes)] }),
      getProjectGitDiff: method('diff', { ok: true, diff: DIFF, diffId: 'd1' }),
      stageProjectGitFiles: method('stage', { ok: true }),
      discardProjectGitFiles: method('discard', { ok: true }),
      ignoreProjectGitPaths: method('ignore', { ok: true }),
      runGitGraphAction: method('run', { ok: true }),
      ...extra,
    },
  });
}

async function mount(extra: Record<string, unknown> = {}, changes?: GitChange[]) {
  setApi(extra, changes);
  const body = document.createElement('div');
  document.body.appendChild(body);
  const project = { id: `gcv-a-${++n}` };
  renderProjectGitTab(project, body);
  await tick();
  return { body, project, state: tabState(project.id) };
}

const rows = (body: HTMLElement, selector: string): HTMLElement[] => [...body.querySelectorAll<HTMLElement>(selector)];
const keys = (body: HTMLElement): string[] => rows(body, '[role="treeitem"]').map((row) => row.dataset.key ?? '');
const act = (row: HTMLElement, name: string): HTMLElement => first(row, `[data-act="${name}"]`);
const rowOf = (body: HTMLElement, key: string): HTMLElement => unchecked<HTMLElement>(rows(body, '[role="treeitem"]').find((row) => row.dataset.key === key));

beforeEach(() => {
  localStorage.clear();
  confirm.mockClear();
  confirm.mockResolvedValue(true);
  showContextMenu.mockClear();
  openCommitDialog.mockClear();
  Object.assign(pageDeps, {
    gitChangesConfirm: confirm,
    showContextMenu,
    openCommitDialog,
    fileIconHtml: (name: string) => `<i class="fi" data-name="${name}"></i>`,
    gitGraphRefreshAfterCommit: vi.fn(),
    knIsAttached: () => false,
  });
});
afterEach(() => {
  Object.assign(pageDeps, original);
  document.body.replaceChildren();
});

const TREE_KEYS = ['merge\0conflict.txt', 'staged/src/app', 'staged\0src/app/b.ts', 'staged\0src/app/c.ts', 'staged\0moved.ts', 'unstaged/docs', 'unstaged\0docs/new.md', 'unstaged/src/app', 'unstaged\0src/app/a.ts', 'unstaged\0src/app/c.ts'];

test('every side gets a heading with its files, as a tree of compact folders by default', async () => {
  const { body } = await mount();
  expect(rows(body, '.git-file-group-label').map((label) => label.textContent)).toEqual(['Merge Changes', 'Staged Changes', 'Changes']);
  expect(rows(body, '.git-file-group-count').map((count) => count.textContent)).toEqual(['1', '3', '3']);
  expect(keys(body)).toEqual(TREE_KEYS);
  expect(rowOf(body, 'staged/src/app').querySelector('.git-folder-count')?.textContent).toBe('2');
  expect(rowOf(body, 'staged\0moved.ts').title).toBe('old.ts → moved.ts\nStaged');
  expect(rowOf(body, 'merge\0conflict.txt').classList.contains('selected')).toBe(true);
});

test('as a list every file is a row of its own, with its folder beside it', async () => {
  localStorage.setItem('gitChangesView', 'list');
  const { body } = await mount();
  expect(keys(body)).toEqual(['merge\0conflict.txt', 'staged\0src/app/b.ts', 'staged\0src/app/c.ts', 'staged\0moved.ts', 'unstaged\0src/app/a.ts', 'unstaged\0src/app/c.ts', 'unstaged\0docs/new.md']);
  expect(rowOf(body, 'unstaged\0src/app/a.ts').querySelector('.git-file-dir')?.textContent).toBe('src/app');
  expect(rowOf(body, 'staged\0moved.ts').querySelector('.git-file-dir')?.textContent).toBe('');
});

test('a click selects a file and reads its diff; Enter and Space do the same from the keyboard', async () => {
  const { body, state } = await mount();
  fireEvent.click(rowOf(body, 'unstaged\0src/app/a.ts'));
  await tick();
  expect(state.selectedFiles.get('/work/shop')).toBe('unstaged\0src/app/a.ts');
  expect(calls.some((call) => call[0] === 'diff' && call[3] === 'src/app/a.ts')).toBe(true);
  fireEvent.keyDown(rowOf(body, 'unstaged\0docs/new.md'), { key: 'Enter' });
  expect(state.selectedFiles.get('/work/shop')).toBe('unstaged\0docs/new.md');
  fireEvent.keyDown(rowOf(body, 'staged\0src/app/b.ts'), { key: ' ' });
  expect(state.selectedFiles.get('/work/shop')).toBe('staged\0src/app/b.ts');
  fireEvent.keyDown(rowOf(body, 'staged\0src/app/c.ts'), { key: 'a' });
  expect(state.selectedFiles.get('/work/shop')).toBe('staged\0src/app/b.ts');
});

test('the arrow keys move to the next row, selecting a file and only focusing a folder', async () => {
  const { body, state } = await mount();
  const first = rowOf(body, 'staged\0src/app/b.ts');
  fireEvent.keyDown(first, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(rowOf(body, 'staged\0src/app/c.ts'));
  expect(state.selectedFiles.get('/work/shop')).toBe('staged\0src/app/c.ts');
  fireEvent.keyDown(rowOf(body, 'staged\0moved.ts'), { key: 'ArrowDown' });
  expect(document.activeElement).toBe(rowOf(body, 'unstaged/docs'));
  expect(state.selectedFiles.get('/work/shop')).toBe('staged\0src/app/c.ts');
  fireEvent.keyDown(rowOf(body, 'unstaged\0docs/new.md'), { key: 'ArrowUp' });
  expect(document.activeElement).toBe(rowOf(body, 'unstaged/docs'));
  fireEvent.keyDown(rowOf(body, 'unstaged\0src/app/c.ts'), { key: 'ArrowDown' });
  expect(document.activeElement).not.toBe(rowOf(body, 'unstaged\0src/app/c.ts'));
});

test('the right-click menu of a file row offers what can be done to it, and stays shut when nothing can', async () => {
  const { body } = await mount();
  const allowed = fireEvent.contextMenu(rowOf(body, 'unstaged\0src/app/a.ts'), { clientX: 10, clientY: 20 });
  expect(allowed).toBe(false);
  expect(showContextMenu).toHaveBeenCalledTimes(1);
  expect(callsOf(showContextMenu)[0]?.[1]).toEqual({ x: 10, y: 20 });
  expect(unchecked<{ label?: string }[]>(callsOf(showContextMenu)[0]?.[0]).map((item) => item.label)).toContain('Stage Changes');
  const bare = await mount({ stageProjectGitFiles: undefined, discardProjectGitFiles: undefined, ignoreProjectGitPaths: undefined });
  showContextMenu.mockClear();
  expect(fireEvent.contextMenu(rowOf(bare.body, 'unstaged\0src/app/a.ts'))).toBe(true);
  expect(showContextMenu).not.toHaveBeenCalled();
});

test('the buttons of a file row stage, unstage and discard it without selecting it', async () => {
  const { body, state } = await mount();
  fireEvent.click(act(rowOf(body, 'unstaged\0src/app/a.ts'), 'stage'));
  await tick();
  expect(calls.find((call) => call[0] === 'stage')).toEqual(['stage', expect.any(String), '/work/shop', ['src/app/a.ts'], true]);
  fireEvent.click(act(rowOf(body, 'staged\0src/app/b.ts'), 'unstage'));
  await tick();
  expect(calls.filter((call) => call[0] === 'stage').at(-1)?.[4]).toBe(false);
  fireEvent.click(act(rowOf(body, 'unstaged\0src/app/a.ts'), 'discard'));
  await tick();
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(calls.find((call) => call[0] === 'discard')?.[3]).toEqual(['src/app/a.ts']);
  expect(state.selectedFiles.get('/work/shop')).toBe('merge\0conflict.txt');
  expect(act(rowOf(body, 'merge\0conflict.txt'), 'stage').title).toBe('Stage (Mark as Resolved)');
});

test('a folder opens and closes by click or key, and keeps the focus', async () => {
  const { body, state } = await mount();
  const folder = rowOf(body, 'unstaged/src/app');
  expect(folder.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(folder);
  expect(rowOf(body, 'unstaged/src/app').getAttribute('aria-expanded')).toBe('false');
  expect(keys(body)).not.toContain('unstaged\0src/app/a.ts');
  expect(state.collapsedFolders.get('/work/shop')?.has('unstaged/src/app')).toBe(true);
  fireEvent.keyDown(rowOf(body, 'unstaged/src/app'), { key: 'Enter' });
  expect(rowOf(body, 'unstaged/src/app').getAttribute('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(rowOf(body, 'unstaged/src/app'));
  fireEvent.keyDown(rowOf(body, 'unstaged/src/app'), { key: ' ' });
  expect(rowOf(body, 'unstaged/src/app').getAttribute('aria-expanded')).toBe('false');
  fireEvent.keyDown(rowOf(body, 'unstaged/src/app'), { key: 'x' });
  expect(rowOf(body, 'unstaged/src/app').getAttribute('aria-expanded')).toBe('false');
});

test("a key pressed in a button of a folder row is the button's, not the folder's", async () => {
  const { body } = await mount();
  const folder = rowOf(body, 'unstaged/src/app');
  fireEvent.keyDown(act(folder, 'stage'), { key: 'Enter' });
  expect(rowOf(body, 'unstaged/src/app').getAttribute('aria-expanded')).toBe('true');
});

test('a collapsed folder that hides the selected file stands in for it', async () => {
  const { body } = await mount();
  fireEvent.click(rowOf(body, 'unstaged\0src/app/a.ts'));
  fireEvent.click(rowOf(body, 'unstaged/src/app'));
  expect(rowOf(body, 'unstaged/src/app').classList.contains('selected')).toBe(true);
  expect(rowOf(body, 'unstaged/docs').classList.contains('selected')).toBe(false);
});

test('the buttons of a folder row act on the files inside it', async () => {
  const { body } = await mount();
  fireEvent.click(act(rowOf(body, 'unstaged/src/app'), 'stage'));
  await tick();
  expect(calls.find((call) => call[0] === 'stage')?.[3]).toEqual(['src/app/a.ts', 'src/app/c.ts']);
  fireEvent.click(act(rowOf(body, 'staged/src/app'), 'unstage'));
  await tick();
  expect(
    calls
      .filter((call) => call[0] === 'stage')
      .at(-1)
      ?.slice(3),
  ).toEqual([['src/app/b.ts', 'src/app/c.ts'], false]);
  fireEvent.click(act(rowOf(body, 'unstaged/docs'), 'discard'));
  await tick();
  expect(calls.find((call) => call[0] === 'discard')?.[3]).toEqual(['docs/new.md']);
});

test('the right-click menu of a folder row is the one of its files', async () => {
  const { body } = await mount();
  fireEvent.contextMenu(rowOf(body, 'unstaged/docs'), { clientX: 1, clientY: 2 });
  expect(unchecked<{ label?: string }[]>(callsOf(showContextMenu)[0]?.[0]).map((item) => item.label)).toContain('Stage Changes');
});

test('without staging in the API a folder row has no buttons, and a file row only its own', async () => {
  const { body } = await mount({ stageProjectGitFiles: undefined, discardProjectGitFiles: undefined });
  expect(rowOf(body, 'unstaged/src/app').querySelector('.git-row-act')).toBeNull();
  expect(rowOf(body, 'unstaged\0src/app/a.ts').querySelector('[data-act="discard"]')).toBeNull();
  expect(rows(body, '.git-file-group .git-row-act')).toHaveLength(0);
});

test('the heading of a side stages, unstages or discards all of it, and Commit opens the dialog unless the list is busy', async () => {
  const { body, project, state } = await mount();
  const group = (label: string): HTMLElement => unchecked<HTMLElement>(rows(body, '.git-file-group').find((item) => item.textContent.startsWith(label)));
  fireEvent.click(group('Changes'));
  fireEvent.click(unchecked<HTMLElement>(group('Changes').querySelector('.git-file-group-label')));
  expect(calls.some((call) => call[0] === 'stage')).toBe(false);
  fireEvent.click(act(group('Changes'), 'stage-all'));
  await tick();
  expect(calls.find((call) => call[0] === 'stage')?.slice(3)).toEqual([['src/app/a.ts', 'src/app/c.ts', 'docs/new.md'], true]);
  fireEvent.click(act(group('Staged Changes'), 'unstage-all'));
  await tick();
  expect(calls.filter((call) => call[0] === 'stage').at(-1)?.[4]).toBe(false);
  fireEvent.click(act(group('Merge Changes'), 'stage-all'));
  await tick();
  expect(act(group('Merge Changes'), 'stage-all').title).toBe('Stage All Merge Changes');
  fireEvent.click(act(group('Changes'), 'discard-all'));
  await tick();
  expect(calls.find((call) => call[0] === 'discard')?.[3]).toEqual(['src/app/a.ts', 'src/app/c.ts', 'docs/new.md']);
  fireEvent.click(act(group('Staged Changes'), 'commit'));
  expect(openCommitDialog).toHaveBeenCalledWith({ projectId: project.id, repoPath: '/work/shop' });
  openCommitDialog.mockClear();
  state.busy = true;
  fireEvent.click(act(group('Staged Changes'), 'commit'));
  expect(openCommitDialog).not.toHaveBeenCalled();
});

test('the heading of a side offers no commit without the commit action in the API', async () => {
  const { body } = await mount({ runGitGraphAction: undefined });
  expect(body.querySelector('[data-act="commit"]')).toBeNull();
});
