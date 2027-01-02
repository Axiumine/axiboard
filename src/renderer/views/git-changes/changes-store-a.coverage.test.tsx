// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Changes tab's store (changes-store.ts), first half: the capability checks, the stores of a project, the repository
// shown, the diff read for the selected file, the files leaving edit mode and the repositories read again.
// Run: npx vitest run src/renderer/views/git-changes/changes-store-a.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { currentRepo, existingStore, gitCanCommit, gitCanEdit, gitCanIgnore, gitCanStage, gitChangesRefreshAfterCommit, gitChangesViewMode, gitTrashName, paintRepositories, prepareChanges, prepareRepository, refreshRepositories, requestDiff, setGitChangesViewMode, storeFor, tabState } from './changes-store';
import type { GitTabStore } from './changes-store';
import { pageDeps } from './page-deps';
import type { DiffEntry, GitChange, GitRepo, Item } from './changes-model';
import type { GitEditSession } from './edit-mode';
import type { EditorView } from '@codemirror/view';
import type { EditorState, Text } from '@codemirror/state';
import { must } from '../../../../testing/must';
import { partly, unchecked } from '../../../../testing/stand-in';
import { wireGitChanges } from '../../app/wire/git-changes';

wireGitChanges();

const tick = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

let n = 0;
const originalRefresh = pageDeps.gitGraphRefreshAfterCommit;
const change = (path: string, extra: Partial<GitChange> = {}): GitChange => ({ path, status: 'modified', indexStatus: ' ', worktreeStatus: 'M', ...extra });
const repoOf = (path: string, changes: GitChange[], git = true): GitRepo => ({ path, git, ahead: 0, behind: 0, commits: [], stats: { insertions: 0, deletions: 0 }, changes });

/** A tab body on the page, its store and the shared state of a project of its own. */
function setup() {
  const body = document.createElement('div');
  document.body.appendChild(body);
  const project = { id: `store-a-${++n}` };
  const store = storeFor(project, body);
  const state = tabState(project.id);
  return { body, project, store, state };
}

function api(extra: Record<string, unknown> = {}): { calls: unknown[][] } {
  const calls: unknown[][] = [];
  Object.assign(window, {
    api: {
      getProjectGitDiff: (...args: unknown[]) => {
        calls.push(['diff', ...args]);
        return Promise.resolve({ ok: true, diff: 'D', diffId: 'id1', truncated: true });
      },
      getProjectGitInfo: (...args: unknown[]) => {
        calls.push(['info', ...args]);
        return Promise.resolve({ ok: true, repositories: [] });
      },
      ...extra,
    },
  });
  return { calls };
}

/** A session of a file in edit mode, with the text its editor holds. */
function session(text: string, saved: string): GitEditSession & { destroyed: boolean; removed: boolean } {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const out = {
    host,
    view: partly<EditorView>({
      state: partly<EditorState>({ doc: partly<Text>({ toString: () => text }) }),
      destroy() {
        out.destroyed = true;
      },
      focus() {},
      requestMeasure() {},
    }),
    version: 1,
    saved,
    busy: false,
    filePath: '/f',
    kept: null,
    draftTimer: null,
    destroyed: false,
    removed: false,
  };
  host.remove = () => {
    out.removed = true;
  };
  return out;
}

beforeEach(() => {
  pageDeps.gitGraphRefreshAfterCommit = vi.fn();
  localStorage.clear();
});
afterEach(() => {
  pageDeps.gitGraphRefreshAfterCommit = originalRefresh;
  document.body.replaceChildren();
  delete unchecked<{ createUnifiedMergeViewer?: unknown }>(window).createUnifiedMergeViewer;
});

test('what the page can do is what its API offers', () => {
  Object.assign(window, { api: {} });
  expect([gitCanStage(), gitCanCommit(), gitCanIgnore(), gitCanEdit(change('a'))]).toEqual([false, false, false, false]);
  Object.assign(window, {
    api: {
      stageProjectGitFiles() {},
      runGitGraphAction() {},
      ignoreProjectGitPaths() {},
      readProjectGitEditFile() {},
    },
  });
  expect([gitCanStage(), gitCanCommit(), gitCanIgnore()]).toEqual([true, true, true]);
  // The edit needs the merge viewer of the editor too, and a file that can be edited.
  expect(gitCanEdit(change('a'))).toBe(false);
  Object.assign(window, { createUnifiedMergeViewer: () => ({}) });
  expect(gitCanEdit(change('a'))).toBe(true);
  expect(gitCanEdit(change('a', { status: 'deleted', worktreeStatus: 'D' }))).toBe(false);
});

test('the trash is the Recycle Bin on Windows, the Trash elsewhere', () => {
  Object.assign(window, { api: { platform: 'win32' } });
  expect(gitTrashName()).toBe('Recycle Bin');
  Object.assign(window, { api: { platform: 'linux' } });
  expect(gitTrashName()).toBe('Trash');
});

test('the list or tree choice is kept for every project, and a blocked storage gives the tree', () => {
  expect(gitChangesViewMode()).toBe('tree');
  setGitChangesViewMode('list');
  expect(gitChangesViewMode()).toBe('list');
  const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  expect(gitChangesViewMode()).toBe('tree');
  spy.mockRestore();
  const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  expect(() => setGitChangesViewMode('tree')).not.toThrow();
  set.mockRestore();
});

test('a body has one store, which hears the listeners it is given until they leave', () => {
  const { body, project, store } = setup();
  expect(existingStore(body)).toBe(store);
  const again = { id: project.id, more: 1 };
  expect(storeFor(again, body)).toBe(store);
  expect(store.project).toEqual(again);
  expect(existingStore(document.createElement('div'))).toBeUndefined();
  const heard: number[] = [];
  const leave = store.subscribe(() => heard.push(store.getSnapshot()));
  store.emit();
  leave();
  store.emit();
  expect(heard).toEqual([1]);
  expect(store.getSnapshot()).toBe(2);
});

test('the repository shown is the selected one, else the first Git one, else the first', () => {
  const { state } = setup();
  expect(currentRepo(state)).toBeNull();
  const plain = repoOf('/plain', [], false);
  const git = repoOf('/git', []);
  state.repositories = [plain, git];
  expect(currentRepo(state)).toBe(git);
  state.selectedRepo = '/plain';
  expect(currentRepo(state)).toBe(plain);
  state.selectedRepo = '/gone';
  expect(currentRepo(state)).toBe(git);
  state.repositories = [plain];
  expect(currentRepo(state)).toBe(plain);
});

function selected(state: ReturnType<typeof tabState>, repo: GitRepo, item: Item): void {
  state.selectedRepo = repo.path;
  state.selectedFiles.set(repo.path, `${item.side}\0${item.change.path}`);
}

test('a diff is read once for the selected file, and kept', async () => {
  const { store, state } = setup();
  const { calls } = api();
  const repo = repoOf('/r', [change('a.ts')]);
  const item: Item = { side: 'unstaged', change: change('a.ts') };
  requestDiff(store, state, repo, null);
  selected(state, repo, item);
  requestDiff(store, state, repo, item);
  await tick();
  expect(calls).toEqual([['diff', store.project.id, '/r', 'a.ts', 'unstaged']]);
  expect(state.diffs.get('/r\0unstaged\0a.ts')).toMatchObject({ diff: 'D', truncated: true, diffId: 'id1' });
  expect(store.version).toBe(1);
  requestDiff(store, state, repo, item);
  await tick();
  expect(calls).toHaveLength(1);
});

test('a file in edit mode shows its editor, no diff is read', () => {
  const { store, state } = setup();
  const { calls } = api();
  const repo = repoOf('/r', [change('a.ts')]);
  state.editors.set('/r\0a.ts', session('x', 'x'));
  requestDiff(store, state, repo, { side: 'unstaged', change: change('a.ts') });
  expect(calls).toEqual([]);
});

test('a diff read before the last refresh is read again and redrawn only when it changed', async () => {
  const { store, state } = setup();
  const { calls } = api();
  const repo = repoOf('/r', [change('a.ts')]);
  const item: Item = { side: 'unstaged', change: change('a.ts') };
  selected(state, repo, item);
  const key = '/r\0unstaged\0a.ts';
  // Same diff: no redraw.
  state.diffs.set(key, { diff: 'D', stale: true });
  requestDiff(store, state, repo, item);
  expect(state.diffs.get(key)?.refreshing).toBe(true);
  await tick();
  expect(calls).toHaveLength(1);
  expect(store.version).toBe(0);
  // Another diff: redraw.
  state.diffs.set(key, { diff: 'old', stale: true });
  requestDiff(store, state, repo, item);
  await tick();
  expect(store.version).toBe(1);
  expect(state.diffs.get(key)?.diff).toBe('D');
  // Being read already, it is not asked for again.
  state.diffs.set(key, { diff: 'old', stale: true, refreshing: true });
  requestDiff(store, state, repo, item);
  expect(calls).toHaveLength(2);
});

/** One diff asked for with two readings of its repository: the answers of git, given in any order. */
function askedTwice() {
  const { store, state } = setup();
  const answers: ((diff: string) => Promise<void>)[] = [];
  const getProjectGitDiff = (): Promise<unknown> =>
    new Promise((resolve) => {
      answers.push((diff) => {
        resolve({ ok: true, diff, diffId: diff });
        return tick();
      });
    });
  api({ getProjectGitDiff });
  const item: Item = { side: 'unstaged', change: change('a.ts') };
  const [before, after] = [repoOf('/r', [item.change]), repoOf('/r', [item.change])];
  selected(state, before, item);
  const ask = (repo: GitRepo): void => requestDiff(store, state, repo, item);
  ask(before);
  ask(before);
  expect(answers).toHaveLength(1);
  // The repository was read again meanwhile: the file may have changed since.
  ask(after);
  ask(after);
  expect(answers).toHaveLength(2);
  return { store, ask, answer: (nth: number, diff: string) => must(answers[nth])(diff), asked: () => answers.length, shown: () => state.diffs.get('/r\0unstaged\0a.ts')?.diff };
}

test('a diff that is being read is not read twice, unless the repository was read again, and the newer one is shown', async () => {
  const { store, ask, answer, asked, shown } = askedTwice();
  await answer(0, 'older');
  expect([shown(), store.version]).toEqual(['older', 1]);
  await answer(1, 'newer');
  expect([shown(), store.version]).toEqual(['newer', 2]);
  ask(repoOf('/r', []));
  expect(asked()).toBe(2);
});

test('the older of two reads of a diff changes nothing when it comes last', async () => {
  const { store, answer, shown } = askedTwice();
  await answer(1, 'newer');
  await answer(0, 'older');
  expect([shown(), store.version]).toEqual(['newer', 1]);
});

test('a diff that arrives after the file was left is kept without a redraw', async () => {
  const { store, state } = setup();
  api();
  const repo = repoOf('/r', [change('a.ts')]);
  const item: Item = { side: 'unstaged', change: change('a.ts') };
  requestDiff(store, state, repo, item);
  await tick();
  expect(store.version).toBe(0);
  expect(state.diffs.get('/r\0unstaged\0a.ts')?.diff).toBe('D');
});

test('a read that a newer read has passed does not draw', async () => {
  const { store, state } = setup();
  api();
  const repo = repoOf('/r', [change('a.ts')]);
  const item: Item = { side: 'unstaged', change: change('a.ts') };
  const key = '/r\0unstaged\0a.ts';
  selected(state, repo, item);
  state.diffs.set(key, { diff: 'old', stale: true });
  requestDiff(store, state, repo, item);
  const newer: DiffEntry = { diff: 'newer' };
  state.diffs.set(key, newer);
  await tick();
  expect(store.version).toBe(0);
  expect(state.diffs.get(key)).toMatchObject({ diff: 'D' });
});

test('a diff that cannot be read says why, or says it could not be loaded', async () => {
  const cases: [() => Promise<unknown>, string][] = [
    [() => Promise.resolve({ ok: false, error: 'bad ref' }), 'bad ref'],
    [() => Promise.resolve({ ok: false }), 'Could not load this diff.'],
    [() => Promise.resolve(undefined), 'Could not load this diff.'],
    [() => Promise.reject(new Error('boom')), 'boom'],
    [() => Promise.reject(new Error('')), 'Could not load this diff.'],
  ];
  for (const [answer, message] of cases) {
    const { store, state } = setup();
    api({ getProjectGitDiff: answer });
    const repo = repoOf('/r', [change('a.ts')]);
    const item: Item = { side: 'unstaged', change: change('a.ts') };
    selected(state, repo, item);
    requestDiff(store, state, repo, item);
    await tick();
    expect(state.diffs.get('/r\0unstaged\0a.ts')).toEqual({ error: message });
  }
});

test('an answer with no text is an empty diff with no id', async () => {
  const { store, state } = setup();
  api({ getProjectGitDiff: () => Promise.resolve({ ok: true }) });
  const repo = repoOf('/r', [change('a.ts')]);
  const item: Item = { side: 'staged', change: change('a.ts') };
  selected(state, repo, item);
  requestDiff(store, state, repo, item);
  await tick();
  expect(state.diffs.get('/r\0staged\0a.ts')).toMatchObject({ diff: '', truncated: false, diffId: null });
});

test('a file that is no longer changed leaves edit mode, unless it holds text that is not saved', () => {
  const { store, state } = setup();
  api();
  const repo = repoOf('/r', [change('kept.ts')]);
  const gone = session('same', 'same');
  const unsaved = session('typed', 'saved');
  const other = session('same', 'same');
  const inList = session('same', 'same');
  state.editors.set('/r\0gone.ts', gone);
  state.editors.set('/r\0unsaved.ts', unsaved);
  state.editors.set('/elsewhere\0x.ts', other);
  state.editors.set('/r\0kept.ts', inList);
  prepareChanges(store, state, repo, false);
  expect([...state.editors.keys()].sort((a, b) => a.localeCompare(b))).toEqual(['/elsewhere\0x.ts', '/r\0kept.ts', '/r\0unsaved.ts']);
  expect(gone.destroyed && gone.removed).toBe(true);
  expect(unsaved.destroyed).toBe(false);
  expect(state.selectedFiles.get('/r')).toBe('unstaged\0kept.ts');
});

test('preparing the changes clears the stale note and reads the selected diff, unless asked not to', async () => {
  const { store, state } = setup();
  const { calls } = api();
  const repo = repoOf('/r', [change('a.ts')]);
  store.staleNote = 'old';
  prepareChanges(store, state, repo, false);
  expect(store.staleNote).toBe('old');
  expect(calls).toEqual([]);
  prepareChanges(store, state, repo);
  await tick();
  expect(store.staleNote).toBe('');
  expect(calls).toHaveLength(1);
  const empty = repoOf('/empty', []);
  prepareChanges(store, state, empty);
  expect(state.selectedFiles.has('/empty')).toBe(false);
});

test('preparing a repository picks it and its changes only when it is a Git one with changes', () => {
  const { store, state } = setup();
  api();
  prepareRepository(store, state);
  expect(state.selectedRepo).toBeNull();
  state.repositories = [repoOf('/plain', [change('a.ts')], false)];
  prepareRepository(store, state);
  expect(state.selectedRepo).toBe('/plain');
  expect(state.selectedFiles.size).toBe(0);
  state.repositories = [repoOf('/g', [])];
  prepareRepository(store, state);
  expect(state.selectedFiles.size).toBe(0);
  state.repositories = [repoOf('/g2', [change('a.ts')])];
  prepareRepository(store, state);
  expect(state.selectedFiles.get('/g2')).toBe('unstaged\0a.ts');
});

test('showing the repositories keeps the scroll and draws once', () => {
  const { store, body, state } = setup();
  api();
  state.repositories = [repoOf('/r', [change('a.ts')])];
  body.scrollTop = 7;
  paintRepositories(store);
  expect(store.mode).toBe('repos');
  expect(store.version).toBe(1);
});

function reading(answers: unknown[]): GitTabStore {
  const { store } = setup();
  let i = 0;
  api({
    getProjectGitInfo: () => {
      const next = answers[Math.min(i++, answers.length - 1)];
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    },
  });
  return store;
}

test('reading the repositories again marks the diffs stale, selects, draws and tells the history', async () => {
  const store = reading([{ ok: true, repositories: [repoOf('/r', [change('a.ts')])] }]);
  const state = tabState(store.project.id);
  state.diffs.set('k', { diff: 'x' });
  await refreshRepositories(store);
  expect(pageDeps.gitGraphRefreshAfterCommit).toHaveBeenCalledWith(store.project.id);
  expect(store.refreshing).toBe(0);
  expect(store.mode).toBe('repos');
  expect(state.diffs.get('k')?.stale).toBe(true);
  expect(state.selectedRepo).toBe('/r');
  // once for the Refresh icon, once for the result (a diff read for the file selected, which the API answers with no diff)
  expect(store.version).toBeGreaterThanOrEqual(2);
});

test('a quiet read does not touch the history nor the Refresh icon', async () => {
  const store = reading([{ ok: true }]);
  const state = tabState(store.project.id);
  await refreshRepositories(store, { quiet: true });
  expect(pageDeps.gitGraphRefreshAfterCommit).not.toHaveBeenCalled();
  expect(state.repositories).toEqual([]);
  expect(store.version).toBe(1);
});

test('a read that fails draws the tab again when it is on the page, and keeps what it had', async () => {
  for (const answer of [new Error('no git'), { ok: false }, undefined]) {
    const store = reading([answer]);
    const state = tabState(store.project.id);
    state.repositories = [repoOf('/old', [])];
    await refreshRepositories(store);
    expect(state.repositories.at(0)?.path).toBe('/old');
    expect(store.version).toBe(2);
    expect(store.refreshing).toBe(0);
  }
  const quiet = reading([{ ok: false }]);
  await refreshRepositories(quiet, { quiet: true });
  expect(quiet.version).toBe(0);
  const away = reading([{ ok: false }]);
  away.body.remove();
  await refreshRepositories(away);
  expect(away.version).toBe(0);
});

test('a tab that left the page takes the repositories and draws nothing', async () => {
  const store = reading([{ ok: true, repositories: [repoOf('/r', [])] }]);
  store.body.remove();
  await refreshRepositories(store);
  expect(tabState(store.project.id).repositories).toHaveLength(1);
  expect(store.version).toBe(0);
  expect(store.mode).toBe('loading');
});

test('a tab that shows one repository keeps it selected', async () => {
  const store = reading([{ ok: true, repositories: [repoOf('/a', []), repoOf('/b', [])] }]);
  store.fixedRepo = '/b';
  await refreshRepositories(store);
  expect(tabState(store.project.id).selectedRepo).toBe('/b');
});

test('after a commit the tabs of one repository on the page read again, the others and the gone ones do not', async () => {
  const fixed = reading([{ ok: true, repositories: [repoOf('/b', [])] }]);
  fixed.fixedRepo = '/b';
  const free = storeFor(fixed.project, document.body.appendChild(document.createElement('div')));
  const gone = storeFor(fixed.project, document.createElement('div'));
  gone.fixedRepo = '/b';
  const other = storeFor({ id: 'someone-else' }, document.body.appendChild(document.createElement('div')));
  other.fixedRepo = '/b';
  gitChangesRefreshAfterCommit(fixed.project.id);
  await tick();
  expect(fixed.version).toBe(1);
  expect([free.version, gone.version, other.version]).toEqual([0, 0, 0]);
  expect(pageDeps.gitGraphRefreshAfterCommit).not.toHaveBeenCalled();
});

test('a file selected by its path alone, as the first version of the tab remembered it, is still the selected one', async () => {
  const { store, state } = setup();
  api();
  const repo = repoOf('/r', [change('a.ts')]);
  state.selectedRepo = '/r';
  state.selectedFiles.set('/r', 'a.ts');
  requestDiff(store, state, repo, { side: 'unstaged', change: change('a.ts') });
  await tick();
  expect(store.version).toBe(1);
});
