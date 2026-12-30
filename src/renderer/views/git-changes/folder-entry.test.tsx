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
import { canDiscardFolder, discardableFolders } from './folder-entry';
import * as ChangeActions from '../../../../shared/src/git-change-actions';
import { first } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { wireGitChanges } from '../../app/wire/git-changes';

wireGitChanges();

const tick = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const original = { ...pageDeps };
const confirm = vi.fn<(question: { title: string; detail: string; confirm: string }) => Promise<boolean>>(() => Promise.resolve(true));
const showContextMenu = vi.fn();
let n = 0;
let calls: unknown[][];
/** The paths a diff was asked for, and what was staged. */
let diffs: unknown[];
let staged: unknown[];
/** What was asked to be discarded, and what the computer answers to it. */
let discarded: unknown[];
let discardAnswer: unknown;

const untracked = (path: string): GitChange => ({ path, status: 'untracked', indexStatus: '?', worktreeStatus: '?' });
const CHANGES = [untracked('build/'), untracked('src/new/'), untracked('note.txt')];
const FOLDERS = [{ path: 'build/', files: 3 }];
const REFUSED = { ok: false, code: 'FOLDER', error: 'it is a whole folder', folders: FOLDERS };

/** The tab of a repository whose list is the short one, unless `short` is false; ignoring a folder is refused until it names it. */
async function mount(short = true, changes: GitChange[] = CHANGES) {
  calls = [];
  diffs = [];
  staged = [];
  discarded = [];
  discardAnswer = { ok: true };
  const repo: GitRepo & { untrackedFolded?: boolean } = {
    path: '/work/shop',
    git: true,
    branch: 'main',
    ahead: 0,
    behind: 0,
    commits: [],
    stats: { insertions: 0, deletions: 0 },
    changes,
    ...(short ? { untrackedFolded: true } : {}),
  };
  Object.assign(window, {
    api: {
      getProjectGitInfo: () => Promise.resolve({ ok: true, repositories: [repo] }),
      getProjectGitDiff: (_id: unknown, _root: unknown, file: unknown) => {
        diffs.push(file);
        return Promise.resolve({ ok: true, diff: '', diffId: 'd1' });
      },
      stageProjectGitFiles: (...args: unknown[]) => {
        staged.push(args[2]);
        return Promise.resolve({ ok: true });
      },
      // The editor is there: a file's diff offers Edit.
      readProjectGitEditFile: () => Promise.resolve({ ok: false }),
      discardProjectGitFiles: (...args: unknown[]) => {
        discarded.push(args[2]);
        return Promise.resolve(discardAnswer);
      },
      ignoreProjectGitPaths: (...args: unknown[]) => {
        calls.push(args.slice(2));
        return Promise.resolve(args.length > 4 ? { ok: true } : REFUSED);
      },
    },
  });
  const body = document.createElement('div');
  document.body.appendChild(body);
  renderProjectGitTab({ id: `folder-entry-${++n}` }, body);
  await tick();
  return body;
}

const rowOf = (body: HTMLElement, path: string): HTMLElement => unchecked<HTMLElement>([...body.querySelectorAll<HTMLElement>('.git-file-row')].find((row) => row.dataset.key === `unstaged\0${path}`));
const text = (row: HTMLElement): (string | null | undefined)[] => [row.querySelector('.git-file-path')?.textContent, row.querySelector('.git-file-dir')?.textContent];

/** The row's menu, and its entry for .gitignore. */
function ignoreEntry(body: HTMLElement, path: string): { label: string; onClick: () => void } {
  fireEvent.contextMenu(rowOf(body, path));
  const items = showContextMenu.mock.lastCall?.[0] as { label?: string; onClick: () => void }[];
  return unchecked<{ label: string; onClick: () => void }>(items.find((item) => item.label?.includes('.gitignore')));
}

beforeEach(() => {
  localStorage.clear();
  alerts.alertOnTarget.mockClear();
  confirm.mockReset();
  confirm.mockResolvedValue(true);
  showContextMenu.mockClear();
  Object.assign(window, { createUnifiedMergeViewer: () => ({}) });
  Object.assign(pageDeps, {
    gitChangesConfirm: confirm,
    showContextMenu,
    gitGraphRefreshAfterCommit: vi.fn(),
    knIsAttached: () => false,
    fileIconHtml: (name: string, opts?: { dir: boolean }) => `<i class="fi" data-name="${name}" data-dir="${!!opts?.dir}"></i>`,
  });
});
afterEach(() => {
  delete unchecked<{ createUnifiedMergeViewer?: unknown }>(window).createUnifiedMergeViewer;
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
  expect((await mount()).querySelector('.git-folded-note')?.textContent).toBe('Too many untracked files to list them one by one: each untracked folder is shown as one entry.');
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
  expect(calls).toEqual([
    [['build/'], false],
    [['build/'], false, ['build/']],
  ]);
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

const pane = (body: HTMLElement): HTMLElement => first(body, '#git-diff-pane');
const buttons = (body: HTMLElement): (string | null)[] => [...pane(body).querySelectorAll('button')].map((button) => button.textContent);

test('a folder row asks for no diff, not even as the one selected when the tab opens; its pane says what it is', async () => {
  const body = await mount();
  expect(rowOf(body, 'build/').classList.contains('selected')).toBe(true);
  expect(diffs).toEqual([]);
  expect(pane(body).querySelector('.git-diff-file')?.textContent).toBe('build/');
  expect(pane(body).querySelector('.git-diff-empty')?.textContent).toBe('A folder, listed as one entry: there is no diff of it.');
  expect(buttons(body)).toEqual(['Stage Folder']);

  fireEvent.click(rowOf(body, 'note.txt'));
  await tick();
  expect(diffs).toEqual(['note.txt']);
  expect(buttons(body)).toContain('Edit');
  expect(buttons(body)).toContain('Stage File');

  fireEvent.keyDown(rowOf(body, 'src/new/'), { key: 'Enter' });
  await tick();
  expect(diffs).toEqual(['note.txt']);
  expect(buttons(body)).toEqual(['Stage Folder']);
  fireEvent.click(unchecked<HTMLElement>(pane(body).querySelector('button')));
  await tick();
  expect(staged).toEqual([['src/new/']]);
});

/** The row's own discard button and the entry of its menu. */
function discards(body: HTMLElement, path: string): boolean[] {
  fireEvent.contextMenu(rowOf(body, path));
  const items = showContextMenu.mock.lastCall?.[0] as { label?: string }[];
  return [!!rowOf(body, path).querySelector('[data-act="discard"]'), items.some((item) => item.label === 'Discard Changes…')];
}

test('Discard is offered for a folder row only where the computer takes the folder: not with the short list', async () => {
  const short = await mount();
  expect(discards(short, 'build/')).toEqual([false, false]);
  expect(discards(short, 'note.txt')).toEqual([true, true]);
  // A repository inside this one, in the whole list: it goes to the Trash as a whole.
  expect(discards(await mount(false), 'build/')).toEqual([true, true]);
});

const modified = (path: string): GitChange => ({ path, status: 'modified', indexStatus: ' ', worktreeStatus: 'M' });
const folderRowOf = (body: HTMLElement, name: string): HTMLElement => unchecked<HTMLElement>([...body.querySelectorAll<HTMLElement>('.git-folder-row')].find((row) => row.dataset.key === `unstaged/${name}`));
const MIXED = [modified('a/x.txt'), untracked('a/newdir/'), untracked('only/new/')];
const LEFT_TWO = '2 folders with too many new files to list are left as they are.';

test('with the short list a folder row and Discard All still discard what they can name, and the question and the result say what is left', async () => {
  const body = await mount(true, MIXED);
  const row = folderRowOf(body, 'a');
  expect(row.querySelector('[data-act="discard"]')).not.toBeNull();
  expect(body.querySelector('[data-act="discard-all"]')).not.toBeNull();
  expect(discards(body, 'a/newdir/')).toEqual([false, false]);

  fireEvent.click(first(row, '[data-act="discard"]'));
  await tick();
  expect(confirm.mock.calls[0]?.[0]).toEqual({
    title: 'Discard the changes in 1 file in “a”?',
    detail: '1 file goes back to the last staged or committed version; this cannot be undone. 1 folder with too many new files to list is left as it is.',
    confirm: 'Discard 1 File',
  });
  expect(discarded).toEqual([['a/x.txt']]);
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('1 folder with too many new files to list is left as it is.');

  confirm.mockClear();
  discarded.length = 0;
  fireEvent.click(first(body, '[data-act="discard-all"]'));
  await tick();
  expect(confirm.mock.calls[0]?.[0].detail).toBe(`It goes back to its last staged or committed version. This cannot be undone. ${LEFT_TWO}`);
  expect(discarded).toEqual([['a/x.txt']]);
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith(LEFT_TWO);
});

test('the result tells what was left together with what could not go to the Trash', async () => {
  const body = await mount(true, MIXED);
  discardAnswer = { ok: true, failed: [{ path: 'a/x.txt', error: 'busy' }] };
  fireEvent.click(first(body, '[data-act="discard-all"]'));
  await tick();
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith(`These could not be moved to the Trash:\na/x.txt: busy\n${LEFT_TWO}`);
});

test('with the short list nothing is offered to discard where only folders shown as one entry are, and a whole list still takes them', async () => {
  const body = await mount(true, [untracked('only/new/'), untracked('build/')]);
  expect(folderRowOf(body, 'only').querySelector('[data-act="discard"]')).toBeNull();
  expect(body.querySelector('[data-act="discard-all"]')).toBeNull();
  fireEvent.contextMenu(folderRowOf(body, 'only'));
  expect((showContextMenu.mock.lastCall?.[0] as { label?: string }[]).some((item) => item.label === 'Discard Changes…')).toBe(false);

  const whole = await mount(false, [untracked('only/new/')]);
  expect(folderRowOf(whole, 'only').querySelector('[data-act="discard"]')).not.toBeNull();
  expect(whole.querySelector('[data-act="discard-all"]')).not.toBeNull();
});

test('a short list is read once for all its folder rows, not once per row, and each row still says what a Discard of its folder would do', async () => {
  const COUNT = 120;
  let reads = 0;
  const counted = (path: string): GitChange =>
    Object.defineProperty(unchecked<GitChange>({ path, indexStatus: ' ', worktreeStatus: 'M' }), 'status', {
      enumerable: true,
      get: () => {
        reads++;
        return 'modified';
      },
    });
  const changes = [...Array.from({ length: COUNT }, (_, i) => counted(`d${i}/sub/f.txt`)), untracked('d0/new/'), untracked('only/new/')];
  const body = await mount(true, changes);
  const rows = [...body.querySelectorAll<HTMLElement>('.git-folder-row')];
  expect(rows.length).toBeGreaterThan(COUNT);
  expect(rows.filter((row) => !row.querySelector('[data-act="discard"]')).map((row) => row.dataset.key)).toEqual(['unstaged/only']);
  expect(folderRowOf(body, 'only').querySelector('[data-act="discard"]')).toBeNull();
  // A few dozen reads of each change in all, while a pass per folder row would add COUNT passes (about a thousand reads of each change).
  expect(reads).toBeLessThan(150 * COUNT);
});

test('the folders that hold a discardable change are the ones a Discard of a folder reaches', () => {
  const repo = unchecked<GitRepo>({ untrackedFolded: true, changes: [modified('a/b/x.txt'), modified('top.txt'), untracked('a/c/'), untracked('a/lone.txt'), untracked('only/new/')] });
  const folders = discardableFolders(repo);
  const target = (path: string) => ({ path, dir: true });
  for (const path of ['a', 'a/b', 'a/c', 'only', 'only/new', 'none']) {
    expect(folders?.has(path), path).toBe(ChangeActions.discardTargets(repo.changes, target(path), true).length > 0);
    expect(canDiscardFolder(repo, 'unstaged', true, target(path)), path).toBe(folders?.has(path));
  }
  expect([...(folders ?? [])].sort((x, y) => x.localeCompare(y))).toEqual(['a', 'a/b']);
  // A whole list takes every folder; Discard is for the Changes side and for a computer that can.
  expect(discardableFolders({ ...repo, untrackedFolded: false })).toBeNull();
  const whole = { ...repo, untrackedFolded: false, changes: [...repo.changes] } as GitRepo;
  expect(canDiscardFolder(whole, 'unstaged', true, target('only'))).toBe(true);
  expect(canDiscardFolder(repo, 'staged', true, target('a'))).toBe(false);
  expect(canDiscardFolder(repo, 'unstaged', false, target('a'))).toBe(false);
  // The list is read once: the same changes give the same answer.
  expect(discardableFolders(repo)).toBe(folders);
});
