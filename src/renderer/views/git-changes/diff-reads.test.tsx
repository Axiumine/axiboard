// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diffs of the Changes while git is slow: a diff is read once however many ask for it, it is read again when its file
// may have changed since it was asked for, and what was read before that is never taken for the last word.
import type { EditorState, Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import { wireGitChanges } from '../../app/wire/git-changes';
import { gitSelectionKey, type GitChange, type GitEditSession, type GitRepo, type Item } from './changes-model';
import { refreshRepositories, requestDiff, storeFor, tabState } from './changes-store';
import { gitExitEdit } from './edit-mode';
import { pageDeps } from './page-deps';

wireGitChanges();

const KEY = '/r\0unstaged\0a.ts';
const change = (path: string): GitChange => ({ path, status: 'modified', indexStatus: ' ', worktreeStatus: 'M' });
const item: Item = { side: 'unstaged', change: change('a.ts') };
/** The repository as one reading of it gives it: every reading has an object of its own. */
const reading = (): GitRepo => ({ path: '/r', git: true, ahead: 0, behind: 0, commits: [], stats: { insertions: 0, deletions: 0 }, changes: [change('a.ts'), change('b.ts')] });
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const originalRefresh = pageDeps.gitGraphRefreshAfterCommit;
let number = 0;

beforeEach(() => {
  pageDeps.gitGraphRefreshAfterCommit = vi.fn();
});
afterEach(() => {
  pageDeps.gitGraphRefreshAfterCommit = originalRefresh;
  document.body.replaceChildren();
});

/** The Changes of a repository, on their first file, and git's answers on the diffs, given in any order. */
async function slowGit() {
  number += 1;
  const body = document.body.appendChild(document.createElement('div'));
  const project = { id: `diff-reads-${number}` };
  const store = storeFor(project, body);
  const state = tabState(project.id);
  const answers: ((diff: string) => void)[] = [];
  const getProjectGitInfo = vi.fn(() => Promise.resolve({ ok: true, repositories: [reading()] }));
  const getProjectGitDiff = (): Promise<unknown> => new Promise((resolve) => answers.push((diff) => resolve({ ok: true, diff, diffId: diff })));
  Object.assign(window, { api: { getProjectGitInfo, getProjectGitDiff } });
  const refresh = (): Promise<void> => refreshRepositories(store, { quiet: true });
  await refresh();
  const answer = (nth: number, diff: string): Promise<void> => {
    must(answers[nth])(diff);
    return tick();
  };
  const repo = (): GitRepo => must(state.repositories?.[0]);
  return { store, state, repo, refresh, answer, getProjectGitInfo, ask: () => requestDiff(store, state, repo(), item), asked: () => answers.length, shown: () => state.diffs.get(KEY)?.diff };
}

test('a diff that is being read is not read twice, unless the repository was read again, and the newer one is shown', async () => {
  const { store, refresh, ask, answer, asked, shown } = await slowGit();
  ask();
  expect(asked()).toBe(1);
  await refresh();
  ask();
  expect(asked()).toBe(2);
  const drawn = store.version;
  await answer(0, 'older');
  expect([shown(), store.version]).toEqual(['older', drawn + 1]);
  ask();
  expect(asked()).toBe(2);
  await answer(1, 'newer');
  expect([shown(), store.version]).toEqual(['newer', drawn + 2]);
  ask();
  expect(asked()).toBe(2);
});

test('the older of two reads of a diff changes nothing when it comes last', async () => {
  const { store, refresh, answer, shown } = await slowGit();
  await refresh();
  const drawn = store.version;
  await answer(1, 'newer');
  await answer(0, 'older');
  expect([shown(), store.version]).toEqual(['newer', drawn + 1]);
});

test('a file that changes while its diff is read again has it read once more: what was asked before the change is not the last word', async () => {
  const { refresh, answer, asked, shown } = await slowGit();
  await answer(0, 'first');
  await refresh();
  expect([asked(), shown()]).toEqual([2, 'first']);
  // Saved, staged or discarded now, with the second read on its way.
  await refresh();
  expect(asked()).toBe(3);
  await answer(1, 'before the change');
  await answer(2, 'after the change');
  expect(shown()).toBe('after the change');
});

test('a diff that lands after its file was left and the repository read again is read again when the file is back', async () => {
  const { state, refresh, ask, answer, asked, shown } = await slowGit();
  state.selectedFiles.set('/r', gitSelectionKey('unstaged', 'b.ts'));
  await refresh();
  expect(asked()).toBe(2);
  await answer(0, 'before');
  expect(shown()).toBe('before');
  ask();
  expect(asked()).toBe(3);
  await answer(2, 'after');
  expect(shown()).toBe('after');
});

test('the answer of before Exit Edit Mode is dropped, and the diff is read again with the repository', async () => {
  const { store, state, repo, answer, asked, shown, getProjectGitInfo } = await slowGit();
  const editor = partly<EditorView>({ destroy: () => {}, state: partly<EditorState>({ doc: partly<Text>({ toString: () => 'x' }) }) });
  state.editors.set('/r\0a.ts', partly<GitEditSession>({ host: document.createElement('div'), view: editor, saved: 'x' }));
  let read: (answer: { ok: boolean; repositories: GitRepo[] }) => void = () => {};
  getProjectGitInfo.mockReturnValue(new Promise((resolve) => (read = resolve)));
  // git may say the same repository, object and all.
  const same = repo();
  const left = gitExitEdit(store, same, item);
  await answer(0, 'before the edit');
  expect(shown()).toBeUndefined();
  read({ ok: true, repositories: [same] });
  await left;
  expect(asked()).toBe(2);
  await answer(1, 'after the edit');
  expect(shown()).toBe('after the edit');
});
