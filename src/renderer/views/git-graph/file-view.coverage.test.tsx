// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The file open in a Git Graph record (file-view.ts): which revisions it is read at, opening it, its viewer (read-only,
// a diff, or none), the slot it is mounted in, keeping and placing it across a draw of the panel, Expand, the window of
// its own and the overlay over the page.
// Run: npx vitest run src/renderer/views/git-graph/file-view.coverage.test.tsx
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi, type Mock } from 'vitest';

const mocks = vi.hoisted(() => ({
  renderPanel: vi.fn(),
  api: vi.fn((): Promise<unknown> => Promise.resolve({ ok: true })),
  keyOf: (state: { detailsData?: { mode?: string; hash?: string; fromHash?: string; toHash?: string } | null; openFile?: { detailsKey?: string } | null }): string | null => {
    const data = state.detailsData;
    return data ? `${data.mode}:${data.hash || ''}:${data.fromHash || ''}:${data.toHash || ''}` : null;
  },
}));
vi.mock('./inline-scrolls', async (original) => ({ ...(await original<object>()), gitGraphDetailsKey: mocks.keyOf }));
vi.mock('./state', async (original) => ({ ...(await original<object>()), gitGraphApi: mocks.api }));
vi.mock('./details', () => ({ gitGraphRenderDetailsPanel: mocks.renderPanel }));
vi.mock('./details-parts', async (original) => {
  const { createElement: h } = await import('react');
  return {
    ...(await original<object>()),
    GgDetailsDiffNone: ({ message }: { message: string }) => h('p', { className: 'none' }, message),
    GgFileWindow: ({ file }: { file: { path: string } }) => h('div', { className: 'file-window' }, h('div', { id: 'gg-file-window-body' }, file.path)),
    GgLoading: () => h('i', { className: 'loading' }),
    gitGraphOpenFileFor: (state: Parameters<typeof mocks.keyOf>[0]) => (state.openFile && (state.openFile.detailsKey ?? null) === mocks.keyOf(state) ? state.openFile : null),
  };
});

import { pageDeps } from './page-deps';
import {
  gitGraphCloseDiffHost,
  gitGraphCloseOpenFile,
  gitGraphCreateFileViewer,
  gitGraphEnsureDiffHost,
  gitGraphExpandOpenFile,
  gitGraphFetchFileView,
  gitGraphFileRevs,
  gitGraphFileWindowSpec,
  gitGraphKeepFileView,
  gitGraphMountFileView,
  gitGraphNoteFileViewed,
  gitGraphOpenFileIn,
  gitGraphOpenFileWindow,
  gitGraphPlaceFileView,
  gitGraphRenderFileWindow,
} from './file-view';
import type { GgOpenFile, GgProject, GgState } from './types';
import { first, must } from '../../../../testing/must';
import { callLoosely } from '../../../../testing/git-graph/kit';
import { stateWith } from '../../../../testing/git-graph/state-with';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

const original = { ...pageDeps };
/** The editor's factories as the page holds them (the viewers are the editor's own). */
const editor = (name: string, value: unknown): boolean => Reflect.set(window, name, value);
const flush = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};
const project: GgProject = { id: 'p1' };
const REPO = { path: '/work/shop', git: true };
const stateOf = (extra: object = {}): GgState => stateWith({ repositories: [REPO], selectedRepo: REPO.path, rows: [], detailsLoading: false, keptFileView: undefined, ...extra });
const single = (extra: Record<string, unknown> = {}) => ({ mode: 'single', hash: 'h1', ...extra });
const fileOf = (extra: Partial<GgOpenFile> = {}): GgOpenFile => ({
  key: 'k',
  detailsKey: 'single:h1::',
  kind: 'diff',
  repoPath: REPO.path,
  path: 'a.ts',
  oldPath: null,
  status: null,
  fromRev: 'h1^',
  toRev: 'h1',
  loading: false,
  result: { ok: true, oldContent: 'old', newContent: 'new', content: 'text' },
  error: null,
  ...extra,
});

beforeEach(() => {
  mocks.renderPanel.mockClear();
  mocks.api.mockClear();
  Object.assign(pageDeps, {
    gitGraphMarkFileReviewedIfActive: vi.fn(),
    gitGraphCompareCall: vi.fn(() => Promise.resolve({ ok: true, content: 'at rev' })),
    gitGraphCompareFileDiff: vi.fn(() => Promise.resolve({ ok: true, oldContent: 'a', newContent: 'b' })),
    gitGraphDetailsView: (state: unknown) => state,
  });
});
afterEach(() => {
  Object.assign(pageDeps, original);
  for (const name of ['createReadOnlyViewer', 'createUnifiedMergeViewer']) Reflect.deleteProperty(window, name);
  document.body.replaceChildren();
});

test('a file of a commit is read from its parent to it; of the working tree, from HEAD; of a comparison, from one side to the other', () => {
  expect(gitGraphFileRevs(stateOf({ detailsData: single() }), 'diff')).toEqual({ fromRev: 'h1^', toRev: 'h1' });
  expect(gitGraphFileRevs(stateOf({ detailsData: single(), headHash: 'ignored' }), 'working')).toEqual({ fromRev: 'h1^', toRev: null });
  expect(gitGraphFileRevs(stateOf({ detailsData: single({ kind: 'uncommitted', hash: '#uncommitted' }), headHash: 'abc' }), 'diff')).toEqual({ fromRev: 'abc', toRev: null });
  expect(gitGraphFileRevs(stateOf({ detailsData: single({ kind: 'uncommitted', hash: '#uncommitted' }) }), 'diff')).toEqual({ fromRev: 'HEAD', toRev: null });
  expect(gitGraphFileRevs(stateOf({ detailsData: { mode: 'compare', fromHash: 'a', toHash: 'b' } }), 'diff')).toEqual({ fromRev: 'a', toRev: 'b' });
  expect(gitGraphFileRevs(stateOf({ detailsData: { mode: 'compare', fromHash: '#uncommitted', toHash: '#uncommitted' } }), 'diff')).toEqual({ fromRev: null, toRev: null });
  expect(gitGraphFileRevs(stateOf({ detailsData: { mode: 'compare', fromHash: 'a', toHash: 'b' } }), 'working')).toEqual({ fromRev: 'a', toRev: null });
  expect(gitGraphFileRevs(stateOf({ detailsData: null }), 'diff')).toEqual({ fromRev: 'undefined^', toRev: undefined });
});

test("a file at its revision is the record's commit, or the newer side of a comparison, and none for the working tree", () => {
  expect(gitGraphFileRevs(stateOf({ detailsData: single() }), 'revision')).toEqual({ fromRev: null, toRev: 'h1' });
  expect(gitGraphFileRevs(stateOf({ detailsData: { mode: 'compare', fromHash: 'a', toHash: 'b' } }), 'revision')).toEqual({ fromRev: null, toRev: 'b' });
  expect(gitGraphFileRevs(stateOf({ detailsData: { mode: 'compare', toHash: '#uncommitted' } }), 'revision')).toBeNull();
  expect(gitGraphFileRevs(stateOf({ detailsData: null }), 'revision')).toBeNull();
});

test('a file is opened under the commit with what the list knows of it, marked as viewed, and shown loading then mounted in its slot', async () => {
  const body = document.body.appendChild(document.createElement('div'));
  const slot = body.appendChild(document.createElement('div'));
  slot.id = 'gg-inline-diff-body';
  editor('createUnifiedMergeViewer', vi.fn());
  const state = stateOf({ detailsData: single({ files: [{ path: 'a.ts', oldPath: 'old.ts', status: 'renamed' }] }) });
  const file = must(gitGraphOpenFileIn(project, state, body, { repo: REPO, filePath: 'a.ts' }));
  expect(file).toMatchObject({ kind: 'diff', repoPath: REPO.path, path: 'a.ts', oldPath: 'old.ts', status: 'renamed', fromRev: 'h1^', toRev: 'h1', loading: true });
  expect(state.openFile).toBe(file);
  expect(state.lastViewedFilePath).toBe('a.ts');
  expect(pageDeps.gitGraphMarkFileReviewedIfActive).toHaveBeenCalledWith(project, state, body, 'a.ts');
  expect(mocks.renderPanel).toHaveBeenCalledWith(project, state, body);
  await flush();
  expect(file.loading).toBe(false);
  expect(file.result).toMatchObject({ ok: true });
  expect(Reflect.get(window, 'createUnifiedMergeViewer')).toHaveBeenCalledWith(slot, 'a', 'b', { filename: 'a.ts', readOnly: true });
});

test('a file that cannot be opened says nothing when no record, repository, path or revision is there, or the record is still loading', () => {
  const body = document.createElement('div');
  expect(gitGraphOpenFileIn(project, stateOf(), body, { repo: REPO, filePath: 'a.ts' })).toBeNull();
  expect(gitGraphOpenFileIn(project, stateOf({ detailsData: single() }), body, { repo: null, filePath: 'a.ts' })).toBeNull();
  expect(gitGraphOpenFileIn(project, stateOf({ detailsData: single() }), body, { repo: REPO, filePath: '' })).toBeNull();
  expect(gitGraphOpenFileIn(project, stateOf({ detailsData: single(), detailsLoading: true }), body, { repo: REPO, filePath: 'a.ts' })).toBeNull();
  expect(gitGraphOpenFileIn(project, stateOf({ detailsData: { mode: 'compare', toHash: '#uncommitted' } }), body, { repo: REPO, filePath: 'a.ts', kind: 'revision' })).toBeNull();
  expect(mocks.renderPanel).not.toHaveBeenCalled();
});

test('a file the list does not know is opened with no old name or status, and a failed read says why, or says it could not be loaded', async () => {
  const body = document.body.appendChild(document.createElement('div'));
  const state = stateOf({ detailsData: single({ files: undefined }) });
  const bare = must(gitGraphOpenFileIn(project, state, body, { repo: REPO, filePath: 'x.ts' }));
  expect(bare).toMatchObject({ oldPath: null, status: null });
  for (const [answer, message] of [
    [{ ok: false, error: 'bad object' }, 'bad object'],
    [{ ok: false }, 'Could not load the file.'],
    [null, 'Could not load the file.'],
  ] as const) {
    Object.assign(pageDeps, { gitGraphCompareFileDiff: vi.fn(() => Promise.resolve(answer)) });
    const file = must(gitGraphOpenFileIn(project, state, body, { repo: REPO, filePath: 'x.ts' }));
    await flush();
    expect(file.error).toBe(message);
  }
});

test('an answer for a file that is no longer the open one, or for a tab that left the page, is kept on the file and mounts nothing', async () => {
  const body = document.body.appendChild(document.createElement('div'));
  const slot = body.appendChild(document.createElement('div'));
  slot.id = 'gg-inline-diff-body';
  const mount = vi.fn();
  editor('createUnifiedMergeViewer', mount);
  const state = stateOf({ detailsData: single() });
  const first = must(gitGraphOpenFileIn(project, state, body, { repo: REPO, filePath: 'a.ts' }));
  state.openFile = null;
  await flush();
  expect(first.result).toMatchObject({ ok: true });
  expect(mount).not.toHaveBeenCalled();
  const second = must(gitGraphOpenFileIn(project, state, body, { repo: REPO, filePath: 'b.ts' }));
  body.remove();
  await flush();
  expect(second.loading).toBe(false);
  expect(mount).not.toHaveBeenCalled();
  const noSlot = document.createElement('div');
  document.body.appendChild(noSlot);
  gitGraphOpenFileIn(project, state, noSlot, { repo: REPO, filePath: 'c.ts' });
  await flush();
  expect(mount).not.toHaveBeenCalled();
});

test('the content of a file is asked at its revision, or as both sides of its diff', async () => {
  await gitGraphFetchFileView('p1', fileOf({ kind: 'revision', toRev: 'h9' }));
  expect(pageDeps.gitGraphCompareCall).toHaveBeenCalledWith('getGitGraphFileAtRevision', 'p1', REPO.path, 'h9', 'a.ts');
  await gitGraphFetchFileView('p1', fileOf({ oldPath: 'old.ts' }));
  expect(pageDeps.gitGraphCompareFileDiff).toHaveBeenCalledWith({ projectId: 'p1', repoPath: REPO.path }, { fromRev: 'h1^', toRev: 'h1', path: 'a.ts', oldPath: 'old.ts' });
});

test('the viewer of a file is the read-only one at a revision, a diff otherwise, one with the other when it lacks the first, and none with no editor', () => {
  const host = document.createElement('div');
  const readOnly = vi.fn(() => 'ro');
  const merge = vi.fn(() => 'merge');
  expect(gitGraphCreateFileViewer(host, fileOf({ kind: 'revision' }))).toBeNull();
  expect(gitGraphCreateFileViewer(host, fileOf())).toBeNull();
  editor('createUnifiedMergeViewer', merge);
  expect(gitGraphCreateFileViewer(host, fileOf({ kind: 'revision', result: null }))).toBe('merge');
  expect(merge).toHaveBeenLastCalledWith(host, '', '', { filename: 'a.ts', readOnly: true });
  expect(gitGraphCreateFileViewer(host, fileOf({ result: null }))).toBe('merge');
  expect(merge).toHaveBeenLastCalledWith(host, '', '', { filename: 'a.ts', readOnly: true });
  editor('createReadOnlyViewer', readOnly);
  expect(gitGraphCreateFileViewer(host, fileOf({ kind: 'revision', result: { content: 'x' } }))).toBe('ro');
  expect(readOnly).toHaveBeenCalledWith(host, 'x', 'a.ts');
  expect(gitGraphCreateFileViewer(host, fileOf({ kind: 'revision', result: {} }))).toBe('ro');
  expect(readOnly).toHaveBeenLastCalledWith(host, '', 'a.ts');
});

test('a slot shows the file loading, its error, or its viewer, and what a viewer left in it goes before the next draw', () => {
  const slot = document.createElement('div');
  document.body.appendChild(slot);
  editor(
    'createUnifiedMergeViewer',
    vi.fn((host: HTMLElement) => {
      host.appendChild(document.createElement('b')).className = 'viewer';
    }),
  );
  gitGraphMountFileView(slot, fileOf({ loading: true }));
  expect(slot.querySelector('.loading')).not.toBeNull();
  gitGraphMountFileView(slot, fileOf({ error: 'denied', result: null }));
  expect(slot.querySelector('.none')?.textContent).toBe('denied');
  gitGraphMountFileView(slot, fileOf());
  expect(slot.querySelector('.viewer')).not.toBeNull();
  expect((slot as HTMLElement & { ggMounted?: boolean }).ggMounted).toBe(true);
  gitGraphMountFileView(slot, fileOf({ key: 'other' }));
  expect(slot.querySelectorAll('.viewer')).toHaveLength(1);
  gitGraphMountFileView(slot, fileOf({ loading: true }));
  expect(slot.querySelector('.viewer')).toBeNull();
});

function panel(file: GgOpenFile | null, mounted = true) {
  const root = document.createElement('div');
  const slot = root.appendChild(document.createElement('div'));
  slot.id = 'gg-inline-diff-body';
  Object.assign(slot, { ggMounted: mounted, ggFileKey: file?.key });
  const scroller = slot.appendChild(document.createElement('div'));
  scroller.className = 'cm-scroller';
  scroller.scrollTop = 7;
  scroller.scrollLeft = 3;
  return { root, slot, scroller };
}

test('the viewer of the open file is taken out of the panel before it is drawn again, with its scroll, only when it is mounted for this file', () => {
  const file = fileOf();
  const state = stateOf({ detailsData: single(), openFile: file });
  const { root, slot, scroller } = panel(file);
  gitGraphKeepFileView(root, state);
  expect(state.keptFileView).toMatchObject({ host: slot, key: 'k', scrolls: [[scroller, 7, 3]] });
  expect(slot.isConnected).toBe(false);
  const again = stateOf({ keptFileView: { key: 'x' } });
  gitGraphKeepFileView(root, again);
  expect(again.keptFileView).toEqual({ key: 'x' });
  for (const [root2, st] of [
    [null, stateOf({ openFile: file })],
    [document.createElement('div'), stateOf({ openFile: file })],
    [panel(file).root, stateOf({ openFile: null })],
    [panel(file, false).root, stateOf({ openFile: file })],
    [panel(fileOf({ key: 'other' })).root, stateOf({ openFile: file })],
  ] as const) {
    gitGraphKeepFileView(root2, st);
    expect(st.keptFileView).toBeUndefined();
  }
  callLoosely(gitGraphKeepFileView, {}, stateOf({ openFile: file }));
});

test('the open file is put in the panel just drawn: the viewer kept from before at its scroll, a new one, or nothing when the slot already holds it', () => {
  const file = fileOf();
  editor(
    'createUnifiedMergeViewer',
    vi.fn((host: HTMLElement) => {
      host.appendChild(document.createElement('b')).className = 'new';
    }),
  );
  const kept = panel(file);
  const state = stateOf({ detailsData: single(), openFile: file });
  gitGraphKeepFileView(kept.root, state);
  const fresh = panel(null, false);
  fresh.slot.replaceChildren();
  Object.assign(fresh.slot, { ggMounted: false, ggFileKey: undefined });
  gitGraphPlaceFileView(fresh.root, state);
  expect(fresh.root.querySelector('#gg-inline-diff-body')).toBe(kept.slot);
  expect(kept.scroller.scrollTop).toBe(7);
  expect(state.keptFileView).toBeNull();
  const next = panel(null, false);
  next.slot.replaceChildren();
  gitGraphPlaceFileView(next.root, state);
  expect(next.slot.querySelector('.new')).not.toBeNull();
  const same = panel(file);
  const before = same.slot.innerHTML;
  gitGraphPlaceFileView(same.root, state);
  expect(same.slot.innerHTML).toBe(before);
  gitGraphPlaceFileView(document.createElement('div'), state);
  gitGraphPlaceFileView(same.root, stateOf({ openFile: null }));
  const other = stateOf({ detailsData: single(), openFile: file, keptFileView: undefined });
  other.keptFileView = { host: kept.slot, key: 'other-key', scrolls: [] };
  const slotted = panel(null, false);
  gitGraphPlaceFileView(slotted.root, other);
  expect(slotted.slot.querySelector('.new')).not.toBeNull();
});

test('Expand opens the open file over the window with its viewer, and does nothing while it loads, failed or none is open', () => {
  const state = stateOf({ detailsData: single(), openFile: fileOf() });
  editor('createUnifiedMergeViewer', vi.fn());
  expect(gitGraphExpandOpenFile(state)).toBe(true);
  expect(document.getElementById('gg-diff-host')).not.toBeNull();
  expect(Reflect.get(window, 'createUnifiedMergeViewer')).toHaveBeenCalledTimes(1);
  expect(gitGraphExpandOpenFile(stateOf({ detailsData: single(), openFile: fileOf({ loading: true }) }))).toBe(false);
  expect(gitGraphExpandOpenFile(stateOf({ detailsData: single(), openFile: fileOf({ error: 'x' }) }))).toBe(false);
  expect(gitGraphExpandOpenFile(stateOf())).toBe(false);
  gitGraphCloseDiffHost();
  expect(document.getElementById('gg-diff-host')).toBeNull();
  expect(() => {
    gitGraphCloseDiffHost();
  }).not.toThrow();
});

test('the overlay is made once, and its content element is the one to fill', () => {
  const content = gitGraphEnsureDiffHost();
  expect(content.className).toBe('gg-diff-host-content');
  expect(gitGraphEnsureDiffHost()).toBe(content);
  gitGraphCloseDiffHost();
});

test('the close button of the expanded file takes its overlay away', () => {
  gitGraphEnsureDiffHost();
  act(() => {
    fireEvent.click(first(document.body, '#gg-diff-host .gg-details-close'));
  });
  expect(document.getElementById('gg-diff-host')).toBeNull();
});

test("what a window of its own needs: the file, the revisions, and the commit's name and title from the row, the record or the hash", () => {
  const file = fileOf({ oldPath: 'o.ts', status: 'renamed' });
  const row = { hash: 'h1', shortHash: 'abc1234', subject: 'From the row' };
  expect(gitGraphFileWindowSpec(stateOf({ detailsData: single({ commit: { subject: 'From the record' } }), rows: [row] }), file)).toEqual({
    repo: REPO.path,
    path: 'a.ts',
    oldPath: 'o.ts',
    status: 'renamed',
    kind: 'diff',
    fromRev: 'h1^',
    toRev: 'h1',
    label: 'abc1234',
    subject: 'From the record',
  });
  expect(gitGraphFileWindowSpec(stateOf({ detailsData: single({ commit: { shortHash: 'def5678' } }), rows: [{ hash: 'h1', subject: 'Row subject' }] }), file)).toMatchObject({ label: 'def5678', subject: 'Row subject' });
  expect(gitGraphFileWindowSpec(stateOf({ detailsData: single({ hash: 'abcdef1234567890' }), rows: undefined }), file)).toMatchObject({ label: 'abcdef12', subject: '' });
  expect(gitGraphFileWindowSpec(stateOf({ detailsData: { mode: 'compare', toHash: '#uncommitted' } }), file)).toMatchObject({ label: 'Uncommitted', subject: 'Uncommitted Changes' });
  expect(gitGraphFileWindowSpec(stateOf({ detailsData: null }), file)).toMatchObject({ label: '', subject: '' });
});

test('the open file goes to a window of its own with its spec, and none is opened for no file', () => {
  const state = stateOf({ detailsData: single(), openFile: fileOf() });
  expect(gitGraphOpenFileWindow(project, state)).toMatchObject({ path: 'a.ts' });
  expect(mocks.api).toHaveBeenCalledWith('openGitFileWindow', 'p1', REPO.path, expect.objectContaining({ path: 'a.ts' }));
  mocks.api.mockClear();
  expect(gitGraphOpenFileWindow(project, stateOf())).toBeNull();
  expect(mocks.api).not.toHaveBeenCalled();
});

test("closing the file shows the commit's text alone again, and viewing a file records it for the review", () => {
  const body = document.createElement('div');
  const state = stateOf({ openFile: fileOf(), keptFileView: {} });
  gitGraphCloseOpenFile(project, state, body);
  expect(state.openFile).toBeNull();
  expect(state.keptFileView).toBeNull();
  expect(mocks.renderPanel).toHaveBeenCalledWith(project, state, body);
  gitGraphNoteFileViewed(project, state, body, 'z.ts');
  expect(state.lastViewedFilePath).toBe('z.ts');
  expect(pageDeps.gitGraphMarkFileReviewedIfActive).toHaveBeenCalledWith(project, state, body, 'z.ts');
});

test('a file in a window of its own is drawn loading, then with its viewer, or its error, or its error text defaulted', async () => {
  editor('createUnifiedMergeViewer', vi.fn());
  const host = document.body.appendChild(document.createElement('div'));
  const done = gitGraphRenderFileWindow(host, 'p1', { repo: REPO.path, path: 'a.ts', fromRev: 'a', toRev: 'b', label: 'abc', subject: 'S', oldPath: 'o.ts', status: 'modified' });
  expect(host.querySelector('.loading')).not.toBeNull();
  const file = await done;
  expect(file).toMatchObject({ key: 'window', kind: 'diff', oldPath: 'o.ts', status: 'modified', fromRev: 'a', toRev: 'b', loading: false });
  expect(Reflect.get(window, 'createUnifiedMergeViewer')).toHaveBeenCalledTimes(1);
  pageDeps.gitGraphCompareFileDiff = vi.fn(() => Promise.resolve({ ok: false, error: 'gone' }));
  const failed = await gitGraphRenderFileWindow(document.body.appendChild(document.createElement('div')), 'p1', { repo: REPO.path, path: 'a.ts', kind: 'working' });
  expect(failed).toMatchObject({ kind: 'working', error: 'gone', oldPath: null, status: null, fromRev: null, toRev: null });
  Object.assign(pageDeps, { gitGraphCompareFileDiff: vi.fn(() => Promise.resolve(null)) });
  const defaulted = await gitGraphRenderFileWindow(document.body.appendChild(document.createElement('div')), 'p1', { repo: REPO.path, path: 'a.ts' });
  expect(defaulted.error).toBe('Could not load the file.');
  const gone = document.body.appendChild(document.createElement('div'));
  const late = gitGraphRenderFileWindow(gone, 'p1', { repo: REPO.path, path: 'a.ts' });
  const slot = first(gone, '#gg-file-window-body');
  Object.defineProperty(slot, 'isConnected', { value: false });
  await late;
  expect(slot.isConnected).toBe(false);
});

/** Viewers that can be destroyed, as the editor's own are, in the order they were made. */
function destroyableViewers(): { destroy: Mock<() => void> }[] {
  const made: { destroy: Mock<() => void> }[] = [];
  editor(
    'createUnifiedMergeViewer',
    vi.fn(() => {
      const viewer = { destroy: vi.fn<() => void>() };
      made.push(viewer);
      return viewer;
    }),
  );
  return made;
}
const destroyed = (made: { destroy: Mock<() => void> }[]): number[] => made.map((viewer) => viewer.destroy.mock.calls.length);

test('a viewer is destroyed, not just dropped, when its slot shows another file, loads or is gone', () => {
  const made = destroyableViewers();
  const slot = document.body.appendChild(document.createElement('div'));
  gitGraphMountFileView(slot, fileOf());
  gitGraphMountFileView(slot, fileOf({ key: 'other' }));
  expect(destroyed(made)).toEqual([1, 0]);
  gitGraphMountFileView(slot, fileOf({ loading: true }));
  expect(destroyed(made)).toEqual([1, 1]);
  const elsewhere = document.body.appendChild(document.createElement('div'));
  gitGraphMountFileView(elsewhere, fileOf());
  elsewhere.remove();
  gitGraphMountFileView(slot, fileOf());
  expect(destroyed(made)).toEqual([1, 1, 1, 0]);
});

test('a viewer kept out of the panel stays while it is out and goes back with it, then goes with its slot', () => {
  const made = destroyableViewers();
  const file = fileOf();
  const state = stateOf({ detailsData: single(), openFile: file });
  const first = panel(file, false);
  document.body.append(first.root);
  gitGraphMountFileView(first.slot, file);
  gitGraphKeepFileView(first.root, state);
  const elsewhere = document.body.appendChild(document.createElement('div'));
  gitGraphMountFileView(elsewhere, fileOf({ key: 'z' }));
  expect(destroyed(made)).toEqual([0, 0]);
  const fresh = panel(null, false);
  document.body.append(fresh.root);
  gitGraphPlaceFileView(fresh.root, state);
  expect([fresh.root.querySelector('#gg-inline-diff-body'), destroyed(made)]).toEqual([first.slot, [0, 0]]);
  fresh.root.remove();
  gitGraphMountFileView(elsewhere, fileOf({ key: 'y' }));
  expect(destroyed(made)).toEqual([1, 1, 0]);
});

test('a viewer kept out of the panel is destroyed when the panel shows no file, or another one', () => {
  const made = destroyableViewers();
  const file = fileOf();
  const keep = (): GgState => {
    const state = stateOf({ detailsData: single(), openFile: file });
    const old = panel(file, false);
    document.body.append(old.root);
    gitGraphMountFileView(old.slot, file);
    gitGraphKeepFileView(old.root, state);
    return state;
  };
  gitGraphPlaceFileView(document.createElement('div'), keep());
  expect(destroyed(made)).toEqual([1]);
  const other = keep();
  other.openFile = fileOf({ key: 'next' });
  const fresh = panel(null, false);
  document.body.append(fresh.root);
  gitGraphPlaceFileView(fresh.root, other);
  expect(destroyed(made)).toEqual([1, 1, 0]);
  const closed = keep();
  gitGraphCloseOpenFile(project, closed, document.createElement('div'));
  expect(destroyed(made)).toEqual([1, 1, 0, 1]);
});

test('Expand puts a new viewer over the last, and closing the overlay destroys it', () => {
  const made = destroyableViewers();
  const state = stateOf({ detailsData: single(), openFile: fileOf() });
  gitGraphExpandOpenFile(state);
  gitGraphExpandOpenFile(state);
  expect(destroyed(made)).toEqual([1, 0]);
  gitGraphCloseDiffHost();
  expect(destroyed(made)).toEqual([1, 1]);
});
