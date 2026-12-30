// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's details (details.tsx), second part: the components of the record, with and without a tab around
// them: the panel, the Uncommitted Changes, the commit's header, the links of its subject and body, the files, the open
// file's pane, the file in its window and the expanded file's host.
// Run: npx vitest run src/renderer/views/git-graph/details-b.coverage.test.tsx
import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  paint: vi.fn(),
  openContextMenu: vi.fn(),
  openFileIn: vi.fn(() => null),
  expand: vi.fn(),
  openWindow: vi.fn(),
  closeFile: vi.fn(),
  closeHost: vi.fn(),
  placeFileView: vi.fn(),
  avatars: { value: false },
}));
vi.mock('./paint', () => ({
  gitGraphPaint: mocks.paint,
  gitGraphDetailsKey: (state: { detailsData?: { mode?: string; hash?: string; fromHash?: string; toHash?: string } | null }) => {
    const data = state.detailsData;
    return data ? `${data.mode}:${data.hash || ''}:${data.fromHash || ''}:${data.toHash || ''}` : null;
  },
}));
vi.mock('./table-holds', async (original) => ({ ...(await original<object>()), gitGraphAvatarsEnabled: () => mocks.avatars.value, gitGraphAvatarUrlFor: () => 'https://img.example/a.png' }));
vi.mock('./avatar-fetch', () => ({ gitGraphQueueAvatarFetch: vi.fn() }));
vi.mock('./menu-ctx', () => ({ gitGraphOpenContextMenu: mocks.openContextMenu }));
vi.mock('./file-view', () => ({
  gitGraphPlaceFileView: mocks.placeFileView,
  gitGraphOpenFileIn: mocks.openFileIn,
  gitGraphOpenFileWindow: mocks.openWindow,
  gitGraphExpandOpenFile: mocks.expand,
  gitGraphCloseOpenFile: mocks.closeFile,
  gitGraphCloseDiffHost: mocks.closeHost,
  dropKeptFileView: (state: { keptFileView: unknown }) => {
    state.keptFileView = null;
  },
}));
vi.mock('../git-changes/GitChangesView', async () => {
  const { createElement } = await import('react');
  return { GitChangesEmbedded: ({ repoPath }: { repoPath: string }) => createElement('i', { id: 'embedded', 'data-repo': repoPath }) };
});

import { pageDeps } from './page-deps';
import { GgDetailsBody, GgFileList, GgFileRow, GgFolderRow, GgInlineDetails, GgLinkifiedSubject, GgLoading, GgOpenFilePane, GgSingleCommitHeader, gitGraphDetailsDrawn } from './details';
import { GgDetailsDiffNone, GgDiffHostView, GgFileWindow, gitGraphOpenFileFor } from './details-parts';
import { GgDrawContext } from './root';
import type { GgOpenFile, GgProject, GgState } from './types';
import { first } from '../../../../testing/must';
import { stateWith } from '../../../../testing/git-graph/state-with';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

const original = { ...pageDeps };
const project: GgProject = { id: 'p1' };
const SHOP = { path: '/work/shop', git: true };
const API = { path: '/work/api', git: true };
const COMMIT = {
  hash: 'h1',
  subject: 'Fix PROJ-3',
  body: 'Body https://example.com\nline',
  parents: ['p1', 'p2'],
  authorName: 'Ada',
  authorEmail: 'ada@x.org',
  authorDate: '2026-01-01T10:00:00Z',
  commitDate: '2026-01-01T10:00:00Z',
  committerName: 'Grace',
};

const stateOf = (extra: object = {}): GgState =>
  stateWith({
    repositories: [SHOP],
    selectedRepo: SHOP.path,
    selectedRepos: [SHOP.path],
    rows: [],
    columnWidths: {},
    fileViewType: 'tree',
    ...extra,
  });

/** A file open in a record, with `fields` over an empty one. */
const openFileOf = (fields: object): GgOpenFile => Object.assign({ key: '', kind: '', repoPath: '', path: '', oldPath: null, status: null, fromRev: null, toRev: null, loading: false, result: null, error: null }, fields);

function withTab(state: GgState, ui: React.ReactElement) {
  const host = document.body.appendChild(document.createElement('div'));
  const ctx = { project, state, body: host, draw: 1 };
  return { ...render(<GgDrawContext.Provider value={ctx}>{ui}</GgDrawContext.Provider>), host, state };
}

beforeEach(() => {
  for (const fn of [mocks.paint, mocks.openContextMenu, mocks.openFileIn, mocks.expand, mocks.openWindow, mocks.closeFile, mocks.closeHost, mocks.placeFileView]) fn.mockClear();
  mocks.avatars.value = false;
  Object.assign(pageDeps, {
    gitRepoSelectionOf: (state: { selectedRepos?: string[]; selectedRepo?: string }) => ({ primary: state.selectedRepo, paths: state.selectedRepos ?? [state.selectedRepo] }),
    gitGraphHydrateCodeReviewForDetails: vi.fn(),
    gitGraphIcon: () => '<i></i>',
    gitGraphDetailsView: (state: unknown) => state,
  });
});
afterEach(() => {
  Object.assign(pageDeps, original);
  document.body.replaceChildren();
});

test('the small placeholders say what they say, with a missing message as nothing', () => {
  expect(render(<GgLoading />).container.textContent).toBe('Loading…');
  expect(render(<GgDetailsDiffNone message={null} />).container.textContent).toBe('');
  expect(render(<GgDetailsDiffNone message="No diff" />).container.textContent).toBe('No diff');
  expect(render(<GgDiffHostView onClose={mocks.closeHost} />).container.querySelector('.gg-diff-host-content')).not.toBeNull();
  fireEvent.click(first(render(<GgDiffHostView onClose={mocks.closeHost} />).container, '.gg-details-close'));
  expect(mocks.closeHost).toHaveBeenCalledTimes(1);
});

test('the inline panel is the body of the record in an element of its own', () => {
  const state = stateOf({ detailsData: { mode: 'single', hash: 'h1', commit: COMMIT, files: [] } });
  const view = render(<GgInlineDetails state={state} />);
  expect(view.container.querySelector('#gg-details-inline #gg-details-close')).not.toBeNull();
});

test('a panel with no record is empty, a loading one says so, a failed one says why, and a comparison says from and to', () => {
  expect(render(<GgDetailsBody state={stateOf()} />).container.textContent).toBe('');
  expect(render(<GgDetailsBody state={stateOf({ detailsData: { mode: 'single', hash: 'h1' }, detailsLoading: true })} />).container.textContent).toBe('Loading…');
  expect(render(<GgDetailsBody state={stateOf({ detailsData: { mode: 'single', hash: 'h1', error: 'bad object' } })} />).container.querySelector('.gg-error-state')?.textContent).toBe('bad object');
  const compare = render(<GgDetailsBody state={stateOf({ detailsData: { mode: 'compare', fromHash: 'aaa', toHash: '#uncommitted', files: [{ path: 'a.ts', status: 'modified' }] } })} />);
  expect(compare.container.querySelector('.gg-details-header')?.textContent).toBe('Displaying all changes from aaa to the working tree.');
  expect(compare.container.querySelectorAll('.gg-file-row')).toHaveLength(1);
});

test('a record with files and an open one shows the file list, the commit header and the file under them; the close button needs a tab', () => {
  const state = stateOf({ detailsData: { mode: 'single', hash: 'h1', commit: COMMIT, files: [{ path: 'src/a.ts', status: 'modified', insertions: 2, deletions: 1 }] }, openFile: { path: 'src/a.ts', detailsKey: 'single:h1::', kind: 'diff', status: 'modified' } });
  const bare = render(<GgDetailsBody state={state} />);
  expect(bare.container.querySelector('.gg-details-has-file')).not.toBeNull();
  expect(bare.container.querySelector('.gg-file-row-open')).not.toBeNull();
  fireEvent.click(first(bare.container, '#gg-details-close'));
  expect(mocks.paint).not.toHaveBeenCalled();
  const noFile = stateOf({ detailsData: { mode: 'single', hash: 'h1', commit: COMMIT }, openFile: { path: 'x', detailsKey: 'other' } });
  expect(render(<GgDetailsBody state={noFile} />).container.querySelector('.gg-details-has-file')).toBeNull();
  expect(gitGraphOpenFileFor(noFile)).toBeNull();
  expect(gitGraphOpenFileFor(stateOf({ openFile: null }))).toBeNull();
  const ticked = withTab(state, <GgDetailsBody state={state} />);
  fireEvent.click(first(ticked.container, '#gg-details-close'));
  expect(state.detailsData).toBeNull();
});

test('the Uncommitted Changes record is the Changes of its repository, expands, moves to a window and closes with a tab around it', () => {
  const state = stateOf({ detailsData: { mode: 'single', kind: 'uncommitted', hash: '#uncommitted' } });
  expect(render(<GgDetailsBody state={state} />).container.textContent).toBe('');
  const open = vi.fn(() => Promise.resolve(false));
  Object.assign(window, { api: { openGitChangesWindow: open } });
  const view = withTab(state, <GgDetailsBody state={state} />);
  expect(view.container.querySelector('#embedded')?.getAttribute('data-repo')).toBe(SHOP.path);
  expect(view.container.querySelector('.gg-uncommitted-repo')?.textContent).toBe('shop');
  expect(view.container.querySelector('#gg-uncommitted-max')?.getAttribute('title')).toBe('Expand over the History');
  fireEvent.click(first(view.container, '#gg-uncommitted-max'));
  expect(state.uncommittedMaximized).toBe(true);
  fireEvent.click(first(view.container, '#gg-uncommitted-window'));
  expect(open).toHaveBeenCalledWith('p1', SHOP.path);
  fireEvent.click(first(view.container, '#gg-uncommitted-close'));
  expect(state.detailsData).toBeNull();
  const big = stateOf({ detailsData: { mode: 'single', kind: 'uncommitted', hash: '#uncommitted' }, uncommittedMaximized: true });
  expect(
    withTab(big, <GgDetailsBody state={big} />)
      .container.querySelector('.is-maximized #gg-uncommitted-max')
      ?.getAttribute('title'),
  ).toBe('Back among the commits');
  const noRepo = stateOf({ detailsData: { mode: 'single', kind: 'uncommitted', hash: '#uncommitted' }, repositories: [], selectedRepo: null });
  expect(withTab(noRepo, <GgDetailsBody state={noRepo} />).container.querySelector('#gg-uncommitted')).toBeNull();
  Reflect.deleteProperty(window, 'api');
});

test('the Tree and List buttons switch the layout of the record that is open, and do nothing with no tab around them', () => {
  const state = stateOf({ detailsData: { mode: 'single', hash: 'h1', commit: COMMIT, files: [{ path: 'a/b.ts' }] }, detailsLocation: 'inline' });
  const bare = render(<GgDetailsBody state={state} />);
  fireEvent.click(first(bare.container, '[data-view="list"]'));
  expect(state.fileViewType).toBe('tree');
  const view = withTab(state, <GgDetailsBody state={state} />);
  fireEvent.click(first(view.container, '[data-view="list"]'));
  expect(state.fileViewType).toBe('list');
  expect(mocks.paint).toHaveBeenCalled();
  expect(view.container.querySelector('[data-view="list"]')?.classList.contains('active')).toBe(false);
  state.fileViewType = 'list';
  const again = withTab(state, <GgDetailsBody state={state} />);
  expect(again.container.querySelector('[data-view="list"]')?.classList.contains('active')).toBe(true);
  fireEvent.click(first(again.container, '[data-view="tree"]'));
  expect(state.fileViewType).toBe('tree');
});

test('a comparison with no hashes and a commit with no subject and no body show them as empty', () => {
  const compare = render(<GgDetailsBody state={stateOf({ detailsData: { mode: 'compare' } })} />);
  expect(compare.container.querySelector('.gg-details-header')?.textContent).toBe('Displaying all changes from  to .');
  const bare = render(<GgSingleCommitHeader commit={{ hash: 'h' }} />);
  expect(bare.container.querySelector('.gg-detail-body')?.textContent).toBe('');
});

test('the files are a tree of folders that fold, or a flat list, and with none the panel says so', () => {
  const files = [
    { path: 'src/app/a.ts', status: 'modified', insertions: 3 },
    { path: 'src/app/b.ts', status: 'added', deletions: 2, insertions: 1 },
    { path: 'c.ts', status: 'deleted' },
  ];
  expect(render(<GgFileList files={[]} opts={{}} />).container.textContent).toBe('No files changed.');
  const tree = render(<GgFileList files={files} opts={{ fileViewType: 'tree' }} />);
  expect(tree.container.querySelector('.gg-tree-folder-name')?.textContent).toBe('src/app');
  expect(tree.container.querySelector('.gg-tree-folder-count')?.textContent).toBe('2');
  expect(tree.container.querySelector('.gg-diffstat')?.textContent).toBe('+3');
  const list = render(<GgFileList files={[...files, { path: 'c.ts', status: 'modified' }]} opts={{ fileViewType: 'list', collapsedFolders: new Set() }} />);
  expect(list.container.querySelectorAll('.gg-file-flat-list .gg-file-row')).toHaveLength(4);
  expect([...list.container.querySelectorAll('.gg-diffstat')].map((el) => el.textContent)).toEqual(['+3', '+1 -2']);
  const folded = render(<GgFileList files={files} opts={{ collapsedFolders: new Set(['src/app']) }} />);
  expect(folded.container.querySelectorAll('.gg-file-row')).toHaveLength(1);
});

test('a folder row folds and opens its folder, and does nothing with no tab around it', () => {
  const row = { kind: 'folder', key: 'src', name: 'src', depth: 1, count: 0, collapsed: true };
  const bare = render(<GgFolderRow row={row} />);
  fireEvent.click(first(bare.container, '.gg-tree-folder'));
  expect(bare.container.querySelector('.gg-tree-folder-count')).toBeNull();
  const state = stateOf({ detailsLocation: 'inline' });
  const view = withTab(state, <GgFolderRow row={row} />);
  fireEvent.click(first(view.container, '.gg-tree-folder'));
  expect(state.collapsedFolders.has('src')).toBe(true);
  fireEvent.click(first(view.container, '.gg-tree-folder'));
  expect(state.collapsedFolders.has('src')).toBe(false);
});

test('a file row shows its letter, its name, the eye on the one last viewed and what still needs review; a click opens it and a right click opens its menu', () => {
  const file = { path: 'a.ts', status: 'modified' };
  const row = (opts: object) => render(<GgFileRow file={file} opts={opts} />);
  expect(row({}).container.querySelector('.gg-file-name')?.textContent).toBe('a.ts');
  expect(row({ name: 'shown' }).container.querySelector('.gg-file-name')?.textContent).toBe('shown');
  expect(row({ lastViewedFilePath: 'a.ts' }).container.querySelector('.gg-file-eye')).not.toBeNull();
  expect(row({ lastViewedFilePath: 'b.ts' }).container.querySelector('.gg-file-eye')).toBeNull();
  const unreviewed = row({ codeReview: { reviewedPaths: new Set() }, openFilePath: 'a.ts' });
  expect(unreviewed.container.querySelector('.gg-file-unreviewed.gg-file-row-open')).not.toBeNull();
  expect(row({ codeReview: { reviewedPaths: new Set(['a.ts']) } }).container.querySelector('.gg-file-unreviewed')).toBeNull();
  const bare = row({});
  fireEvent.click(first(bare.container, '.gg-file-row'));
  fireEvent.contextMenu(first(bare.container, '.gg-file-row'));
  expect(mocks.openFileIn).not.toHaveBeenCalled();
  const state = stateOf();
  const view = withTab(state, <GgFileRow file={file} />);
  fireEvent.click(first(view.container, '.gg-file-row'));
  expect(mocks.openFileIn).toHaveBeenCalledWith(project, state, view.host, { repo: SHOP, filePath: 'a.ts', kind: 'diff' });
  fireEvent.contextMenu(first(view.container, '.gg-file-row'), { clientX: 3, clientY: 4 });
  expect(mocks.openContextMenu).toHaveBeenCalledWith(expect.objectContaining({ project, state, body: view.host }), expect.any(HTMLElement), { x: 3, y: 4 });
});

test('the file open under the commit has its letter, name, the note of how it was opened and its three buttons, which need a tab', () => {
  const file = { path: 'b.ts', oldPath: 'a.ts', status: 'renamed', kind: 'revision', detailsKey: 'k' };
  const bare = render(<GgOpenFilePane file={openFileOf(file)} />);
  expect(bare.container.querySelector('.gg-details-diff-path')?.textContent).toBe('a.ts → b.ts');
  expect(bare.container.querySelector('.gg-details-diff-note')?.textContent).toBe('At this revision');
  for (const id of ['expand', 'window', 'close']) fireEvent.click(first(bare.container, `#gg-file-${id}`));
  expect(mocks.expand).not.toHaveBeenCalled();
  const state = stateOf();
  const view = withTab(state, <GgOpenFilePane file={openFileOf({ path: 'c.ts', kind: 'working' })} />);
  expect(view.container.querySelector('.gg-details-diff-note')?.textContent).toBe('With the working file');
  expect(view.container.querySelector('.gg-file-status')).toBeNull();
  for (const id of ['expand', 'window', 'close']) fireEvent.click(first(view.container, `#gg-file-${id}`));
  expect(mocks.expand).toHaveBeenCalledWith(state);
  expect(mocks.openWindow).toHaveBeenCalledWith(project, state);
  expect(mocks.closeFile).toHaveBeenCalledWith(project, state, view.host);
  const plain = render(<GgOpenFilePane file={openFileOf({ path: 'd.ts', oldPath: 'd.ts', kind: 'diff', status: 'added' })} />);
  expect(plain.container.querySelector('.gg-details-diff-note')).toBeNull();
  expect(plain.container.querySelector('.gg-details-diff-path')?.textContent).toBe('d.ts');
});

test('a file in a window of its own has its commit, subject, letter, name and note as given', () => {
  const full = render(<GgFileWindow file={openFileOf({ path: 'b.ts', oldPath: 'a.ts', status: 'modified', kind: 'working', detailsKey: 'k' })} spec={{ label: 'abc1234', subject: 'Fix it' }} />);
  expect(full.container.querySelector('.gg-file-window-commit')?.textContent).toBe('abc1234');
  expect(full.container.querySelector('.gg-file-window-subject')?.getAttribute('title')).toBe('Fix it');
  expect(full.container.querySelector('.gg-details-diff-path')?.textContent).toBe('a.ts → b.ts');
  expect(full.container.querySelector('.gg-details-diff-note')?.textContent).toBe('With the working file');
  const bare = render(<GgFileWindow file={openFileOf({ path: 'c.ts', oldPath: 'c.ts', detailsKey: 'k' })} spec={{}} />);
  expect(bare.container.querySelector('.gg-file-window-commit')).toBeNull();
  expect(bare.container.querySelector('.gg-file-window-subject')).toBeNull();
  expect(bare.container.querySelector('.gg-file-status')).toBeNull();
  expect(bare.container.querySelector('.gg-details-diff-note')).toBeNull();
});

test('after the details are drawn the open file goes back in its slot, and a record with no file lets go of the kept viewer', () => {
  const host = document.createElement('div');
  const none = stateOf({ keptFileView: {} });
  gitGraphDetailsDrawn(project, none, host, host);
  expect(none.keptFileView).toBeNull();
  const open = stateOf({ detailsData: { mode: 'single', hash: 'h1' }, openFile: { path: 'a.ts', detailsKey: 'single:h1::' } });
  gitGraphDetailsDrawn(project, open, host, host);
  expect(mocks.placeFileView).toHaveBeenCalledWith(host, open);
});

test('the commit header shows the working tree changes for no commit, and a root commit as having no parents', () => {
  expect(render(<GgSingleCommitHeader commit={null} />).container.textContent).toBe('Working tree changes');
  expect(render(<GgSingleCommitHeader commit={COMMIT} kind="uncommitted" />).container.textContent).toBe('Working tree changes');
  const root = render(<GgSingleCommitHeader commit={{ hash: 'h', subject: 'S' }} />);
  expect(root.container.textContent).toContain('none (root commit)');
});

test('the commit header shows the subject with its issue link, the parents as links, the dates, the signature, the avatar and the linked body', () => {
  mocks.avatars.value = true;
  const state = stateOf({
    repoConfig: { showSignatureStatus: true, issueLinking: { regex: 'PROJ-(\\d+)', url: 'https://issues.example/$1' } },
    markdownRendering: false,
  });
  const header = render(<GgSingleCommitHeader commit={{ ...COMMIT, commitDate: '2026-01-02T10:00:00Z', signature: { status: 'G' } }} state={state} />);
  expect(header.container.querySelector('a[href="https://issues.example/3"]')?.textContent).toBe('PROJ-3');
  expect([...header.container.querySelectorAll('[data-gg-hash]')].map((a) => a.textContent)).toEqual(['p1', 'p2']);
  expect(header.container.querySelector('.gg-detail-secondary')?.textContent).toContain('committed');
  expect(header.container.querySelector('img.gg-avatar')?.getAttribute('src')).toBe('https://img.example/a.png');
  expect(header.container.querySelector('.gg-detail-body a')?.getAttribute('href')).toBe('https://example.com');
  const same = render(<GgSingleCommitHeader commit={COMMIT} />);
  expect(same.container.querySelector('.gg-detail-secondary')).toBeNull();
  expect(same.container.querySelector('.gg-avatar')).toBeNull();
});

test("a parent opens its row when it is loaded, in the repository of the record, and a link's right click opens its menu; none does anything with no tab", () => {
  const state = stateOf({
    repositories: [SHOP, API],
    selectedRepos: [SHOP.path, API.path],
    detailsData: { mode: 'single', hash: `r1:${'a'.repeat(40)}` },
    rows: [{ hash: 'r1:p1' }],
  });
  const view = withTab(state, <GgSingleCommitHeader commit={COMMIT} state={state} />);
  const links = view.container.querySelectorAll<HTMLElement>('[data-gg-hash]');
  fireEvent.click(links.item(0));
  expect(state.selectedHash).toBe('r1:p1');
  fireEvent.click(links.item(1));
  expect(state.selectedHash).toBe('r1:p1');
  fireEvent.contextMenu(links.item(0), { clientX: 1, clientY: 2 });
  expect(mocks.openContextMenu).toHaveBeenCalledWith(expect.objectContaining({ project, state, body: view.host }), links.item(0), { x: 1, y: 2 });
  const single = stateOf({ detailsData: { mode: 'compare', fromHash: 'h0' }, rows: [{ hash: 'p1' }] });
  const second = withTab(single, <GgSingleCommitHeader commit={COMMIT} state={single} />);
  fireEvent.click(first(second.container, '[data-gg-hash="p1"]'));
  expect(single.selectedHash).toBe('p1');
  const bare = render(<GgSingleCommitHeader commit={COMMIT} />);
  fireEvent.click(first(bare.container, '[data-gg-hash="p1"]'));
  fireEvent.contextMenu(first(bare.container, '[data-gg-hash="p1"]'));
  fireEvent.contextMenu(first(bare.container, '.gg-detail-body a'));
});

test('the right click on a link of the body opens its menu, and on the rest of the body does nothing', () => {
  const state = stateOf();
  const view = withTab(state, <GgSingleCommitHeader commit={COMMIT} state={state} />);
  const link = first(view.container, '.gg-detail-body a');
  fireEvent.contextMenu(link, { clientX: 5, clientY: 6 });
  expect(mocks.openContextMenu).toHaveBeenCalledWith(expect.objectContaining({ project, state, body: view.host }), link, { x: 5, y: 6 });
  mocks.openContextMenu.mockClear();
  const prevented = fireEvent.contextMenu(first(view.container, '.gg-detail-body'));
  expect(prevented).toBe(true);
  expect(mocks.openContextMenu).not.toHaveBeenCalled();
});

test('the subject is plain text with no Issue Regex or one that is not valid, and keeps its text around the links, with the groups the URL names that the match lacks left empty', () => {
  const plain = render(<GgLinkifiedSubject subject="Fix PROJ-3" />);
  expect(plain.container.textContent).toBe('Fix PROJ-3');
  expect(render(<GgLinkifiedSubject subject="x" issueLinking={{ regex: '(', url: 'u' }} />).container.textContent).toBe('x');
  const noSubject = { subject: '', issueLinking: { regex: 'a', url: 'u' } };
  Reflect.set(noSubject, 'subject', undefined);
  expect(render(<GgLinkifiedSubject {...noSubject} />).container.textContent).toBe('');
  const linked = render(<GgLinkifiedSubject subject="a #1 b" issueLinking={{ regex: '#(\\d)|(z)', url: 'https://i/$1/$2' }} />);
  expect(linked.container.querySelector('a')?.getAttribute('href')).toBe('https://i/1/');
  expect(linked.container.textContent).toBe('a #1 b');
  const skip = render(<GgLinkifiedSubject subject="abc" issueLinking={{ regex: 'x*', url: 'u' }} />);
  expect(skip.container.textContent).toBe('abc');
  const ctx = withTab(stateOf(), <GgLinkifiedSubject subject="PROJ-1" issueLinking={{ regex: 'PROJ-1', url: 'u' }} />);
  fireEvent.contextMenu(first(ctx.container, 'a'), { clientX: 1, clientY: 1 });
  expect(mocks.openContextMenu).toHaveBeenCalled();
  mocks.openContextMenu.mockClear();
  fireEvent.contextMenu(first(render(<GgLinkifiedSubject subject="PROJ-1" issueLinking={{ regex: 'PROJ-1', url: 'u' }} />).container, 'a'));
  expect(mocks.openContextMenu).not.toHaveBeenCalled();
});
