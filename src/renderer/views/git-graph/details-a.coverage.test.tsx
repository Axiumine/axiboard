// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's details (details.tsx), first part: opening a commit or a comparison, painting the panel (inline or
// docked), bringing it into view, expanding the Uncommitted Changes, closing the record, and the subject and body links.
// Run: npx vitest run src/renderer/views/git-graph/details-a.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  paint: vi.fn(),
  queueAvatar: vi.fn(),
  openContextMenu: vi.fn(),
  openFileIn: vi.fn(() => null),
  placeFileView: vi.fn(),
  api: vi.fn((): Promise<unknown> => Promise.resolve({ ok: true })),
}));
vi.mock('./paint', () => ({
  gitGraphPaint: mocks.paint,
  gitGraphDetailsKey: (state: { detailsData?: { mode?: string; hash?: string; fromHash?: string; toHash?: string } | null }) => {
    const data = state.detailsData;
    return data ? `${data.mode}:${data.hash || ''}:${data.fromHash || ''}:${data.toHash || ''}` : null;
  },
}));
vi.mock('./table-holds', async (original) => ({ ...(await original<object>()), gitGraphAvatarsEnabled: () => false, gitGraphAvatarUrlFor: () => null }));
vi.mock('./avatar-fetch', () => ({ gitGraphQueueAvatarFetch: mocks.queueAvatar }));
vi.mock('./menu-ctx', () => ({ gitGraphOpenContextMenu: mocks.openContextMenu }));
vi.mock('./file-view', () => ({
  gitGraphPlaceFileView: mocks.placeFileView,
  gitGraphOpenFileIn: mocks.openFileIn,
  gitGraphOpenFileWindow: vi.fn(),
  gitGraphExpandOpenFile: vi.fn(),
  gitGraphCloseOpenFile: vi.fn(),
  gitGraphCloseDiffHost: vi.fn(),
  dropKeptFileView: (state: { keptFileView: unknown }) => {
    state.keptFileView = null;
  },
}));
vi.mock('../git-changes/GitChangesView', () => ({ GitChangesEmbedded: () => null }));
vi.mock('./state', async (original) => ({ ...(await original<object>()), gitGraphApi: mocks.api }));

import { branchView } from '../git-changes/branch-view';
import { pageDeps } from './page-deps';
import {
  gitGraphCloseDetails,
  gitGraphDefaultFileView,
  gitGraphIsUncommittedOpen,
  gitGraphLinkifyBody,
  gitGraphLinkifySubject,
  gitGraphMaybeAutoCenterDetails,
  gitGraphOpenComparison,
  gitGraphOpenDetails,
  gitGraphOpenFileDiff,
  gitGraphOpenUncommittedWindow,
  gitGraphPaintDetailsOnly,
  gitGraphRenderDetailsPanel,
  gitGraphToggleUncommittedMaximized,
  gitGraphViewFileAtRevision,
} from './details';
import type { GgProject, GgState } from './types';
import { first } from '../../../../testing/must';
import { callLoosely, rectWith } from '../../../../testing/git-graph/kit';
import { stateWith } from '../../../../testing/git-graph/state-with';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

const original = { ...pageDeps };
const flush = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};
const project: GgProject = { id: 'p1' };
const SHOP = { path: '/work/shop', git: true };
const API = { path: '/work/api', git: true };

const stateOf = (extra: object = {}): GgState =>
  stateWith({
    repositories: [SHOP],
    selectedRepo: SHOP.path,
    selectedRepos: [SHOP.path],
    rows: [],
    detailsRequest: 0,
    columnWidths: {},
    ...extra,
  });
const body = (): HTMLElement => document.body.appendChild(document.createElement('div'));
const commit = { hash: 'h1', subject: 'S', authorEmail: 'a@x.org', parents: [] };

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockClear();
  mocks.api.mockResolvedValue({ ok: true, commit, files: [{ path: 'a.ts' }] });
  Object.assign(pageDeps, {
    gitRepoSelectionOf: (state: { selectedRepos?: string[]; selectedRepo?: string }) => ({ primary: state.selectedRepo, paths: state.selectedRepos ?? [state.selectedRepo] }),
    gitGraphHydrateCodeReviewForDetails: vi.fn(),
    gitGraphIcon: () => '<i></i>',
  });
});
afterEach(() => {
  Object.assign(pageDeps, original);
  document.body.replaceChildren();
});

test('the file layout every record opens in is the global preference, a tree unless it says list', () => {
  expect(gitGraphDefaultFileView(stateOf())).toBe('tree');
  expect(gitGraphDefaultFileView(stateOf({ globalPrefs: { fileViewType: 'list' } }))).toBe('list');
  expect(gitGraphDefaultFileView(stateOf({ globalPrefs: { fileViewType: 'tree' } }))).toBe('tree');
});

test('opening nothing does nothing, and the Uncommitted Changes row opens at once with no read', () => {
  const state = stateOf();
  const host = body();
  gitGraphOpenDetails(project, state, host, null);
  expect(mocks.paint).not.toHaveBeenCalled();
  branchView(project.id, SHOP.path).isShown = true;
  gitGraphOpenDetails(project, state, host, { hash: '#uncommitted', kind: 'uncommitted' });
  expect(state.detailsData).toEqual({ mode: 'single', hash: '#uncommitted', kind: 'uncommitted' });
  // Its row says "Uncommitted Changes": they open on those, whatever they showed before.
  expect(branchView(project.id, SHOP.path).isShown).toBe(false);
  // With no repository read yet there is nothing to go back from.
  const none = stateOf({ repositories: [], selectedRepo: null, selectedRepos: [] });
  gitGraphOpenDetails(project, none, host, { hash: '#uncommitted', kind: 'uncommitted' });
  expect(none.detailsData).toEqual({ mode: 'single', hash: '#uncommitted', kind: 'uncommitted' });
  expect(state.codeReview).toBeNull();
  expect(mocks.api).not.toHaveBeenCalled();
  expect(gitGraphIsUncommittedOpen(state)).toBe(true);
  expect(gitGraphIsUncommittedOpen(stateOf())).toBe(false);
});

test("opening a commit shows it loading, reads it, and keeps its files, asking for the author's avatar", async () => {
  const state = stateOf();
  const host = body();
  gitGraphOpenDetails(project, state, host, { hash: 'h1', kind: 'commit' });
  expect(state.detailsLoading).toBe(true);
  expect(pageDeps.gitGraphHydrateCodeReviewForDetails).toHaveBeenCalledWith(state);
  await flush();
  expect(mocks.api).toHaveBeenCalledWith('getGitGraphCommitDetail', 'p1', SHOP.path, 'h1');
  expect(state.detailsData).toMatchObject({ mode: 'single', hash: 'h1', commit, files: [{ path: 'a.ts' }] });
  expect(mocks.queueAvatar).toHaveBeenCalledWith(expect.objectContaining({ project, state, body: host }), 'a@x.org', SHOP.path);
  mocks.api.mockResolvedValue({ ok: true, commit: { hash: 'h2' } });
  gitGraphOpenDetails(project, state, host, { hash: 'h2' });
  await flush();
  expect(state.detailsData).toMatchObject({ files: [] });
  expect(mocks.queueAvatar).toHaveBeenCalledTimes(1);
});

test('a commit that cannot be read says why, or says it could not be loaded, and an answer that is stale is dropped', async () => {
  const state = stateOf();
  for (const [answer, message] of [
    [{ ok: false, error: 'bad object' }, 'bad object'],
    [{ ok: false }, 'Could not load commit details.'],
    [null, 'Could not load commit details.'],
  ] as const) {
    mocks.api.mockResolvedValue(answer);
    gitGraphOpenDetails(project, state, body(), { hash: 'h1' });
    await flush();
    expect(state.detailsData?.error).toBe(message);
  }
  const gates: ((value: unknown) => void)[] = [];
  mocks.api.mockImplementation(
    () =>
      new Promise((resolve) => {
        gates.push(resolve);
      }),
  );
  gitGraphOpenDetails(project, state, body(), { hash: 'first' });
  gitGraphOpenDetails(project, state, body(), { hash: 'second' });
  for (const release of gates) release({ ok: true, commit, files: [] });
  await flush();
  expect(state.detailsData?.hash).toBe('second');
});

test('a row of one of several repositories is read in its own repository, with the plain hash, and remembers it', async () => {
  const state = stateOf({ repositories: [SHOP, API], selectedRepos: [SHOP.path, API.path] });
  gitGraphOpenDetails(project, state, body(), { hash: `r1:${'a'.repeat(40)}` });
  await flush();
  expect(mocks.api).toHaveBeenCalledWith('getGitGraphCommitDetail', 'p1', API.path, 'a'.repeat(40));
  expect(state.detailsData).toMatchObject({ repoPath: API.path });
});

test('a comparison is read from the older commit to the newer, with the working tree as null on either side', async () => {
  const state = stateOf();
  mocks.api.mockResolvedValue({ ok: true, files: [{ path: 'a.ts' }] });
  gitGraphOpenComparison(project, state, body(), { fromHash: 'aaa', toHash: 'bbb' });
  await flush();
  expect(mocks.api).toHaveBeenLastCalledWith('getGitGraphCompareDetail', 'p1', SHOP.path, 'aaa', 'bbb');
  expect(state.detailsData).toMatchObject({ mode: 'compare', files: [{ path: 'a.ts' }] });
  gitGraphOpenComparison(project, state, body(), { fromHash: 'aaa', toHash: '#uncommitted' });
  await flush();
  expect(mocks.api).toHaveBeenLastCalledWith('getGitGraphCompareDetail', 'p1', SHOP.path, 'aaa', null);
  gitGraphOpenComparison(project, state, body(), { fromHash: '#uncommitted', toHash: 'bbb' });
  await flush();
  expect(mocks.api).toHaveBeenLastCalledWith('getGitGraphCompareDetail', 'p1', SHOP.path, 'bbb', null);
  mocks.api.mockResolvedValue({ ok: true });
  gitGraphOpenComparison(project, state, body(), { fromHash: 'aaa', toHash: 'bbb' });
  await flush();
  expect(state.detailsData).toMatchObject({ files: [] });
});

test('a comparison that cannot be read says why, one that is stale is dropped, and one of another repository remembers it', async () => {
  const state = stateOf({ repositories: [SHOP, API], selectedRepos: [SHOP.path, API.path] });
  for (const [answer, message] of [
    [{ ok: false, error: 'no common ancestor' }, 'no common ancestor'],
    [undefined, 'Could not load comparison.'],
  ] as const) {
    mocks.api.mockResolvedValue(answer);
    gitGraphOpenComparison(project, state, body(), { fromHash: 'aaa', toHash: 'bbb' });
    await flush();
    expect(state.detailsData?.error).toBe(message);
  }
  const gates: ((value: unknown) => void)[] = [];
  mocks.api.mockImplementation(
    () =>
      new Promise((resolve) => {
        gates.push(resolve);
      }),
  );
  gitGraphOpenComparison(project, state, body(), { fromHash: 'aaa', toHash: 'bbb' });
  gitGraphOpenComparison(project, state, body(), { fromHash: `r1:${'a'.repeat(40)}`, toHash: `r1:${'b'.repeat(40)}` });
  for (const release of gates) release({ ok: true, files: [] });
  await flush();
  expect(state.detailsData).toMatchObject({ repoPath: API.path });
});

test('a docked panel is drawn in its host; with no host, or inline, the table is painted again keeping its scroll', () => {
  const host = body();
  const docked = stateOf({ detailsLocation: 'docked', detailsData: null });
  gitGraphPaintDetailsOnly(project, docked, host);
  expect(mocks.paint).toHaveBeenCalledWith(project, docked, host, { preserveScroll: true });
  mocks.paint.mockClear();
  host.innerHTML = '<div id="gg-details-docked"></div>';
  gitGraphPaintDetailsOnly(project, docked, host);
  expect(mocks.paint).not.toHaveBeenCalled();
  expect(first(host, '#gg-details-docked').style.display).toBe('block');
  gitGraphRenderDetailsPanel(project, stateOf({ detailsLocation: 'inline' }), host);
  expect(mocks.paint).toHaveBeenCalledTimes(1);
  gitGraphRenderDetailsPanel(project, docked, document.createElement('div'));
  expect(mocks.paint).toHaveBeenCalledTimes(1);
});

function scrollable(top: { row?: number; panel: number; bottom: number; origin?: number }, opts: { head?: boolean; rowClass?: boolean } = {}) {
  const wrap = body();
  wrap.className = 'gg-table-wrap';
  if (opts.head !== false) {
    const head = wrap.appendChild(document.createElement('div'));
    head.className = 'gg-thead';
    Object.defineProperty(head, 'offsetHeight', { value: 20 });
  }
  const row = wrap.appendChild(document.createElement('div'));
  if (opts.rowClass !== false) row.className = 'gg-row';
  const panel = wrap.appendChild(document.createElement('div'));
  const rect = (t: number, b: number) => () => rectWith({ top: t, bottom: b });
  wrap.getBoundingClientRect = rect(top.origin ?? 0, 0);
  row.getBoundingClientRect = rect(top.row ?? top.panel, 0);
  panel.getBoundingClientRect = rect(top.panel, top.bottom);
  Object.defineProperty(wrap, 'clientHeight', { value: 200, configurable: true });
  return { wrap, panel };
}

test('a record just opened is brought into view once, centred when asked to, else only as far as it takes', () => {
  const state = stateOf({ detailsJustOpened: false });
  const { wrap, panel } = scrollable({ panel: 100, bottom: 160 });
  gitGraphMaybeAutoCenterDetails(state, panel);
  expect(wrap.scrollTop).toBe(0);
  state.detailsJustOpened = true;
  state.detailsLoading = true;
  gitGraphMaybeAutoCenterDetails(state, panel);
  expect(state.detailsJustOpened).toBe(true);
  state.detailsLoading = false;
  gitGraphMaybeAutoCenterDetails(state, panel);
  expect(state.detailsJustOpened).toBe(false);
  expect(wrap.scrollTop).toBe(20);
  const noRoom = scrollable({ panel: 300, bottom: 700 });
  const taller = stateOf({ detailsJustOpened: true });
  gitGraphMaybeAutoCenterDetails(taller, noRoom.panel);
  expect(noRoom.wrap.scrollTop).toBe(280);
});

test('with centring off the table scrolls up to the panel, down to its end, or not at all when it is in view', () => {
  const above = scrollable({ panel: -50, bottom: -20 }, { head: false });
  above.wrap.scrollTop = 100;
  gitGraphMaybeAutoCenterDetails(stateOf({ detailsJustOpened: true, autoCenterDetails: false }), above.panel);
  expect(above.wrap.scrollTop).toBe(50);
  const below = scrollable({ panel: 150, bottom: 400 });
  gitGraphMaybeAutoCenterDetails(stateOf({ detailsJustOpened: true, autoCenterDetails: false }), below.panel);
  expect(below.wrap.scrollTop).toBe(130);
  const inView = scrollable({ panel: 40, bottom: 90 }, { rowClass: false });
  inView.wrap.scrollTop = 0;
  gitGraphMaybeAutoCenterDetails(stateOf({ detailsJustOpened: true, autoCenterDetails: false }), inView.panel);
  expect(inView.wrap.scrollTop).toBe(0);
  const loose = stateOf({ detailsJustOpened: true });
  gitGraphMaybeAutoCenterDetails(loose, document.createElement('div'));
  gitGraphMaybeAutoCenterDetails(stateOf({ detailsJustOpened: true }), null);
});

test('the Uncommitted Changes expand over the History and come back to where the table was scrolled', () => {
  const host = body();
  const wrap = host.appendChild(document.createElement('div'));
  wrap.className = 'gg-table-wrap';
  wrap.scrollTop = 40;
  const state = stateOf({ detailsLocation: 'inline' });
  gitGraphToggleUncommittedMaximized(project, state, host, false);
  expect(mocks.paint).not.toHaveBeenCalled();
  gitGraphToggleUncommittedMaximized(project, state, host);
  expect(state.uncommittedMaximized).toBe(true);
  expect(state.scrollBeforeMax).toBe(40);
  wrap.scrollTop = 0;
  gitGraphToggleUncommittedMaximized(project, state, host);
  expect(state.uncommittedMaximized).toBe(false);
  expect(wrap.scrollTop).toBe(40);
  expect(state.scrollBeforeMax).toBeNull();
});

test('expanding with no table remembers no scroll, and coming back docked draws the panel in its host', () => {
  const host = body();
  const state = stateOf({ detailsLocation: 'docked', uncommittedMaximized: true });
  gitGraphToggleUncommittedMaximized(project, state, host, false);
  expect(state.uncommittedMaximized).toBe(false);
  expect(mocks.paint).toHaveBeenCalled();
  const other = stateOf();
  gitGraphToggleUncommittedMaximized(project, other, host, true);
  expect(other.scrollBeforeMax).toBeNull();
});

test('the Uncommitted Changes move to a window of their own, and close here only when that opened, and the app has the window', async () => {
  const host = body();
  const state = stateOf({ detailsData: { mode: 'single', kind: 'uncommitted', hash: '#uncommitted' } });
  Object.assign(window, { api: {} });
  gitGraphOpenUncommittedWindow(project, state, host, SHOP.path);
  const open = vi.fn(() => Promise.resolve(false));
  Object.assign(window, { api: { openGitChangesWindow: open } });
  gitGraphOpenUncommittedWindow(project, state, host, SHOP.path);
  await flush();
  expect(open).toHaveBeenCalledWith('p1', SHOP.path);
  expect(state.detailsData).not.toBeNull();
  open.mockResolvedValue(true);
  gitGraphOpenUncommittedWindow(project, state, host, SHOP.path);
  await flush();
  expect(state.detailsData).toBeNull();
  open.mockResolvedValue(true);
  const closed = stateOf({ detailsData: { mode: 'single', hash: 'h1' } });
  gitGraphOpenUncommittedWindow(project, closed, host, SHOP.path);
  await flush();
  expect(closed.detailsData).not.toBeNull();
  Reflect.deleteProperty(window, 'api');
});

test('closing the record clears what depends on it, empties a docked host and puts the table back where it was after an expansion', () => {
  const host = body();
  const wrap = host.appendChild(document.createElement('div'));
  wrap.className = 'gg-table-wrap';
  const dock = host.appendChild(document.createElement('div'));
  dock.id = 'gg-details-docked';
  const state = stateOf({ detailsData: { hash: 'h1' }, selectedHash: 'h1', compareHash: 'x', codeReview: {}, lastViewedFilePath: 'a', openFile: {}, uncommittedMaximized: true, scrollBeforeMax: 25 });
  gitGraphCloseDetails(project, state, host);
  expect(state).toMatchObject({ detailsData: null, selectedHash: null, compareHash: null, codeReview: null, lastViewedFilePath: null, openFile: null, uncommittedMaximized: false, scrollBeforeMax: null });
  expect(wrap.scrollTop).toBe(25);
  expect(dock.style.display).toBe('none');
  const plain = stateOf({ detailsData: { hash: 'h1' } });
  gitGraphCloseDetails(project, plain, document.createElement('div'));
  const noScroll = stateOf({ uncommittedMaximized: true, scrollBeforeMax: null });
  gitGraphCloseDetails(project, noScroll, host);
  expect(wrap.scrollTop).toBe(25);
  const noWrap = stateOf({ uncommittedMaximized: true, scrollBeforeMax: 3 });
  gitGraphCloseDetails(project, noWrap, document.createElement('div'));
  expect(noWrap.scrollBeforeMax).toBeNull();
});

test('a file opened from the record goes through the file view, and so does the file at a revision', () => {
  const host = body();
  const state = stateOf();
  gitGraphOpenFileDiff(project, state, host, { repo: SHOP, filePath: 'a.ts' });
  expect(mocks.openFileIn).toHaveBeenLastCalledWith(project, state, host, { repo: SHOP, filePath: 'a.ts', kind: 'diff' });
  gitGraphOpenFileDiff(project, state, host, { repo: SHOP, filePath: 'a.ts', forceWorkingTree: true });
  expect(mocks.openFileIn).toHaveBeenLastCalledWith(project, state, host, { repo: SHOP, filePath: 'a.ts', kind: 'working' });
  gitGraphViewFileAtRevision(project, state, host, { repo: SHOP, file: { path: 'b.ts' } });
  expect(mocks.openFileIn).toHaveBeenLastCalledWith(project, state, host, { repo: SHOP, filePath: 'b.ts', kind: 'revision' });
  gitGraphViewFileAtRevision(project, state, host, { repo: SHOP, file: null });
  expect(mocks.openFileIn).toHaveBeenLastCalledWith(project, state, host, { repo: SHOP, filePath: null, kind: 'revision' });
});

test('a subject is linked at the matches of the Issue Regex only when it is set and valid, and a body is escaped, linked and made markdown on request', () => {
  const issue = { regex: 'PROJ-(\\d+)', url: 'https://issues.example/$1/$2' };
  expect(gitGraphLinkifySubject('Fix PROJ-12 and PROJ-7 now', issue)).toBe(
    'Fix <a class="gg-link" data-gg-kind="link" href="https://issues.example/12/" target="_blank" rel="noopener">PROJ-12</a> and ' + '<a class="gg-link" data-gg-kind="link" href="https://issues.example/7/" target="_blank" rel="noopener">PROJ-7</a> now',
  );
  expect(gitGraphLinkifySubject('Fix PROJ-12', issue).endsWith('</a>')).toBe(true);
  expect(gitGraphLinkifySubject('a <b>', null)).toBe('a &lt;b&gt;');
  expect(gitGraphLinkifySubject('a', { regex: '', url: 'u' })).toBe('a');
  expect(gitGraphLinkifySubject('a', { regex: '(', url: 'u' })).toBe('a');
  expect(gitGraphLinkifySubject('abc', { regex: 'x*', url: 'u' })).toBe('abc');
  expect(callLoosely(gitGraphLinkifySubject, undefined, issue)).toBe('');
  expect(gitGraphLinkifyBody('see https://example.com/x?a=1&b="2" ok\nnext **bold**')).toContain('<br>next **bold**');
  expect(gitGraphLinkifyBody('see https://example.com/x', false)).toContain('<a class="gg-link" data-gg-kind="link" href="https://example.com/x"');
  expect(gitGraphLinkifyBody('**bold**', true)).toContain('<strong>bold</strong>');
});
