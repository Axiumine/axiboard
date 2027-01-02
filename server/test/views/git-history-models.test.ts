// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the History makes of its settings, columns, names, jumps, messages and files, with nothing drawn.
import type { FileChange } from '@axiboard/shared/remote/dto-git';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileListRow, fileRows, filesInOrder, statText } from '../../src/views/git/file-rows';
import { columnsFor, dateText, hashLength, refsText, stashName } from '../../src/views/git/graph-columns';
import { selectionNow } from '../../src/views/git/graph-data';
import { neighbourIn, nextAt } from '../../src/views/git/graph-jumps';
import { graphSettings, repoLook } from '../../src/views/git/graph-settings';
import { messageRuns } from '../../src/views/git/message-text';
import { bulk, refsLabel, sectionsOf, showsRemote, ticked, type Listing } from '../../src/views/git/ref-rows';

const DEFAULTS = graphSettings(undefined);

test("the settings have the desktop's defaults, and take what the preferences say", () => {
  assert.deepEqual(DEFAULTS, { date: true, author: true, commit: true, dateFormat: 'date-time', byCommitDate: false, combine: true, markdown: true, tree: true, compact: true, initialLoad: 300, loadMore: 100, automatic: true, avatars: false, palette: [], fileActions: {} });
  const chosen = graphSettings({
    columnVisibility: { date: false, author: false, commit: false },
    dateFormat: 'iso',
    dateType: 'commit',
    combineLocalAndRemoteBranchLabels: false,
    markdownRendering: false,
    fileViewType: 'list',
    compactFolders: false,
    initialLoad: 9999,
    loadMore: 0,
    loadMoreAutomatically: false,
    fetchAvatars: true,
    graphColours: ['#fff', 3],
    contextMenuActionsVisibility: { commitDetailsViewFile: { openFile: false } },
  });
  assert.deepEqual(chosen, { date: false, author: false, commit: false, dateFormat: 'iso', byCommitDate: true, combine: false, markdown: false, tree: false, compact: false, initialLoad: 5000, loadMore: 100, automatic: false, avatars: true, palette: ['#fff'], fileActions: { openFile: false } });
});

test("a repository's own settings say how its rows look", () => {
  assert.deepEqual(repoLook(undefined, DEFAULTS), { muteMerge: true, muteOthers: false, avatars: false });
  assert.deepEqual(repoLook({ muteMergeCommits: false, muteNonAncestors: true, fetchAvatars: true }, DEFAULTS), { muteMerge: false, muteOthers: true, avatars: true });
  assert.equal(repoLook({ fetchAvatars: null }, graphSettings({ fetchAvatars: true })).avatars, true);
});

test('a narrow screen loses the hash, then the author, then the date', () => {
  assert.deepEqual(columnsFor(111, DEFAULTS, false), { date: 18, author: 15, commit: 9 });
  assert.deepEqual(columnsFor(111, DEFAULTS, true), { date: 18, author: 18, commit: 9 });
  assert.deepEqual(columnsFor(70, DEFAULTS, false), { date: 18, author: 15, commit: 0 });
  assert.deepEqual(columnsFor(55, DEFAULTS, false), { date: 18, author: 0, commit: 0 });
  assert.deepEqual(columnsFor(40, DEFAULTS, false), { date: 0, author: 0, commit: 0 });
  assert.deepEqual(columnsFor(200, graphSettings({ dateFormat: 'relative', columnVisibility: { author: false, commit: false } }), true), { date: 15, author: 0, commit: 0 });
  assert.equal(columnsFor(200, graphSettings({ dateFormat: 'unknown' }), false).date, 18);
  assert.equal(columnsFor(200, graphSettings({ columnVisibility: { date: false } }), false).date, 0);
});

test("the hash's column holds the longest hash whole, as Mercurial's of twelve; the uncommitted changes have none", () => {
  const rows = [
    { kind: 'uncommitted', shortHash: '#uncommitted-changes' },
    { kind: 'commit', shortHash: '3d0c1a2b430b' },
    { kind: 'commit', shortHash: 'a2b71ea' },
  ] as const;
  assert.equal(hashLength(rows), 12);
  assert.equal(columnsFor(140, DEFAULTS, false, hashLength(rows)).commit, 13);
  assert.equal(columnsFor(140, DEFAULTS, false, 7).commit, 9);
});

test('a row says its branches with their remotes, its tags and its stash', () => {
  const refs = {
    heads: ['main', 'dev'],
    remotes: [
      { remote: 'origin', name: 'main' },
      { remote: 'fork', name: 'topic' },
    ],
    tags: ['v1'],
  };
  assert.equal(refsText({ kind: 'commit', refs }, true), '[main|origin] [dev] [fork/topic] <v1>');
  assert.equal(refsText({ kind: 'commit', refs }, false), '[main] [dev] [origin/main] [fork/topic] <v1>');
  assert.equal(refsText({ kind: 'stash', stashIndex: 2 }, true), '(stash@{2})');
  assert.equal(stashName({ stashRef: 'shelf' }), 'shelf');
});

test("the date is the author's, or the commit's when the settings say so", () => {
  const row = { authorDate: '2019-03-04T12:00:00Z', commitDate: '2020-03-04T12:00:00Z' };
  assert.equal(dateText(row, graphSettings({ dateFormat: 'iso-date-only' })), '2019-03-04');
  assert.equal(dateText(row, graphSettings({ dateFormat: 'iso-date-only', dateType: 'commit' })), '2020-03-04');
});

test('a jump goes to the next match and round again', () => {
  const odd = (n: number): boolean => n % 2 === 1;
  const items = [0, 1, 2, 3, 4];
  assert.equal(nextAt(items, 1, 1, odd), 3);
  assert.equal(nextAt(items, 3, 1, odd), 1);
  assert.equal(nextAt(items, 3, -1, odd), 1);
  assert.equal(nextAt(items, 1, -1, odd), 3);
  assert.equal(
    nextAt(items, 0, 1, () => false),
    -1,
  );
  assert.equal(
    nextAt(items, 0, -1, () => false),
    -1,
  );
});

test('up and down a branch stays in its repository, and never opens the uncommitted changes', () => {
  const row = (hash: string, parents: string[], kind: 'commit' | 'uncommitted' = 'commit') => ({
    hash,
    sha: hash,
    folder: '/work/app',
    shortHash: hash,
    parents,
    kind,
    authorName: 'Ann',
    authorEmail: '',
    authorDate: '2026-01-01T00:00:00Z',
    commitDate: '2026-01-01T00:00:00Z',
    subject: hash,
  });
  const near = neighbourIn([row('#uncommitted', ['head'], 'uncommitted'), row('head', ['base']), row('base', [])], '/work/app');
  assert.equal(near('head', false, false), 'base');
  assert.equal(near('base', true, false), 'head');
  assert.equal(near('head', true, false), null);
  assert.equal(near('gone', false, false), null);
});

test("a message's marks are taken, and the rest is as written", () => {
  assert.deepEqual(messageRuns('a **b** *c* ***d*** `e` 2*3*4'), [
    { text: 'a ', mark: 'plain' },
    { text: 'b', mark: 'bold' },
    { text: ' ', mark: 'plain' },
    { text: 'c', mark: 'italic' },
    { text: ' ', mark: 'plain' },
    { text: 'd', mark: 'both' },
    { text: ' ', mark: 'plain' },
    { text: 'e', mark: 'code' },
    { text: ' 2*3*4', mark: 'plain' },
  ]);
});

const file = (path: string, extra: Partial<FileChange> = {}): FileChange => ({ path, oldPath: null, status: 'modified', insertions: 0, deletions: 0, ...extra });

test('the files are a tree of folders or a list, and renamed ones say their old name', () => {
  const files = [file('src/a.ts', { insertions: 2, deletions: 1 }), file('src/b.ts', { oldPath: 'old.ts', status: 'renamed' }), file('z.txt', { oldPath: 'z.txt' })];
  const shape = { tree: true, compact: true, closed: new Set<string>() };
  assert.deepEqual(
    fileRows(files, shape).map((row) => [row.kind, row.depth, row.name]),
    [
      ['folder', 0, 'src'],
      ['file', 1, 'a.ts'],
      ['file', 1, 'old.ts → b.ts'],
      ['file', 0, 'z.txt'],
    ],
  );
  assert.deepEqual(
    fileRows(files, { ...shape, tree: false }).map((row) => row.name),
    ['src/a.ts', 'old.ts → src/b.ts', 'z.txt'],
  );
  assert.equal(fileRows(files, { ...shape, closed: new Set(['src']) }).length, 2);
  assert.deepEqual(
    filesInOrder(files, { ...shape, closed: new Set(['src']) }).map((one) => one.path),
    ['src/a.ts', 'src/b.ts', 'z.txt'],
  );
  assert.equal(statText({ insertions: 2, deletions: 1 }), '+2 −1');
  assert.equal(statText({ insertions: 0, deletions: 0 }), '');
});

test('a review marks what is still to see and what was seen last', () => {
  const [folder, first] = fileRows([file('src/a.ts', { insertions: 1 })], { tree: true, compact: true, closed: new Set() });
  assert.ok(folder && first);
  const marks = { active: true, reviewed: new Set<string>(), last: null };
  assert.deepEqual(fileListRow(folder, marks), { title: '▾ src', detail: '1', indent: 0 });
  assert.deepEqual(fileListRow(first, marks), { title: '• a.ts', detail: '+1', mark: 'M', tone: 'warning', indent: 2 });
  assert.equal(fileListRow(first, { active: true, reviewed: new Set(['src/a.ts']), last: 'src/a.ts' }).detail, '◉ +1');
  assert.equal(fileListRow(first, { ...marks, active: false }).title, 'a.ts');
  const [closed] = fileRows([file('src/a.ts')], { tree: true, compact: true, closed: new Set(['src']) });
  assert.ok(closed);
  assert.equal(fileListRow(closed, marks).title, '▸ src');
});

const listing = (extra: Partial<Listing> = {}): Listing => ({
  slices: [
    {
      folder: '/work/app',
      limit: 300,
      data: {
        hasMore: false,
        commits: [],
        stashes: [],
        uncommitted: null,
        refs: {
          heads: [{ name: 'main', hash: 'a', isHead: true, upstream: null }],
          remotes: [
            { remote: 'origin', name: 'main' },
            { remote: 'fork', name: 'main' },
          ],
          tags: [{ name: 'v1' }],
        },
      },
    },
  ],
  configs: { '/work/app': { perRemoteVisibility: { fork: false } } },
  branchesOf: () => 'all',
  tagsOf: () => 'all',
  ...extra,
});

test('the list holds the branches that show, and the tags', () => {
  const [branches] = sectionsOf(listing(), 'branches', 1);
  assert.deepEqual(branches?.names, ['main', 'origin/main']);
  assert.deepEqual([...branches.selected], ['main', 'origin/main']);
  assert.deepEqual(sectionsOf(listing({ tagsOf: () => [] }), 'tags', 1)[0]?.names, ['v1']);
  assert.deepEqual(sectionsOf(listing({ configs: { '/work/app': { showRemoteBranches: false } } }), 'branches', 1)[0]?.names, ['main']);
  assert.deepEqual(sectionsOf(listing({ configs: {} }), 'branches', -1)[0]?.names, ['origin/main', 'main', 'fork/main']);
  const unread = listing({ slices: [{ folder: '/work/app', limit: 300, data: undefined }] });
  assert.deepEqual(sectionsOf(unread, 'branches', 1)[0]?.names, []);
  assert.deepEqual(sectionsOf(unread, 'tags', 1)[0]?.names, []);
  assert.equal(showsRemote(listing({ configs: {} })), true);
  assert.equal(showsRemote(listing({ configs: { '/work/app': { showRemoteBranches: false } } })), false);
});

test('all, none, invert and one tick make the next selection', () => {
  const sections = sectionsOf(listing({ branchesOf: () => ['main'] }), 'branches', 1);
  assert.deepEqual(bulk(sections, 'branches', 'all'), [{ folder: '/work/app', next: 'all' }]);
  assert.deepEqual(bulk(sections, 'branches', 'none'), [{ folder: '/work/app', next: [] }]);
  assert.deepEqual(bulk(sections, 'branches', 'invert'), [{ folder: '/work/app', next: ['origin/main'] }]);
  const [section] = sections;
  assert.ok(section);
  assert.deepEqual(ticked(section, 'origin/main', true).next, ['main', 'origin/main']);
  assert.deepEqual(ticked(section, 'main', false).next, []);
});

test('the label counts one repository, or all of several', () => {
  assert.equal(refsLabel(listing()), 'All branches');
  assert.equal(refsLabel(listing({ branchesOf: () => ['main'] })), 'Branches: 1 branch');
  const [one] = listing().slices;
  assert.ok(one);
  const two = listing({ slices: [one, { ...one, folder: '/work/lib' }], branchesOf: (folder) => (folder === '/work/lib' ? ['main'] : 'all') });
  assert.equal(refsLabel(two), 'Branches: 3 branches · 2 repos');
  assert.equal(refsLabel(listing({ slices: [] })), 'All branches');
});

test('what holds over a saved selection wins, else the saved names, else every branch', () => {
  assert.equal(selectionNow(new Map(), 'a', undefined), 'all');
  assert.equal(selectionNow(new Map([['a', null]]), 'a', { branchDropdownSelection: 'all' }), 'all');
  assert.deepEqual(selectionNow(new Map(), 'a', { branchDropdownSelection: ['x', 1] }), ['x']);
  assert.deepEqual(selectionNow(new Map([['a', ['y']]]), 'a', { branchDropdownSelection: ['x'] }), ['y']);
});
