// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Uncommitted / Branch" in the heading of the Changes: all that a branch has more than its base, in the same list and
// the same diff but only read, with comments of its own, and the ways there from the rest of the app.
// Run: npx vitest run src/renderer/views/git-changes/branch-view.test.tsx
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { DiffCommentsRequest } from '../../../common/diff-comments';
import type { BranchChanges, BranchFile } from '../../../common/ipc/branch-diff-api';
import type { GitDiffAnswer } from '../../../common/ipc/git-changes-answers';
import { must } from '../../../../testing/must';
import { above, button, changed, DIFF, kept, list, mountChanges, plus, q, qa, REPO, resetChanges, rowMenu, settle, write, type Mounted } from '../../../../testing/diff-comments-kit';
import { commentsStore, resetStores } from '../diff-comments/comments-store';
import { openBranch } from './branch-asked';
import { leaveBranch } from './branch-view';
import { GitChangesEmbedded, renderProjectGitTab } from './GitChangesView';
import { mountIsland } from '../../app/mount';

const BASE = { ref: 'origin/main', commit: '1a2b3c4d5e6f708192a3b4c5d6e7f80912345678' };
/** All of the branch: the line that is not committed, which is the one of DIFF, two lines lower. */
const BRANCH_DIFF = ['diff --git a/f.ts b/f.ts', '--- a/f.ts', '+++ b/f.ts', '@@ -1,2 +1,5 @@', '+made', '+on the branch', ' one', '-two', '+TWO', ' three', ''].join('\n');
const read = (more: Partial<BranchChanges> = {}): BranchChanges => ({ base: BASE, changes: [changed()], left: 0, ...more });
const diffOf = (diff: string, more: Partial<GitDiffAnswer> = {}): GitDiffAnswer => ({ ok: true, diff, truncated: false, ...more });

const getBranchChanges = vi.fn<(project: string, repo: string) => Promise<BranchChanges | { error: string }>>();
const getBranchDiff = vi.fn<(project: string, repo: string, file: BranchFile) => Promise<GitDiffAnswer>>();
const openGitChangesWindow = vi.fn<(project: string, repo: string) => Promise<boolean>>();
const draftDiffComments = vi.fn<(id: string | null, how: string, request: DiffCommentsRequest) => Promise<unknown>>();
const api = { getBranchChanges, getBranchDiff, openGitChangesWindow, draftDiffComments, getDiffCommentSessions: () => Promise.resolve([]) };

let count = 0;
let project = '';
const mount = (options: Parameters<typeof mountChanges>[0] = {}): Promise<Mounted> => mountChanges({ projectId: project, ...options, api: { ...api, ...options.api } });
const choose = async (view: Mounted, name: 'Uncommitted' | 'Branch'): Promise<void> => {
  fireEvent.click(button(view, name));
  await settle();
};
const note = (view: Mounted): string | null => q(view.body, '.git-branch-note').textContent;
const rows = (view: Mounted): string[] => qa(view.body, '.git-file-row').map((one) => `${q(one, '.git-file-code').textContent} ${q(one, '.git-file-path').textContent}`);
const isOn = (view: Mounted): (string | null)[] => qa(view.body, '.git-scope [aria-pressed="true"]').map((one) => one.textContent);

beforeEach(() => {
  project = `branch-${++count}`;
  localStorage.clear();
  resetStores();
  getBranchChanges.mockReset().mockImplementation(() => Promise.resolve(read()));
  getBranchDiff.mockReset().mockImplementation(() => Promise.resolve(diffOf(BRANCH_DIFF)));
  openGitChangesWindow.mockReset().mockResolvedValue(true);
  draftDiffComments.mockReset().mockResolvedValue({ ok: true, text: 'The message', isAdded: false });
});
afterEach(() => {
  resetChanges();
});

test('the Changes open on what is not committed, and nothing is read of the branch until it is asked for', async () => {
  const view = await mount();
  expect(q(view.body, '.git-scope')).toHaveAccessibleName('What to compare');
  expect(isOn(view)).toEqual(['Uncommitted']);
  expect(view.body.querySelector('.git-branch-note')).toBeNull();
  expect(getBranchChanges).not.toHaveBeenCalled();
});

test('Branch lists all that the branch changed and shows each diff from the base', async () => {
  getBranchChanges.mockResolvedValue(read({ changes: [changed({ path: 'a/new.ts', oldPath: 'a/old.ts', status: 'renamed', worktreeStatus: 'R' }), changed({ path: 'loose.ts', status: 'untracked', indexStatus: '?', worktreeStatus: '?' }), changed()] }));
  const view = await mount();
  // The note is told by a region that was there before it, or a screen reader may miss it.
  const told = q(view.body, '.git-section > [role="status"]');
  expect(told).toBeEmptyDOMElement();
  fireEvent.click(button(view, 'Branch'));
  expect(note(view)).toBe('Reading the branch…');
  await settle();
  expect(isOn(view)).toEqual(['Branch']);
  expect(note(view)).toBe('Compared with origin/main (1a2b3c4d), uncommitted changes too.');
  expect(told).toContainElement(q(view.body, '.git-branch-note'));
  expect(q(view.body, '.git-branch-note')).not.toHaveAttribute('role');
  expect(getBranchChanges).toHaveBeenCalledExactlyOnceWith(project, REPO);
  expect(q(view.body, '.git-section-meta').textContent).toBe('3 files');
  expect(rows(view)).toEqual(['R new.ts', 'M f.ts', 'U loose.ts']);
  // The first is shown, by both its names.
  expect(getBranchDiff).toHaveBeenLastCalledWith(project, REPO, { base: BASE.commit, path: 'a/new.ts', from: 'a/old.ts' });
  expect(q(view.body, '.git-diff-file').textContent).toBe('a/old.ts → a/new.ts');
  expect(q(view.body, '.git-diff-side').textContent).toBe('Branch');

  fireEvent.click(must(qa(view.body, '.git-file-row').at(2)));
  await settle();
  expect(getBranchDiff).toHaveBeenLastCalledWith(project, REPO, { base: BASE.commit, path: 'loose.ts' });
  expect(q(view.body, '.git-diff-side').textContent).toBe('Untracked');
  expect(must(qa(view.body, '.git-file-row').at(1)).title).toBe('f.ts\nBranch');
  // Flat or in folders, as the other list.
  fireEvent.click(q(view.body, '[data-view="list"]'));
  expect(view.body.querySelector('.git-folder-row')).toBeNull();
  expect(rows(view)).toHaveLength(3);
});

test('the branch is only read: nothing in it stages, discards, commits or edits', async () => {
  const view = await mount({ changes: [changed(), changed({ path: 'src/g.ts' })], api: { discardProjectGitFiles: vi.fn(), ignoreProjectGitPaths: vi.fn(), runGitGraphAction: vi.fn(), readProjectGitEditFile: vi.fn() } });
  const acts = '.git-row-act, .git-hunk-act, .git-file-act, .git-pick-act, .git-edit-act';
  expect(qa(view.body, acts).length).toBeGreaterThan(0);
  getBranchChanges.mockResolvedValue(read({ changes: [changed(), changed({ path: 'src/g.ts' })] }));
  await choose(view, 'Branch');
  expect(qa(view.body, acts)).toEqual([]);
  expect(view.body.querySelector('.git-dl[data-index]')).toBeNull();
  expect(rowMenu(q(view.body, '.git-file-row'))).toEqual([]);
  expect(rowMenu(q(view.body, '.git-folder-row'))).toEqual([]);
  // A line of it takes a comment, and only that.
  expect(plus(view, 4)).toHaveAccessibleName('Comment on added line 1');
  expect(rowMenu(q(view.body, '.git-dl.add .git-dl-text')).map((one) => one.label)).toEqual(['Comment on Line']);
});

test('a comment of one of the two is never in the other, be its lines there or not', async () => {
  const view = await mount();
  write(view, 6, 'not committed');
  await choose(view, 'Branch');
  expect(view.body.querySelector('.git-comment')).toBeNull();
  // The same line, in the diff of the branch.
  write(view, 8, 'of the branch');
  expect(above(view)).toBe('8');
  expect(list(view).map(({ where, text, new: now }) => [where, text, now])).toEqual([
    ['unstaged', 'not committed', [2, 2]],
    ['branch', 'of the branch', [4, 4]],
  ]);
  expect(q(view.body, '.git-comments-open').textContent).toBe('Comments (2)');

  await choose(view, 'Uncommitted');
  expect(qa(view.body, '.git-comment-text').map((one) => one.textContent)).toEqual(['not committed']);
  // Its lines are gone from the branch: there it is out of date, here it is nothing.
  getBranchDiff.mockResolvedValue(diffOf(BRANCH_DIFF.replace('+TWO', '+2')));
  await view.change({ unstaged: DIFF });
  expect(view.body.querySelector('.git-comment-mark')).toBeNull();
  await choose(view, 'Branch');
  expect(qa(view.body, '.git-comments-outdated .git-comment-text').map((one) => one.textContent)).toEqual(['of the branch']);
});

test('the list of comments has those of both, says which are of the branch, sends them as such and shows each where it is', async () => {
  commentsStore(project).save(kept('here'));
  commentsStore(project).save(kept('there', { where: 'branch', new: [9, 9] }));
  const view = await mount();
  expect(getBranchChanges).not.toHaveBeenCalled();
  const open = async (): Promise<void> => {
    fireEvent.click(q(view.body, '.git-comments-open'));
    await settle();
  };
  await open();
  // Where they are now is read, though the branch is not on screen.
  expect(getBranchDiff).toHaveBeenCalledWith(project, REPO, { base: BASE.commit, path: 'f.ts' });
  const marks = (): (string | null)[][] => qa(screen.getByRole('dialog'), '.git-comments-row').map((row) => qa(row, '.git-comment-mark').map((one) => one.textContent));
  expect(marks()).toEqual([[], ['Branch']]);
  const sent = must(draftDiffComments.mock.calls.at(-1))[2].comments;
  expect(sent.map(({ where, new: now, isOutdated }) => [where, now, isOutdated])).toEqual([
    ['unstaged', [2, 2], false],
    ['branch', [4, 4], false],
  ]);

  const show = async (row: number): Promise<void> => {
    fireEvent.click(within(must(qa(screen.getByRole('dialog'), '.git-comments-row').at(row))).getByRole('button', { name: 'Show' }));
    await settle();
  };
  await show(1);
  expect(isOn(view)).toEqual(['Branch']);
  expect(document.activeElement).toBe(q(view.body, '[data-comment="there"] .git-comment-edit'));
  await open();
  await show(0);
  expect(isOn(view)).toEqual(['Uncommitted']);
  expect(document.activeElement).toBe(q(view.body, '[data-comment="here"] .git-comment-edit'));
});

test('a comment of a branch that cannot be read, or of a file it does not change any more, is out of date', async () => {
  commentsStore(project).save(kept('gone', { where: 'branch', path: 'gone.ts' }));
  commentsStore(project).save(kept('folder', { where: 'branch', path: 'sub/' }));
  getBranchChanges.mockResolvedValue(read({ changes: [changed(), changed({ path: 'sub/', status: 'untracked', worktreeStatus: '?' })] }));
  const view = await mount();
  fireEvent.click(q(view.body, '.git-comments-open'));
  await settle();
  const marks = (): (string | null)[] => qa(screen.getByRole('dialog'), '.git-comment-mark.is-outdated').map((one) => one.textContent);
  expect(marks()).toEqual(['Outdated', 'Outdated']);
  getBranchChanges.mockResolvedValue({ error: 'No base.' });
  await view.change({ unstaged: DIFF });
  expect(marks()).toEqual(['Outdated', 'Outdated']);
});

test('no base, nothing more than it, a list that was cut and a read that failed are said', async () => {
  const view = await mount({ changes: [] });
  getBranchChanges.mockResolvedValue({ error: 'This branch has no main branch to be compared with.' });
  await choose(view, 'Branch');
  expect(note(view)).toBe('This branch has no main branch to be compared with.');
  expect(view.body.querySelector('.git-changes')).toBeNull();
  expect(q(view.body, '.git-section-meta').textContent).toBe('');

  getBranchChanges.mockResolvedValue(read({ changes: [] }));
  await view.change({});
  expect(note(view)).toBe('This branch has nothing more than origin/main (1a2b3c4d).');
  expect(view.body.querySelector('.git-changes')).toBeNull();

  getBranchChanges.mockResolvedValue(read({ left: 1200 }));
  await view.change({});
  expect(note(view)).toBe('Compared with origin/main (1a2b3c4d), uncommitted changes too. 1,200 more files are not listed.');

  getBranchChanges.mockRejectedValue(new Error('The window is closing.'));
  await view.change({});
  expect(note(view)).toBe('The window is closing.');
  // The working tree is clean: the choice is there all the same.
  await choose(view, 'Uncommitted');
  expect(q(view.body, '.git-empty-row').textContent).toMatch(/no staged, unstaged, or untracked/);
});

test('a diff that is too long, and one git could not give, say so', async () => {
  getBranchDiff.mockResolvedValue(diffOf(BRANCH_DIFF, { truncated: true }));
  const view = await mount();
  await choose(view, 'Branch');
  expect(q(view.body, '.git-diff-note').textContent).toBe('Too long to show in full');
  getBranchDiff.mockResolvedValue({ error: 'git could not read the changes of this folder.' });
  await view.change({ unstaged: DIFF });
  expect(q(view.body, '.git-diff-empty').textContent).toBe('git could not read the changes of this folder.');
});

test('it is read again with the repository, keeps the file that was picked, and a late answer changes nothing', async () => {
  const two = [changed(), changed({ path: 'g.ts' })];
  getBranchChanges.mockResolvedValue(read({ changes: two }));
  const view = await mount();
  await choose(view, 'Branch');
  fireEvent.click(must(qa(view.body, '.git-file-row').at(1)));
  await settle();
  let late: (value: BranchChanges) => void = () => {};
  getBranchChanges.mockReturnValueOnce(
    new Promise((resolve) => {
      late = resolve;
    }),
  );
  await view.change({ unstaged: DIFF });
  expect(rows(view)).toEqual(['M f.ts', 'M g.ts']);
  getBranchChanges.mockResolvedValue(read({ base: { ...BASE, commit: 'f'.repeat(40) }, changes: [changed({ path: 'e.ts' }), ...two] }));
  await view.change({ unstaged: DIFF });
  await act(async () => {
    late(read({ changes: [] }));
    await Promise.resolve();
  });
  expect(rows(view)).toEqual(['M e.ts', 'M f.ts', 'M g.ts']);
  expect(q(view.body, '.git-file-row.selected .git-file-path').textContent).toBe('g.ts');
  expect(getBranchDiff).toHaveBeenLastCalledWith(project, REPO, { base: 'f'.repeat(40), path: 'g.ts' });
  // The page is drawn again at every change of a session: the choice stays, and its focus.
  q(view.body, '#git-scope-branch').focus();
  view.redraw();
  await settle();
  expect(isOn(view)).toEqual(['Branch']);
  expect(document.activeElement?.id).toBe('git-scope-branch');
});

test('Mercurial has no branch to choose', async () => {
  const view = await mount({ projectId: `hg:${project}` });
  expect(view.body.querySelector('.git-scope')).toBeNull();
  expect(qa(view.body, '.git-file-row')).toHaveLength(1);
});

/** The window of its own of the Changes of a repository, or the History's panel. */
async function mountFixed(isEmbedded: boolean): Promise<Mounted> {
  const view = await mount();
  const body = document.createElement('div');
  view.body.replaceWith(body);
  act(() => {
    if (isEmbedded) mountIsland(body, <GitChangesEmbedded project={{ id: project }} repoPath={REPO} />, { sync: true });
    else renderProjectGitTab({ id: project }, body, { repoPath: REPO });
  });
  await settle();
  return { ...view, body };
}

test('asked for from elsewhere, the window of the Changes opens on the branch, and one that is open goes there', async () => {
  await openBranch(project, REPO);
  expect(openGitChangesWindow).toHaveBeenCalledExactlyOnceWith(project, REPO);
  const view = await mountFixed(false);
  expect(isOn(view)).toEqual(['Branch']);
  // Asked once, it is for that window alone.
  expect(localStorage).toHaveLength(0);
  await choose(view, 'Uncommitted');
  const tell = async (): Promise<void> => {
    act(() => {
      window.dispatchEvent(new StorageEvent('storage'));
    });
    await settle();
  };
  await openBranch(project, '/work/other');
  await tell();
  expect(isOn(view)).toEqual(['Uncommitted']);
  await openBranch(project, REPO);
  await tell();
  expect(isOn(view)).toEqual(['Branch']);
});

test('the panel of the History does not take what was asked of the window, and opens on what is not committed', async () => {
  await openBranch(project, REPO);
  const panel = await mountFixed(true);
  act(() => {
    window.dispatchEvent(new StorageEvent('storage'));
  });
  expect(isOn(panel)).toEqual(['Uncommitted']);
  await choose(panel, 'Branch');
  // Its row was opened again, or asked for while it was open.
  act(() => {
    leaveBranch(project, REPO);
    leaveBranch('never seen', REPO);
  });
  expect(isOn(panel)).toEqual(['Uncommitted']);
});

test('a window that did not open, and a computer that keeps nothing, leave nothing behind', async () => {
  openGitChangesWindow.mockResolvedValue(false);
  await mount();
  await openBranch(project, REPO);
  expect(localStorage).toHaveLength(0);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  await openBranch(project, REPO);
  expect(openGitChangesWindow).toHaveBeenCalledTimes(2);
  expect(isOn(await mountFixed(false))).toEqual(['Uncommitted']);
});
