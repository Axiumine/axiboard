// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Changes tab's edit mode (edit-mode.ts), second half: starting an edit, saving it and leaving edit mode.
// Run: npx vitest run src/renderer/views/git-changes/edit-mode-b.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const alerts = vi.hoisted(() => ({ alertOnTarget: vi.fn() }));
vi.mock('../../ui/overlay-target', async (original) => ({ ...(await original<object>()), alertOnTarget: alerts.alertOnTarget }));

import { gitEditSessions, gitExitEdit, gitSaveEdit, gitStartEdit } from './edit-mode';
import type { GitEditSession } from './edit-mode';
import { storeFor, tabState } from './changes-store';
import { pageDeps } from './page-deps';
import type { GitChange, GitRepo, Item } from './changes-model';
import { unchecked } from '../../../../testing/stand-in';
import { wireGitChanges } from '../../app/wire/git-changes';

wireGitChanges();

type Api = Record<string, unknown>;

const tick = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const original = { share: pageDeps.shareViewerDraft, confirm: pageDeps.gitChangesConfirm, refresh: pageDeps.gitGraphRefreshAfterCommit };
const confirm = vi.fn<(question: unknown) => Promise<boolean>>(() => Promise.resolve(true));
const change = (path: string): GitChange => ({ path, status: 'modified', indexStatus: ' ', worktreeStatus: 'M' });
const repo: GitRepo = { path: '/r', git: true, ahead: 0, behind: 0, commits: [], stats: { insertions: 0, deletions: 0 }, changes: [change('a.ts'), change('')] };
const item = (path = 'a.ts'): Item => ({ side: 'unstaged', change: change(path) });
let n = 0;

interface Viewer {
  host: HTMLElement;
  base: string;
  content: string;
  path: string;
  options: { onDocChange(): void };
  text: string;
  focused: number;
}
let viewers: Viewer[];
/** The nth viewer the module made. */
const viewerAt = (index: number): Viewer => unchecked<Viewer>(viewers.at(index));

function setup() {
  const body = document.createElement('div');
  document.body.appendChild(body);
  const project = { id: `edit-b-${++n}` };
  return { store: storeFor(project, body), state: tabState(project.id) };
}

function setApi(extra: Api = {}): { calls: unknown[][] } {
  const calls: unknown[][] = [];
  const answer =
    (name: string, otherwise: unknown) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      const value = name in extra ? extra[name] : otherwise;
      return value instanceof Error ? Promise.reject(value) : Promise.resolve(value);
    };
  Object.assign(window, {
    api: {
      platform: 'linux',
      getProjectGitInfo: answer('info', { ok: true, repositories: [repo] }),
      getProjectGitDiff: answer('diff', { ok: true, diff: '' }),
      readProjectGitEditFile: answer('read', { ok: true, version: 'v1', base: 'base text', content: 'file text' }),
      saveProjectGitEditFile: answer('save', { ok: true, version: 'v2' }),
      setDraft: (...args: unknown[]) => {
        calls.push(['setDraft', ...args]);
        return { ok: true };
      },
      removeDraft: (...args: unknown[]) => {
        calls.push(['removeDraft', ...args]);
      },
      ...('getDraft' in extra ? { getDraft: extra.getDraft } : {}),
    },
  });
  return { calls };
}

beforeEach(() => {
  viewers = [];
  alerts.alertOnTarget.mockClear();
  confirm.mockReset();
  confirm.mockResolvedValue(true);
  pageDeps.shareViewerDraft = vi.fn() as typeof pageDeps.shareViewerDraft;
  pageDeps.gitChangesConfirm = confirm;
  pageDeps.gitGraphRefreshAfterCommit = vi.fn();
  Object.assign(window, {
    createUnifiedMergeViewer: (...[host, base, content, { filename: path, ...options }]: [HTMLElement, string, string | undefined, Viewer['options'] & { filename: string }]) => {
      const viewer: Viewer = { host, base, content: content ?? '', path, options, text: (content ?? '').replace(/\r\n/g, '\n'), focused: 0 };
      viewers.push(viewer);
      return {
        state: { doc: { toString: () => viewer.text } },
        destroy() {},
        requestMeasure() {},
        focus() {
          viewer.focused++;
        },
      };
    },
    cmSetText: (view: { state: { doc: { toString(): string } } }, text: string) => {
      const viewer = viewers.find((candidate) => candidate.text === view.state.doc.toString());
      if (viewer) viewer.text = text;
    },
  });
});
afterEach(() => {
  pageDeps.shareViewerDraft = original.share;
  pageDeps.gitChangesConfirm = original.confirm;
  pageDeps.gitGraphRefreshAfterCommit = original.refresh;
  gitEditSessions.clear();
  document.body.replaceChildren();
  delete unchecked<{ createUnifiedMergeViewer?: unknown }>(window).createUnifiedMergeViewer;
  delete unchecked<{ cmSetText?: unknown }>(window).cmSetText;
  vi.useRealTimers();
});

const sessionOf = (state: ReturnType<typeof tabState>, path = 'a.ts') => unchecked<GitEditSession>(state.editors.get(`/r\0${path}`));

test('starting an edit opens the file on disk in the editor, shows it, and focuses it', async () => {
  const { store, state } = setup();
  const { calls } = setApi();
  await gitStartEdit(store, repo, item());
  const edit = sessionOf(state);
  expect(calls[0]).toEqual(['read', store.project.id, '/r', 'a.ts']);
  expect(viewers).toHaveLength(1);
  expect(viewerAt(0)).toMatchObject({ base: 'base text', content: 'file text', path: 'a.ts', focused: 1 });
  expect(viewerAt(0).host.className).toBe('git-edit-editor');
  expect(edit).toMatchObject({ saved: 'file text', version: 'v1', filePath: '/r/a.ts', busy: false, kept: null });
  expect(gitEditSessions.has(edit)).toBe(true);
  // The tab redraws, and a diff is read for the file shown.
  expect(store.version).toBeGreaterThan(0);
  // Already in edit mode: nothing happens.
  await gitStartEdit(store, repo, item());
  expect(viewers).toHaveLength(1);
});

test('a file that cannot be read says so, with its own words or ours', async () => {
  const { store, state } = setup();
  setApi({ read: { ok: false, error: 'permission denied' } });
  await gitStartEdit(store, repo, item());
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('permission denied');
  setApi({ read: undefined });
  await gitStartEdit(store, repo, item());
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('Could not open this file.');
  setApi({ read: new Error('gone') });
  await gitStartEdit(store, repo, item());
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('gone');
  expect(state.editors.size).toBe(0);
  expect(viewers).toHaveLength(0);
});

test('a file opened twice at once opens once', async () => {
  const { store, state } = setup();
  setApi();
  await Promise.all([gitStartEdit(store, repo, item()), gitStartEdit(store, repo, item())]);
  expect(viewers).toHaveLength(1);
  expect(state.editors.size).toBe(1);
});

test('an empty file opens with no text', async () => {
  const { store, state } = setup();
  setApi({ read: { ok: true, version: 1, base: '' } });
  await gitStartEdit(store, repo, item());
  expect(sessionOf(state).saved).toBe('');
});

test('typing keeps the text in a draft a moment later, once the file is in edit mode', async () => {
  vi.useFakeTimers();
  const { store, state } = setup();
  const { calls } = setApi();
  await gitStartEdit(store, repo, item());
  const edit = sessionOf(state);
  const heard = vi.fn();
  const { gitWatchEdit } = await import('./edit-mode');
  gitWatchEdit(edit, heard);
  viewerAt(0).text = 'typed once';
  viewerAt(0).options.onDocChange();
  viewerAt(0).text = 'typed twice';
  viewerAt(0).options.onDocChange();
  expect(heard).toHaveBeenCalledTimes(2);
  expect(calls.some((call) => call[0] === 'setDraft')).toBe(false);
  vi.advanceTimersByTime(299);
  expect(calls.some((call) => call[0] === 'setDraft')).toBe(false);
  vi.advanceTimersByTime(1);
  expect(calls.filter((call) => call[0] === 'setDraft')).toEqual([['setDraft', '/r/a.ts', { content: 'typed twice', base: 'file text' }]]);
  // Left behind by a file that left edit mode: no timer is started.
  gitEditSessions.delete(edit);
  viewerAt(0).options.onDocChange();
  expect(edit.draftTimer).toBeNull();
});

test('a draft kept for the file comes back, and saving asks first when the file changed since it began', async () => {
  const cases: [string, { content: string; base: string }, string, unknown][] = [
    ['file text', { content: 'draft', base: 'file text' }, 'draft', 'v1'],
    ['file text', { content: 'file text', base: 'other base' }, 'file text', 'changed-since-draft'],
    ['a\r\nb', { content: 'a\r\nb', base: 'a\nb' }, 'a\nb', 'v1'],
  ];
  for (const [onDisk, draft, text, version] of cases) {
    const { store, state } = setup();
    viewers = [];
    setApi({ getDraft: () => draft, read: { ok: true, version: 'v1', base: 'base text', content: onDisk } });
    await gitStartEdit(store, repo, item());
    const edit = sessionOf(state);
    expect(edit.kept).toBe(draft.content);
    expect(edit.version).toBe(version);
    expect(viewerAt(0).text).toBe(text);
  }
});

test("the editor's save shortcut saves the file, and does not reach the page", async () => {
  const { store, state } = setup();
  const { calls } = setApi();
  await gitStartEdit(store, repo, item());
  viewerAt(0).text = 'changed';
  const reached = vi.fn();
  document.body.addEventListener('cm-save', reached);
  document.body.appendChild(viewerAt(0).host);
  viewerAt(0).host.dispatchEvent(new CustomEvent('cm-save', { bubbles: true }));
  await tick();
  expect(reached).not.toHaveBeenCalled();
  expect(calls.find((call) => call[0] === 'save')).toEqual(['save', store.project.id, '/r', 'a.ts', 'changed', 'v1']);
  expect(sessionOf(state).saved).toBe('changed');
});

async function started(extra: Api = {}) {
  viewers = [];
  const { store, state } = setup();
  const api = setApi(extra);
  await gitStartEdit(store, repo, item());
  return { store, state, edit: sessionOf(state), viewer: viewerAt(0), ...api };
}

test('saving writes the text, keeps the new version, and reads the lists again', async () => {
  const { store, edit, viewer, calls } = await started();
  viewer.text = 'edited';
  const watcher = vi.fn();
  const { gitWatchEdit } = await import('./edit-mode');
  gitWatchEdit(edit, watcher);
  await gitSaveEdit(store, repo, item(), { session: edit });
  expect(edit).toMatchObject({ version: 'v2', saved: 'edited', busy: false });
  expect(watcher).toHaveBeenCalledTimes(2);
  expect(calls.at(-1)?.[0]).toBe('info');
});

test('nothing to save, or a save already running, does nothing; forcing saves unchanged text with no version', async () => {
  const { store, edit, calls } = await started();
  await gitSaveEdit(store, repo, item(), { session: edit });
  edit.busy = true;
  await gitSaveEdit(store, repo, item(), { session: edit, force: true });
  expect(calls.some((call) => call[0] === 'save')).toBe(false);
  edit.busy = false;
  await gitSaveEdit(store, repo, item(), { session: edit, force: true });
  expect(calls.find((call) => call[0] === 'save')).toEqual(['save', store.project.id, '/r', 'a.ts', 'file text', null]);
});

test('a kind of line end picked with no edit is saved, and once', async () => {
  const { store, edit, calls } = await started();
  Reflect.set(window, 'cmEolChosen', () => true);
  await gitSaveEdit(store, repo, item(), { session: edit });
  await gitSaveEdit(store, repo, item(), { session: edit });
  expect(calls.filter((call) => call[0] === 'save')).toEqual([['save', store.project.id, '/r', 'a.ts', 'file text', 'v1', true]]);
  Reflect.deleteProperty(window, 'cmEolChosen');
});

test('in a file of more than one kind of line end a pick is unsaved, also of the kind most lines have', async () => {
  const { store, edit, calls } = await started({ read: { ok: true, version: 'v1', base: 'base text', content: 'a\r\nb\n' } });
  const { gitEditState } = await import('./edit-mode');
  expect(gitEditState(edit)).toBe('clean');
  Reflect.set(window, 'cmEolChosen', () => true);
  expect(gitEditState(edit)).toBe('dirty');
  await gitSaveEdit(store, repo, item(), { session: edit });
  expect(calls.filter((call) => call[0] === 'save')).toHaveLength(1);
  expect(gitEditState(edit)).toBe('clean');
  Reflect.deleteProperty(window, 'cmEolChosen');
});

test('a file that changed on disk is overwritten when the user agrees, and left alone when not', async () => {
  const { store, edit, viewer, calls } = await started({ save: { ok: false, code: 'CHANGED' } });
  viewer.text = 'edited';
  confirm.mockResolvedValueOnce(false);
  await gitSaveEdit(store, repo, item(), { session: edit });
  expect(JSON.stringify(confirm.mock.calls[0])).toContain('“a.ts” changed on disk');
  expect(calls.filter((call) => call[0] === 'save')).toHaveLength(1);
  expect(alerts.alertOnTarget).not.toHaveBeenCalled();
  unchecked<{ api: Api }>(window).api.saveProjectGitEditFile = (...args: unknown[]) => {
    calls.push(['save', ...args]);
    return Promise.resolve(args[4] === null ? { ok: true, version: 'forced' } : { ok: false, code: 'CHANGED' });
  };
  await gitSaveEdit(store, repo, item(), { session: edit });
  expect(calls.filter((call) => call[0] === 'save').map((call) => call[5])).toEqual(['v1', 'v1', null]);
  expect(edit.version).toBe('forced');
});

test('a file with no name in its path is named by the path when asking', async () => {
  const { store, state } = setup();
  setApi();
  await gitStartEdit(store, repo, item(''));
  const edit = sessionOf(state, '');
  viewerAt(0).text = 'edited';
  unchecked<{ api: Api }>(window).api.saveProjectGitEditFile = () => Promise.resolve({ ok: false, code: 'CHANGED' });
  confirm.mockResolvedValueOnce(false);
  await gitSaveEdit(store, repo, item(''), { session: edit });
  expect(JSON.stringify(confirm.mock.calls[0])).toContain('“” changed on disk');
});

test('a save that fails says why, with its own words, ours, or the one that was thrown', async () => {
  for (const [answer, message] of [
    [{ ok: false, error: 'disk full' }, 'disk full'],
    [{ ok: false }, 'Could not save the file.'],
    [undefined, 'Could not save the file.'],
    [new Error('write failed'), 'write failed'],
  ] as const) {
    const { store, edit, viewer } = await started({ save: answer });
    viewer.text = 'edited';
    await gitSaveEdit(store, repo, item(), { session: edit });
    expect(alerts.alertOnTarget).toHaveBeenLastCalledWith(message);
    expect(edit.busy).toBe(false);
  }
});

test('leaving edit mode of a file with nothing unsaved goes back to the diff, read again', async () => {
  const { store, state, edit, calls } = await started();
  state.diffs.set('/r\0unstaged\0a.ts', { diff: 'old' });
  state.diffs.set('/r\0staged\0a.ts', { diff: 'old' });
  await gitExitEdit(store, repo, item());
  expect(confirm).not.toHaveBeenCalled();
  expect(state.editors.size).toBe(0);
  expect(gitEditSessions.has(edit)).toBe(false);
  expect(state.diffs.has('/r\0staged\0a.ts')).toBe(false);
  expect(state.diffs.get('/r\0unstaged\0a.ts')?.diff).not.toBe('old');
  expect(calls.some((call) => call[0] === 'info')).toBe(true);
  // A file that is not in edit mode: nothing.
  const before = calls.length;
  await gitExitEdit(store, repo, item());
  expect(calls).toHaveLength(before);
});

test('leaving edit mode with text that is not saved asks first, and a no keeps the edit', async () => {
  const { store, state, edit, viewer } = await started();
  viewer.text = 'unsaved';
  confirm.mockResolvedValueOnce(false);
  await gitExitEdit(store, repo, item());
  expect(JSON.stringify(confirm.mock.calls[0])).toContain('Discard your changes to “a.ts”?');
  expect(state.editors.get('/r\0a.ts')).toBe(edit);
  await gitExitEdit(store, repo, item());
  expect(state.editors.size).toBe(0);
});

test('an edit that was left or replaced while the question was open is not left twice', async () => {
  const { store, state, viewer } = await started();
  viewer.text = 'unsaved';
  confirm.mockImplementationOnce(() => {
    state.editors.delete('/r\0a.ts');
    return Promise.resolve(true);
  });
  await gitExitEdit(store, repo, item());
  expect(state.editors.size).toBe(0);
});

test('a file with no name in its path is named by the path when asking to discard', async () => {
  const { store, state } = setup();
  setApi();
  await gitStartEdit(store, repo, item(''));
  viewerAt(0).text = 'unsaved';
  expect(sessionOf(state, '')).toBeDefined();
  confirm.mockResolvedValueOnce(false);
  await gitExitEdit(store, repo, item(''));
  expect(JSON.stringify(confirm.mock.calls[0])).toContain('Discard your changes to “”?');
});
