// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A change that stands for a whole folder in the Changes tab: its row and menu say it is a folder, the list says when it
// is made that way, and an ignore of it is asked about before it is written.
// Run: npx vitest run src/renderer/views/git-changes/folder-entry.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';

const alerts = vi.hoisted(() => ({ alertOnTarget: vi.fn() }));
vi.mock('../../ui/overlay-target', async (original) => ({ ...(await original<object>()), alertOnTarget: alerts.alertOnTarget }));

import { renderProjectGitTab } from './GitChangesView';
import { pageDeps } from './page-deps';
import type { GitChange, GitRepo } from './changes-model';

const tick = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setTimeout(resolve, 0)); };
const original = { ...pageDeps };
const confirm = vi.fn<(question: { title: string; detail: string; confirm: string }) => Promise<boolean>>(() => Promise.resolve(true));
const showContextMenu = vi.fn();
let n = 0;
let calls: unknown[][];

const untracked = (path: string): GitChange => ({ path, status: 'untracked', indexStatus: '?', worktreeStatus: '?' });
const CHANGES = [untracked('build/'), untracked('src/new/'), untracked('note.txt')];
const FOLDERS = [{ path: 'build/', files: 3 }];
const REFUSED = { ok: false, code: 'FOLDER', error: 'it is a whole folder', folders: FOLDERS };

/** The tab of a repository whose list is the short one, unless `short` is false; ignoring a folder is refused until it names it. */
async function mount(short = true) {
  calls = [];
  const repo: GitRepo & { untrackedFolded?: boolean } = {
    path: '/work/shop', git: true, branch: 'main', ahead: 0, behind: 0, commits: [], stats: { insertions: 0, deletions: 0 }, changes: CHANGES,
    ...(short ? { untrackedFolded: true } : {}),
  };
  Object.assign(window, { api: {
    getProjectGitInfo: () => Promise.resolve({ ok: true, repositories: [repo] }),
    getProjectGitDiff: () => Promise.resolve({ ok: true, diff: '', diffId: 'd1' }),
    ignoreProjectGitPaths: (...args: unknown[]) => { calls.push(args.slice(2)); return Promise.resolve(args.length > 4 ? { ok: true } : REFUSED); },
  } });
  const body = document.createElement('div');
  document.body.appendChild(body);
  renderProjectGitTab({ id: `folder-entry-${++n}` }, body);
  await tick();
  return body;
}

const rowOf = (body: HTMLElement, path: string): HTMLElement => (
  [...body.querySelectorAll<HTMLElement>('.git-file-row')].find(row => row.dataset.key === `unstaged\0${path}`) as HTMLElement
);
const text = (row: HTMLElement): (string | null | undefined)[] => [row.querySelector('.git-file-path')?.textContent, row.querySelector('.git-file-dir')?.textContent];

/** The row's menu, and its entry for .gitignore. */
function ignoreEntry(body: HTMLElement, path: string): { label: string; onClick: () => void } {
  fireEvent.contextMenu(rowOf(body, path));
  const items = showContextMenu.mock.lastCall?.[0] as { label?: string; onClick: () => void }[];
  return items.find(item => item.label?.includes('.gitignore')) as { label: string; onClick: () => void };
}

beforeEach(() => {
  localStorage.clear();
  alerts.alertOnTarget.mockClear();
  confirm.mockReset();
  confirm.mockResolvedValue(true);
  showContextMenu.mockClear();
  Object.assign(pageDeps, {
    gitChangesConfirm: confirm, showContextMenu, gitGraphRefreshAfterCommit: vi.fn(), knIsAttached: () => false,
    fileIconHtml: (name: string, opts?: { dir: boolean }) => `<i class="fi" data-name="${name}" data-dir="${!!opts?.dir}"></i>`,
  });
});
afterEach(() => {
  Object.assign(pageDeps, original);
  document.body.replaceChildren();
});

test('a folder shown as one entry is a folder on its row, in the tree and in the list', async () => {
  const tree = await mount();
  const row = rowOf(tree, 'build/');
  expect(text(row)).toEqual(['build/', 'folder']);
  expect(row.querySelector('.fi')?.getAttribute('data-dir')).toBe('true');
  expect(row.title).toBe('build/\nUntracked\nA folder, shown as one entry: ignoring it ignores everything in it, now and later.');
  expect(row.querySelector('[data-act="stage"]')?.getAttribute('aria-label')).toBe('Stage build/');
  expect(text(rowOf(tree, 'note.txt'))).toEqual(['note.txt', undefined]);
  expect(rowOf(tree, 'note.txt').title).toBe('note.txt\nUntracked');

  localStorage.setItem('gitChangesView', 'list');
  const list = await mount();
  expect(text(rowOf(list, 'build/'))).toEqual(['build/', 'folder']);
  expect(text(rowOf(list, 'src/new/'))).toEqual(['new/', 'src · folder']);
  expect(text(rowOf(list, 'note.txt'))).toEqual(['note.txt', '']);
});

test('the tab says in words that the list is the short one, and only then', async () => {
  expect((await mount()).querySelector('.git-folded-note')?.textContent)
    .toBe('Too many untracked files to list them one by one: each untracked folder is shown as one entry.');
  expect((await mount(false)).querySelector('.git-folded-note')).toBeNull();
});

test('the menu names the folder, and announces a question only when one can follow', async () => {
  const short = await mount();
  expect(ignoreEntry(short, 'build/').label).toBe('Add Folder to .gitignore…');
  expect(ignoreEntry(short, 'note.txt').label).toBe('Add to .gitignore');
  expect(ignoreEntry(await mount(false), 'build/').label).toBe('Add Folder to .gitignore');
});

test('ignoring a folder asks first, with what it reaches, and only then is written', async () => {
  const body = await mount();
  ignoreEntry(body, 'build/').onClick();
  await tick();
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(confirm.mock.calls[0]?.[0]).toEqual({
    title: 'Ignore the whole folder “build/”?',
    detail: '“build/” is a whole folder: ignoring it hides everything in it (3 files now) and every file put there later.',
    confirm: 'Ignore Folder',
  });
  expect(calls).toEqual([[['build/'], false], [['build/'], false, ['build/']]]);
  expect(alerts.alertOnTarget).not.toHaveBeenCalled();
});

test('a question answered no writes nothing and is no error', async () => {
  confirm.mockResolvedValue(false);
  const body = await mount();
  ignoreEntry(body, 'build/').onClick();
  await tick();
  expect(calls).toEqual([[['build/'], false]]);
  expect(alerts.alertOnTarget).not.toHaveBeenCalled();
});
