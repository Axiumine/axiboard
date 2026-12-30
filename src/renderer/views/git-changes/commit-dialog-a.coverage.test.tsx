// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commit Staged Changes dialog (commit-dialog.tsx), first half: reading what a commit would take, the labels and
// texts it writes, and the toast that says what happened.
// Run: npx vitest run src/renderer/views/git-changes/commit-dialog-a.coverage.test.tsx
import { afterEach, expect, test, vi } from 'vitest';
import { gitCommitBranchLabel, gitCommitCountLabel, gitCommitDoneText, gitCommitErrorText, gitCommitReadTarget, gitCommitToast, registerCommitInputAction } from './commit-dialog';
import type { CommitInputBuild } from './commit-dialog';
import { unchecked } from '../../../../testing/stand-in';
import { wireGitChanges } from '../../app/wire/git-changes';

wireGitChanges();

function setInfo(answer: unknown): void {
  Object.assign(window, { api: { getProjectGitInfo: () => Promise.resolve(answer) } });
}

afterEach(() => {
  vi.useRealTimers();
  for (const toast of document.querySelectorAll('.git-commit-toast')) unchecked<HTMLElement>(toast).click();
  document.body.replaceChildren();
});

test('a repository that cannot be read says why, or says it could not be read', async () => {
  setInfo({ ok: false, error: 'git is missing' });
  await expect(gitCommitReadTarget('p', '/r')).rejects.toThrow('git is missing');
  setInfo({ ok: false });
  await expect(gitCommitReadTarget('p', '/r')).rejects.toThrow('Could not read the repository.');
  setInfo(null);
  await expect(gitCommitReadTarget('p', '/r')).rejects.toThrow('Could not read the repository.');
});

test('a folder that is not in the list, or not a Git one, is refused', async () => {
  setInfo({ ok: true });
  await expect(gitCommitReadTarget('p', '/r')).rejects.toThrow('This folder is not a Git repository.');
  setInfo({
    ok: true,
    repositories: [
      { path: '/other', git: true },
      { path: '/r', git: false },
    ],
  });
  await expect(gitCommitReadTarget('p', '/other2')).rejects.toThrow('This folder is not a Git repository.');
  await expect(gitCommitReadTarget('p', '/r')).rejects.toThrow('This folder is not a Git repository.');
});

test('what a commit takes is what is staged and not in conflict, onto the branch or the detached head', async () => {
  setInfo({
    ok: true,
    repositories: [
      {
        path: '/r',
        git: true,
        branch: 'main',
        head: 'abc',
        changes: [{ path: 'a', indexStatus: 'M' }, { path: 'b', indexStatus: ' ' }, { path: 'c', indexStatus: '?' }, { path: 'd' }, { path: 'e', status: 'conflicted', indexStatus: 'U' }, { path: 'f', indexStatus: 'A', status: 'added' }],
      },
    ],
  });
  const target = await gitCommitReadTarget('p', '/r');
  expect(target).toMatchObject({ branch: 'main', detached: false, head: 'abc' });
  expect(target.stagedFiles.map((change) => change.path)).toEqual(['a', 'f']);
  setInfo({ ok: true, repositories: [{ path: '/r', git: true, detached: true }] });
  expect(await gitCommitReadTarget('p', '/r')).toEqual({ branch: '', detached: true, head: '', stagedFiles: [] });
});

test('the branch label says the head when detached, the branch, or that it is a first commit', () => {
  expect(gitCommitBranchLabel({ branch: '', detached: true, head: 'abc' })).toBe('detached HEAD at abc');
  expect(gitCommitBranchLabel({ branch: '', detached: true, head: '' })).toBe('detached HEAD');
  expect(gitCommitBranchLabel({ branch: 'main', detached: false, head: '' })).toBe('main');
  expect(gitCommitBranchLabel({ branch: '', detached: false, head: '' })).toBe('first commit');
});

test('the count label has no staged files, one, or several', () => {
  expect([0, 1, 3].map(gitCommitCountLabel)).toEqual(['No staged files', '1 staged file', '3 staged files']);
});

test("the error text is git's own, with the cancel and timeout of the commit said in words", () => {
  expect(gitCommitErrorText(null)).toBe('Git could not commit.');
  expect(gitCommitErrorText('Action "commitStaged" was cancelled')).toBe('The commit was cancelled.');
  expect(gitCommitErrorText('Action "commitStaged" timed out')).toBe('The commit took too long and was stopped: a hook may be stuck.');
  expect(gitCommitErrorText('hook failed')).toBe('hook failed');
});

test('the done text names the commit, where it went, and the subject, cut when long', () => {
  expect(gitCommitDoneText({ hash: 'abcdef123456', branch: 'main' }, '\n  fix: a thing  \n\nbody')).toBe('Committed abcdef12 to main: fix: a thing');
  expect(gitCommitDoneText({}, '')).toBe('Committed  (detached HEAD): ');
  const long = 'x'.repeat(80);
  expect(gitCommitDoneText({ hash: 'h' }, long)).toBe(`Committed h (detached HEAD): ${'x'.repeat(71)}…`);
  expect(gitCommitDoneText({ hash: 'h' }, 'x'.repeat(72))).toBe(`Committed h (detached HEAD): ${'x'.repeat(72)}`);
});

test('an input action that is not a function is not registered', () => {
  expect(() => registerCommitInputAction(unchecked<CommitInputBuild>(null))).not.toThrow();
});

test("the toast says its text, goes away on a click, and a second one takes the first one's place", () => {
  gitCommitToast('one');
  expect(document.querySelectorAll('.git-commit-toast')).toHaveLength(1);
  gitCommitToast('two');
  const toasts = [...document.querySelectorAll('.git-commit-toast')];
  expect(toasts.map((toast) => toast.textContent)).toEqual(['two']);
  unchecked<HTMLElement>(toasts[0]).click();
  expect(document.querySelectorAll('.git-commit-toast')).toHaveLength(0);
});

test('the toast goes away by itself after six seconds, and the timer of a toast that was replaced does not close the new one', () => {
  vi.useFakeTimers();
  gitCommitToast('first');
  vi.advanceTimersByTime(3000);
  gitCommitToast('second');
  vi.advanceTimersByTime(3000);
  expect(document.querySelector('.git-commit-toast')?.textContent).toBe('second');
  vi.advanceTimersByTime(3000);
  expect(document.querySelector('.git-commit-toast')).toBeNull();
});

test('without a page body there is no toast', () => {
  Object.defineProperty(document, 'body', { value: null, configurable: true });
  try {
    expect(() => gitCommitToast('nowhere')).not.toThrow();
  } finally {
    delete (document as { body?: unknown }).body;
  }
  expect(document.querySelector('.git-commit-toast')).toBeNull();
});
