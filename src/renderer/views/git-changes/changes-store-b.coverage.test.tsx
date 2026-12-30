// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Changes tab's store (changes-store.ts), second half: staging files and lines, discarding, ignoring, and the
// right-click menu of a row.
// Run: npx vitest run src/renderer/views/git-changes/changes-store-b.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const alerts = vi.hoisted(() => ({ alertOnTarget: vi.fn() }));
vi.mock('../../ui/overlay-target', async (original) => ({ ...(await original<object>()), alertOnTarget: alerts.alertOnTarget }));

import { gitCanDiscard, gitDiscard, gitIgnore, gitStageFiles, gitStageLines, rowMenuItems, storeFor, tabState } from './changes-store';
import { pageDeps } from './page-deps';
import type { GitChange, GitRepo, Item } from './changes-model';
import { unchecked } from '../../../../testing/stand-in';
import { wireGitChanges } from '../../app/wire/git-changes';

wireGitChanges();

const tick = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

let n = 0;
const original = { refresh: pageDeps.gitGraphRefreshAfterCommit, confirm: pageDeps.gitChangesConfirm };
const confirm = vi.fn<(question: unknown) => Promise<boolean>>(() => Promise.resolve(true));
const change = (path: string, extra: Partial<GitChange> = {}): GitChange => ({ path, status: 'modified', indexStatus: ' ', worktreeStatus: 'M', ...extra });
const repoOf = (changes: GitChange[]): GitRepo => ({ path: '/r', git: true, ahead: 0, behind: 0, commits: [], stats: { insertions: 0, deletions: 0 }, changes });

function setup() {
  const body = document.createElement('div');
  document.body.appendChild(body);
  const project = { id: `store-b-${++n}` };
  const store = storeFor(project, body);
  return { body, store, state: tabState(project.id) };
}

/** An API that records its calls and answers each by name from `answers`. */
function api(answers: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): { calls: unknown[][] } {
  const calls: unknown[][] = [];
  const method =
    (name: string, otherwise: unknown) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      const answer = name in answers ? answers[name] : otherwise;
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    };
  Object.assign(window, {
    api: {
      getProjectGitInfo: method('info', { ok: true, repositories: [] }),
      stageProjectGitFiles: method('stage', { ok: true }),
      stageProjectGitLines: method('lines', { ok: true }),
      discardProjectGitFiles: method('discard', { ok: true }),
      ignoreProjectGitPaths: method('ignore', { ok: true }),
      ...extra,
    },
  });
  return { calls };
}

beforeEach(() => {
  alerts.alertOnTarget.mockClear();
  confirm.mockReset();
  confirm.mockResolvedValue(true);
  pageDeps.gitGraphRefreshAfterCommit = vi.fn();
  pageDeps.gitChangesConfirm = confirm;
});
afterEach(() => {
  pageDeps.gitGraphRefreshAfterCommit = original.refresh;
  pageDeps.gitChangesConfirm = original.confirm;
  document.body.replaceChildren();
});

test('discarding is offered when the API can do it', () => {
  Object.assign(window, { api: {} });
  expect(gitCanDiscard()).toBe(false);
  Object.assign(window, { api: { discardProjectGitFiles() {} } });
  expect(gitCanDiscard()).toBe(true);
});

test('staging files holds the list busy meanwhile, asks main, and reads the repositories again', async () => {
  const { store, state, body } = setup();
  const { calls } = api();
  const repo = repoOf([change('a.ts')]);
  const done = gitStageFiles(store, repo, [change('a.ts'), change('a.ts')], { stage: true });
  expect(state.busy).toBe(true);
  expect(body.classList.contains('is-busy')).toBe(true);
  await done;
  expect(state.busy).toBe(false);
  expect(body.classList.contains('is-busy')).toBe(false);
  expect(calls[0]).toEqual(['stage', store.project.id, '/r', ['a.ts'], true]);
  expect(calls[1]?.[0]).toBe('info');
});

test('unstaging a renamed file names its old path too', async () => {
  const { store } = setup();
  const { calls } = api();
  await gitStageFiles(store, repoOf([]), [change('new.ts', { oldPath: 'old.ts' }), change('b.ts', { oldPath: 'b0.ts' })], { stage: false });
  expect(calls[0]?.[3]).toEqual(['new.ts', 'old.ts', 'b.ts', 'b0.ts']);
  await gitStageFiles(store, repoOf([]), [change('new.ts', { oldPath: 'old.ts' })], { stage: true });
  expect(calls.find((call) => call[0] === 'stage' && call[4] === true)?.[3]).toEqual(['new.ts']);
});

test('staging nothing, or while another action runs, does nothing', async () => {
  const { store, state } = setup();
  const { calls } = api();
  await gitStageFiles(store, repoOf([]), [], { stage: true });
  state.busy = true;
  await gitStageFiles(store, repoOf([]), [change('a.ts')], { stage: true });
  expect(calls).toEqual([]);
});

test('a refusal is told, unless it is a stale partial stage, which is noted over the diff', async () => {
  const { store, state } = setup();
  api({ stage: { ok: false, error: 'locked' } });
  await gitStageFiles(store, repoOf([change('a.ts')]), [change('a.ts')], { stage: true });
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('locked');
  api({ stage: { ok: false } });
  await gitStageFiles(store, repoOf([change('a.ts')]), [change('a.ts')], { stage: true });
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('Git could not do this.');
  alerts.alertOnTarget.mockClear();
  api({ stage: { ok: false, code: 'STALE', error: 'The file changed' } });
  await gitStageFiles(store, repoOf([change('a.ts')]), [change('a.ts')], { stage: true });
  expect(alerts.alertOnTarget).not.toHaveBeenCalled();
  expect(store.staleNote).toBe('The file changed');
  api({ stage: { ok: false, code: 'STALE' } });
  await gitStageFiles(store, repoOf([change('a.ts')]), [change('a.ts')], { stage: true });
  expect(store.staleNote).toBe('');
  expect(state.busy).toBe(false);
});

test('a call that throws is told as a refusal', async () => {
  const { store } = setup();
  api({ stage: new Error('no main') });
  await gitStageFiles(store, repoOf([]), [change('a.ts')], { stage: true });
  expect(alerts.alertOnTarget).toHaveBeenCalledWith('no main');
});

test('the file that was selected is remembered by its place in the list the stage left, for the selection to land near it', async () => {
  const { store, state } = setup();
  api();
  const repo = repoOf([change('a.ts'), change('b.ts'), change('c.ts', { indexStatus: 'M', worktreeStatus: ' ' })]);
  await gitStageFiles(store, repo, [change('b.ts')], { stage: true, item: { side: 'unstaged', change: change('b.ts') } });
  expect(state.selectionHint.get('/r')).toEqual({ side: 'unstaged', path: 'b.ts', index: 1 });
  await gitStageFiles(store, repo, [change('zzz.ts')], { stage: true, item: { side: 'unstaged', change: change('zzz.ts') } });
  expect(state.selectionHint.get('/r')).toEqual({ side: 'unstaged', path: 'zzz.ts', index: 0 });
});

const item = (side: 'staged' | 'unstaged'): Item => ({ side, change: change('a.ts') });

test('staging lines asks main for the chosen lines of the diff that was read, and forgets what was picked', async () => {
  const { store, state } = setup();
  const { calls } = api();
  const repo = repoOf([change('a.ts')]);
  state.picked.set('/r\0unstaged\0a.ts', { diffId: 'd', lines: new Set([1]) });
  await gitStageLines(store, repo, item('unstaged'), { cached: { diffId: 'd9' }, lines: [3, 4] });
  expect(calls[0]).toEqual(['lines', store.project.id, '/r', 'a.ts', 'unstaged', 'd9', [3, 4]]);
  expect(state.picked.size).toBe(0);
  expect(state.busy).toBe(false);
});

test('staging no lines, or while busy, does nothing; a refusal keeps what was picked', async () => {
  const { store, state } = setup();
  const { calls } = api({ lines: { ok: false, error: 'stale' } });
  const repo = repoOf([change('a.ts')]);
  await gitStageLines(store, repo, item('unstaged'), { cached: {}, lines: [] });
  state.busy = true;
  await gitStageLines(store, repo, item('unstaged'), { cached: {}, lines: [1] });
  expect(calls).toEqual([]);
  state.busy = false;
  state.picked.set('/r\0staged\0a.ts', { diffId: 'd', lines: new Set([1]) });
  await gitStageLines(store, repo, item('staged'), { cached: {}, lines: [1] });
  expect(state.picked.size).toBe(1);
  expect(alerts.alertOnTarget).toHaveBeenCalledWith('stale');
});

test('lines that throw are told as a refusal', async () => {
  const { store } = setup();
  api({ lines: new Error('lines failed') });
  await gitStageLines(store, repoOf([]), item('unstaged'), { cached: {}, lines: [1] });
  expect(alerts.alertOnTarget).toHaveBeenCalledWith('lines failed');
});

test('discarding asks first, with the name of a folder, then discards the files the question counted', async () => {
  const { store } = setup();
  const { calls } = api();
  const repo = repoOf([change('src/a.ts'), change('src/b.ts'), change('other.ts'), change('staged.ts', { worktreeStatus: ' ', indexStatus: 'M' })]);
  await gitDiscard(store, repo, { path: 'src', dir: true });
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(confirm.mock.calls[0])).toContain('src');
  expect(calls[0]).toEqual(['discard', store.project.id, '/r', ['src/a.ts', 'src/b.ts']]);
  await gitDiscard(store, repo, null);
  expect(calls.find((call) => call[0] === 'discard' && unchecked<string[]>(call[3]).includes('other.ts'))).toBeDefined();
});

test('discarding a single file names no folder; nothing to discard, a busy list or a no leaves everything alone', async () => {
  const { store, state } = setup();
  const { calls } = api();
  await gitDiscard(store, repoOf([change('a.ts')]), { path: 'a.ts', dir: false });
  expect(calls.map((call) => call[0])).toEqual(['discard', 'info']);
  calls.length = 0;
  await gitDiscard(store, repoOf([]), null);
  state.busy = true;
  await gitDiscard(store, repoOf([change('a.ts')]), null);
  state.busy = false;
  confirm.mockResolvedValue(false);
  await gitDiscard(store, repoOf([change('a.ts')]), null);
  expect(calls).toEqual([]);
});

test('a row action that fails, or that moved to the trash only some files, says so before it reads again', async () => {
  const { store } = setup();
  const repo = repoOf([change('a.ts')]);
  api({ discard: { ok: false } });
  await gitDiscard(store, repo, null);
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('Git could not discard these changes.');
  api({ discard: { error: 'in use' } });
  await gitDiscard(store, repo, null);
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('in use');
  api({ discard: undefined });
  await gitDiscard(store, repo, null);
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('Git could not discard these changes.');
  api({ discard: new Error('thrown') });
  await gitDiscard(store, repo, null);
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('thrown');
  api({
    discard: {
      ok: true,
      failed: [
        { path: 'a.ts', error: 'busy' },
        { path: 'b.ts', error: 'denied' },
      ],
    },
  });
  await gitDiscard(store, repo, null);
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('These could not be moved to the Trash:\na.ts: busy\nb.ts: denied');
  alerts.alertOnTarget.mockClear();
  api({ discard: { ok: true, failed: [] } });
  await gitDiscard(store, repo, null);
  expect(alerts.alertOnTarget).not.toHaveBeenCalled();
});

test('ignoring adds the path to .gitignore, and taking it out of Git asks first', async () => {
  const { store, state } = setup();
  const { calls } = api();
  const repo = repoOf([change('a.ts')]);
  await gitIgnore(store, repo, { path: 'dir/a.ts', dir: false }, false);
  expect(confirm).not.toHaveBeenCalled();
  expect(calls[0]).toEqual(['ignore', store.project.id, '/r', ['dir/a.ts'], false]);
  await gitIgnore(store, repo, { path: 'dir/sub', dir: true }, true);
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(calls.filter((call) => call[0] === 'ignore')).toHaveLength(2);
  // A path that ends in a slash is asked about by its whole name.
  await gitIgnore(store, repo, { path: 'dir/', dir: true }, true);
  expect(JSON.stringify(confirm.mock.calls[1])).toContain('dir/');
  confirm.mockResolvedValue(false);
  const before = calls.length;
  await gitIgnore(store, repo, { path: 'dir/sub', dir: true }, true);
  state.busy = true;
  await gitIgnore(store, repo, { path: 'x', dir: false }, false);
  expect(calls).toHaveLength(before);
  state.busy = false;
  api({ ignore: { ok: false } });
  await gitIgnore(store, repo, { path: 'x', dir: false }, false);
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('Git could not add this to .gitignore.');
});

const icons = { plus: '+', minus: '-', discard: 'x' };
const label = (list: { label?: string; sep?: boolean }[]) => list.map((entry) => (entry.sep ? '---' : entry.label));

test('the menu of a changed file offers stage, discard and ignore, in that order, with a line between', () => {
  const { store } = setup();
  api({}, {});
  const repo = repoOf([change('a.ts', { status: 'untracked', indexStatus: '?', worktreeStatus: '?' })]);
  const items = rowMenuItems(store, repo, { side: 'unstaged', target: { path: 'a.ts', dir: false } }, icons);
  expect(label(items)).toEqual(['Stage Changes', 'Discard Changes…', '---', 'Add to .gitignore']);
  expect(items[0]).toMatchObject({ icon: '+' });
  expect(items[1]).toMatchObject({ icon: 'x', danger: true });
});

test('the menu of a staged file unstages it, and a tracked one can be ignored by taking it out of Git', () => {
  const { store } = setup();
  api();
  const repo = repoOf([change('a.ts', { indexStatus: 'M', worktreeStatus: ' ' })]);
  const items = rowMenuItems(store, repo, { side: 'staged', target: { path: 'a.ts', dir: false } }, icons);
  expect(label(items)).toEqual(['Unstage Changes', '---', 'Add to .gitignore and Remove from Git…']);
  expect(items[0]).toMatchObject({ icon: '-' });
  expect(items[2]).toMatchObject({ danger: true });
});

test('the menu of a conflicted file marks it resolved and offers nothing to ignore', () => {
  const { store } = setup();
  api();
  const repo = repoOf([change('a.ts', { status: 'conflicted', indexStatus: 'U', worktreeStatus: 'U' })]);
  expect(label(rowMenuItems(store, repo, { side: 'merge', target: { path: 'a.ts', dir: false } }, icons))).toEqual(['Stage (Mark as Resolved)']);
});

test('the menu offers only what the API can do, and nothing for a row with no change', () => {
  const { store } = setup();
  Object.assign(window, { api: {} });
  const repo = repoOf([change('a.ts')]);
  expect(rowMenuItems(store, repo, { side: 'unstaged', target: { path: 'a.ts', dir: false } }, icons)).toEqual([]);
  api({}, { ignoreProjectGitPaths: undefined });
  expect(rowMenuItems(store, repo, { side: 'staged', target: { path: 'a.ts', dir: false } }, icons)).toEqual([]);
});

test('the entries of the menu do what they say', async () => {
  const { store } = setup();
  const { calls } = api();
  const repo = repoOf([change('dir/new.ts', { status: 'untracked', indexStatus: '?', worktreeStatus: '?' }), change('dir/old.ts')]);
  const target = { path: 'dir', dir: true };
  const items = rowMenuItems(store, repo, { side: 'unstaged', target }, icons);
  const [stage, discard, , ignore, untrack] = [0, 1, 2, 3, 4].map((index) => items.at(index));
  stage?.onClick?.();
  await tick();
  expect(calls[0]?.[0]).toBe('stage');
  discard?.onClick?.();
  await tick();
  expect(calls.some((call) => call[0] === 'discard')).toBe(true);
  ignore?.onClick?.();
  await tick();
  expect(calls.some((call) => call[0] === 'ignore' && call[4] === false)).toBe(true);
  untrack?.onClick?.();
  await tick();
  expect(calls.some((call) => call[0] === 'ignore' && call[4] === true)).toBe(true);
});

test('an action started while a question is open leaves the list to that action', async () => {
  const { store, state } = setup();
  const { calls } = api();
  confirm.mockImplementation(() => {
    state.busy = true;
    return Promise.resolve(true);
  });
  await gitDiscard(store, repoOf([change('a.ts')]), null);
  await gitIgnore(store, repoOf([change('a.ts')]), { path: 'a.ts', dir: false }, true);
  expect(calls).toEqual([]);
});

test('a side the lists do not know has no file to stage, and no place to land the selection', async () => {
  const { store, state } = setup();
  api();
  const repo = repoOf([change('a.ts')]);
  expect(rowMenuItems(store, repo, { side: unchecked<never>('nowhere'), target: { path: 'a.ts', dir: false } }, icons).map((entry) => entry.label)).not.toContain('Stage Changes');
  await gitStageFiles(store, repo, [change('a.ts')], { stage: true, item: { side: unchecked<never>('nowhere'), change: change('a.ts') } });
  expect(state.selectionHint.get('/r')).toEqual({ side: 'nowhere', path: 'a.ts', index: 0 });
});
