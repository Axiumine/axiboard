// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// tab.tsx, the parts that need no page: the call of the preload, the view of a repository and of several,
// the menus' items, the prompt of several repositories, the files as rows, the remote kept per repository.
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  PR_FILE_VIEW_KEY,
  picons,
  prApi,
  prAttr,
  prFileRows,
  prFileView,
  prFilesKey,
  prItemSelector,
  prItemSelectorFor,
  prMergeRepoViews,
  prMultiEntries,
  prMultiPromptText,
  prMultiViewKey,
  prNeedsTextDiff,
  prPlural,
  prRelative,
  prRemotesMenuItems,
  prRemotesKey,
  prRepoData,
  prRepoIndex,
  prRepoLabel,
  prRowMenuItems,
  prSaveRemote,
  prSavedRemote,
  prSearchOf,
  prSelectedRepo,
  prShownRepos,
  prShownView,
  prSummaryText,
  prTabState,
  prTitleEditOf,
  prViewKey,
  prIsShown,
  prRemoteOpts,
  prEmptyPage,
  setPrFileView,
} from './tab';
import type { Pr, PrEntry, PrRepoData, PrTabState, Project } from './tab';
import type { RowMenuItem } from './list-helpers';
import { pageDeps, pageHas } from './page-deps';
import type { PrPageDeps } from './page-deps';
import { pr } from '../../../../testing/pull-requests-tab-coverage-kit';
import { unchecked } from '../../../../testing/stand-in';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  pageHas.changeTree = true;
  delete unchecked<{ api?: unknown }>(window).api;
});

const entry = (path: string, data: PrRepoData, name = path.split('/').at(-1) ?? path): PrEntry => ({
  repo: { path },
  path,
  index: 0,
  data,
  tag: { name, color: '', title: path },
});
const withOpen = (items: Pr[], extra: Partial<PrRepoData> = {}): PrRepoData => ({
  ...prRepoData(),
  open: { repo: { nameWithOwner: 'acme/widgets', url: 'https://github.com/acme/widgets' }, items, totalCount: items.length, truncated: false },
  ...extra,
});
const stateOf = (repos: { path: string; git?: boolean; label?: string; colorKey?: string }[], extra: Partial<PrTabState> = {}): PrTabState => ({
  // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_insecure_random_generator -- a unique id for a test, not a secret
  ...prTabState(`pure-${Math.random()}`),
  repositories: repos,
  ...extra,
});

describe('the preload call', () => {
  test('a missing api, a missing method and a window-less page each answer with an error that names the cause', async () => {
    expect(await prApi('getPullRequests')).toEqual({ error: 'This version of Axiboard cannot do that.' });
    unchecked<{ api: Record<string, unknown> }>(window).api = { other: vi.fn() };
    expect(await prApi('getPullRequests')).toEqual({ error: 'This version of Axiboard cannot do that.' });
    vi.stubGlobal('window', undefined);
    expect(await prApi('getPullRequests')).toEqual({ error: 'This version of Axiboard cannot do that.' });
  });

  test('an answer comes back whole; nothing, a thrown error and a thrown value without a message are errors', async () => {
    const call = vi.fn((x: string) => Promise.resolve({ ok: true, x }));
    unchecked<{ api: Record<string, unknown> }>(window).api = {
      call,
      none: () => Promise.resolve(null),
      boom: () => Promise.reject(new Error('gh broke')),
      odd: () => ({
        then: (_ok: unknown, fail: (reason: unknown) => void) => {
          fail(null);
        },
      }),
    };
    expect(await prApi('call', 'a')).toEqual({ ok: true, x: 'a' });
    expect(await prApi('none')).toEqual({ error: 'No answer from Axiboard.' });
    expect(await prApi('boom')).toEqual({ error: 'gh broke' });
    expect(await prApi('odd')).toEqual({ error: 'null' });
  });
});

describe('small texts', () => {
  test('an attribute value is escaped; nothing is an empty string', () => {
    expect(prAttr('a"b\'c<d>&')).toBe('a&quot;b&#39;c&lt;d&gt;&amp;');
    expect(prAttr(null)).toBe('');
    expect(prAttr(undefined)).toBe('');
    expect(prPlural(1, 'draft')).toBe('1 draft');
    expect(prPlural(2, 'draft')).toBe('2 drafts');
  });

  test("the icons are the page's, or none when it has none", () => {
    vi.spyOn(pageDeps, 'PICONS').mockImplementation(unchecked<PrPageDeps['PICONS']>(() => undefined));
    expect(picons()).toEqual({});
    const remotes = [
      { name: 'origin', slug: 'a/b' },
      { name: 'fork', slug: 'c/d' },
    ];
    const items = prRemotesMenuItems([entry('/work/a', { ...prRepoData(), remotes })], () => undefined);
    expect(items.map((item) => item.icon)).toEqual([undefined, '', '']);
  });

  test("a relative time is the page's, and the title being edited is the draft of its row", () => {
    expect(prRelative('', new Date())).toBe('');
    expect(prRelative('2026-01-10T00:00:00Z', new Date('2026-01-10T01:00:00Z'))).toContain('1 hour');
    const data = prRepoData();
    expect(prTitleEditOf(data, { number: 7, title: 'T' })).toBeNull();
    data.titleEdit = { number: 7, busy: true, error: 'bad' };
    expect(prTitleEditOf(data, { number: 8, title: 'T' })).toBeNull();
    data.drafts.set('title:7', 'draft text');
    expect(prTitleEditOf(data, { number: 7, title: 'T' })).toEqual({ text: 'draft text', busy: true, error: 'bad' });
  });

  test('the files key tells a pull request by its head; the remote is the one chosen or none', () => {
    expect(prFilesKey({ number: 7, headOid: 'abc' })).toBe('7@abc');
    expect(prFilesKey({ number: 7 })).toBe('7@');
    expect(prRemoteOpts({ remote: 'fork' }, { a: 1 })).toEqual({ remote: 'fork', a: 1 });
    expect(prRemoteOpts({ remote: null })).toEqual({});
    expect(prEmptyPage('CLOSED').key).toBe('CLOSED');
  });
});

describe('the search of the tab', () => {
  test('the search is parsed once per text, and a state without one is an empty search', () => {
    const first = prSearchOf({ search: 'widget fix' });
    expect(first.terms).toHaveLength(2);
    expect(prSearchOf({ search: 'widget fix' })).toBe(first);
    expect(prSearchOf(null).terms).toEqual([]);
    expect(prSearchOf(undefined).raw).toBe('');
  });

  test('a view without a state shows the default filter; one without pages or texts still answers', () => {
    const open = [pr(7), pr(6, { isDraft: true }), pr(5, { state: 'CLOSED' })];
    const bare = unchecked<Parameters<typeof prShownView>[0]>({ open: null, page: undefined });
    expect(prShownView(bare, null).items).toEqual([]);
    const view = prShownView(withOpen(open), undefined);
    expect(view.items.map((item) => item.number)).toEqual([6, 7]);
    expect(view.narrowed).toBe(false);
    expect(view.where).toBeNull();
  });

  test('People narrows the candidates; the search then reads the texts known, counts the unread and skips the failed', () => {
    const open = [pr(7, { title: 'Add widgets' }), pr(6, { title: 'Other', author: 'dev-two' }), pr(5, { title: 'Widget docs' }), pr(4, { title: 'Nope' })];
    const texts = { map: new Map([[5, { updatedAt: '2026-01-20T00:00:00Z', body: 'about widgets', comments: [], files: [], truncated: false }]]), failed: new Set([4]) };
    const data = { ...withOpen(open), texts: { ...prRepoData().texts, ...texts } };
    const view = prShownView(data, { filter: ['open'], people: ['dev-one'], search: 'widget' });
    expect(view.items.map((item) => item.number)).toEqual([5, 7]);
    expect(view.candidates.map((item) => item.number)).toEqual([4, 5, 7]);
    expect(view.read).toBe(1);
    expect(view.unread).toBe(1);
    expect(view.narrowed).toBe(true);
    expect(prViewKey(view)).toBe('5:description,7:');
    const noTexts = prShownView(withOpen(open), { search: 'widget' });
    expect(noTexts.items.map((item) => item.number)).toEqual([5, 7]);
    expect(noTexts.unread).toBe(4);
    expect(prViewKey({ ...noTexts, where: null })).toBe('5:,7:');
  });
});

describe("the row's menu", () => {
  test('an open pull request offers draft, base and close, each calling its action; without actions they do nothing', () => {
    const calls: string[] = [];
    const repo = { canWrite: true };
    const labelOf = (item: RowMenuItem): string | undefined => ('label' in item ? item.label : undefined);
    const click = (item: RowMenuItem): void => {
      if ('onClick' in item) item.onClick();
    };
    const items = prRowMenuItems(pr(7), repo, { draft: () => calls.push('draft'), base: () => calls.push('base'), close: () => calls.push('close') });
    expect(items.map(labelOf)).toEqual(['Convert to draft…', 'Change base…', undefined, 'Close pull request…']);
    items.forEach(click);
    expect(calls).toEqual(['draft', 'base', 'close']);
    expect(() => prRowMenuItems(pr(7), repo).forEach(click)).not.toThrow();
  });
});

describe('the files as rows', () => {
  const files = [{ path: 'src/a.ts' }, { path: 'src/b.ts' }, { path: 'README.md' }];

  test('a tree has its folders (with the count), a closed folder keeps its row only', () => {
    const rows = prFileRows(files, 'tree');
    expect(rows.map((row) => `${row.kind}:${row.depth}`)).toEqual(['folder:0', 'file:1', 'file:1', 'file:0']);
    expect(rows.at(0)).toMatchObject({ kind: 'folder', name: 'src', count: 2, collapsed: false });
    const closed = prFileRows(files, 'tree', new Set(['src']));
    expect(closed.map((row) => row.kind)).toEqual(['folder', 'file']);
    expect(closed.at(0)).toMatchObject({ collapsed: true });
  });

  test('a list, or a page without the tree helpers, has the files in order, each with its index', () => {
    expect(prFileRows(files, 'list').map((row) => (row.kind === 'file' ? row.file.index : -1))).toEqual([0, 1, 2]);
    pageHas.changeTree = false;
    expect(prFileRows(files, 'tree').every((row) => row.kind === 'file' && row.depth === 0)).toBe(true);
    expect(prFileRows(null)).toEqual([]);
    expect(prFileRows(undefined, 'list')).toEqual([]);
  });

  test('the view chosen is kept, tree at first, and a refusing storage changes nothing', () => {
    expect(prFileView()).toBe('tree');
    setPrFileView('list');
    expect(localStorage.getItem(PR_FILE_VIEW_KEY)).toBe('list');
    expect(prFileView()).toBe('list');
    setPrFileView(undefined);
    expect(prFileView()).toBe('tree');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => setPrFileView('list')).not.toThrow();
    expect(prFileView()).toBe('tree');
  });

  test('a file needs its diff read unless GitHub gave a patch, called it too large, or only renamed it', () => {
    expect(prNeedsTextDiff({ path: 'a', patch: '@@' })).toBe(false);
    expect(prNeedsTextDiff({ path: 'a', tooLarge: true })).toBe(false);
    expect(prNeedsTextDiff({ path: 'a', status: 'renamed' })).toBe(false);
    expect(prNeedsTextDiff({ path: 'a', status: 'renamed', insertions: 1 })).toBe(true);
    expect(prNeedsTextDiff({ path: 'a', status: 'renamed', deletions: 2 })).toBe(true);
    expect(prNeedsTextDiff({ path: 'a', status: 'modified' })).toBe(true);
  });
});

describe('the remote kept per repository', () => {
  test('a remote saved is read back; another path or a broken store has none', () => {
    expect(prRemotesKey('p1')).toBe('pullRequests.remotes.p1');
    expect(prSavedRemote('p1', '/a')).toBeNull();
    prSaveRemote('p1', '/a', 'fork');
    prSaveRemote('p1', '/b', 'origin');
    expect(prSavedRemote('p1', '/a')).toBe('fork');
    expect(prSavedRemote('p1', '/b')).toBe('origin');
    expect(prSavedRemote('p1', '/c')).toBeNull();
    localStorage.setItem(prRemotesKey('p2'), '{bad');
    expect(prSavedRemote('p2', '/a')).toBeNull();
    expect(() => prSaveRemote('p2', '/a', 'fork')).not.toThrow();
    localStorage.setItem(prRemotesKey('p3'), JSON.stringify({ '/a': 7 }));
    expect(prSavedRemote('p3', '/a')).toBeNull();
  });
});

describe('the repositories shown', () => {
  test('the primary when none is selected, the git ones among several, one without a name still counts', () => {
    expect(prShownRepos(stateOf([]))).toEqual([]);
    expect(prShownRepos({ ...stateOf([]), repositories: null })).toEqual([]);
    expect(prShownRepos(stateOf([{ path: '' }]))).toEqual([{ path: '' }]);
    const one = stateOf([{ path: '/a' }, { path: '/b' }], { selectedRepo: '/b', selectedRepos: ['/b'] });
    expect(prShownRepos(one).map((repo) => repo.path)).toEqual(['/b']);
    const two = stateOf([{ path: '/a' }, { path: '/b', git: false }, { path: '/c' }], { selectedRepo: '/a', selectedRepos: ['/a', '/b', '/c'] });
    expect(prShownRepos(two).map((repo) => repo.path)).toEqual(['/a', '/c']);
    const none = stateOf(
      [
        { path: '/a', git: false },
        { path: '/b', git: false },
      ],
      { selectedRepo: '/a', selectedRepos: ['/a', '/b'] },
    );
    expect(prShownRepos(none).map((repo) => repo.path)).toEqual(['/a']);
  });

  test('the selected repository is the one named, else the first; a state without any has none', () => {
    const state = stateOf([{ path: '/a' }, { path: '/b' }], { selectedRepo: '/b' });
    expect(prSelectedRepo(state)?.path).toBe('/b');
    expect(prSelectedRepo({ ...state, selectedRepo: '/zzz' })?.path).toBe('/a');
    expect(prSelectedRepo({ ...state, repositories: null })).toBeNull();
    expect(prIsShown(state, '/b')).toBe(true);
    expect(prIsShown(state, '/a')).toBe(false);
    expect(prRepoIndex(state, '/b')).toBe(1);
    expect(prRepoIndex({ ...state, repositories: null }, '/b')).toBe(-1);
    expect(prRepoLabel({ path: '/work/x', label: 'Named' })).toBe('Named');
    expect(prRepoLabel({ path: '/work/x' })).toBe('x');
  });

  test('a row is found by its number, with its repository when several are shown', () => {
    expect(prItemSelector(null, 7)).toBe('.pr-item[data-pr="7"]');
    expect(prItemSelector(undefined, 7)).toBe('.pr-item[data-pr="7"]');
    expect(prItemSelector(1, 7)).toBe('.pr-item[data-repo="1"][data-pr="7"]');
    const alone = stateOf([{ path: '/a' }, { path: '/b' }], { selectedRepo: '/b', selectedRepos: ['/b'] });
    expect(prItemSelectorFor(alone, '/b', 7)).toBe('.pr-item[data-pr="7"]');
    const both = stateOf([{ path: '/a' }, { path: '/b' }], { selectedRepo: '/a', selectedRepos: ['/a', '/b'] });
    expect(prItemSelectorFor(both, '/b', 7)).toBe('.pr-item[data-repo="1"][data-pr="7"]');
  });

  test('the entries name each repository in its color, the color key first', () => {
    const project: Project = { id: 'pure', root: '/a', folders: [{ path: '/a' }, { path: '/b' }] };
    const state = stateOf([{ path: '/a' }, { path: '/b', colorKey: '/a', label: 'Bee' }, { path: '/c' }], { selectedRepo: '/a', selectedRepos: ['/a', '/b', '/c'] });
    const entries = prMultiEntries(project, state);
    expect(entries.map((item) => [item.path, item.index, item.tag.name, item.tag.title])).toEqual([
      ['/a', 0, 'a', '/a'],
      ['/b', 1, 'Bee', '/b'],
      ['/c', 2, 'c', '/c'],
    ]);
    expect(entries.at(1)?.tag.color).toBe(entries.at(0)?.tag.color);
    expect(entries.at(0)?.tag.color).not.toBe('');
  });
});

describe('the summary', () => {
  test('open and draft counts, the reading line, or nothing', () => {
    expect(prSummaryText(withOpen([pr(7), pr(6, { isDraft: true })]))).toBe('acme/widgets · 1 open, 1 draft');
    expect(prSummaryText(withOpen([pr(7), pr(6, { isDraft: true }), pr(5, { isDraft: true })]))).toBe('acme/widgets · 1 open, 2 drafts');
    expect(prSummaryText(withOpen([pr(7)]))).toBe('acme/widgets · 1 open');
    const unnamed = { ...withOpen([pr(7)]) };
    unnamed.open = { repo: {}, items: unchecked<Pr[]>(undefined), totalCount: 0, truncated: false };
    expect(prSummaryText(unnamed)).toBe(' · 0 open');
    expect(prSummaryText({ ...prRepoData(), loading: true })).toBe('Reading pull requests…');
    expect(prSummaryText(prRepoData())).toBe('');
  });
});

describe('the list of several repositories', () => {
  const stateWith = (filter: string[], extra: Partial<PrTabState> = {}): PrTabState => stateOf([{ path: '/a' }, { path: '/b' }], { filter, ...extra });

  test("open ones come newest first, then the tabs' order, then the number; a repository without its list has none", () => {
    const a = withOpen([pr(7, { createdAt: '2026-01-10T00:00:00Z' }), pr(3, { createdAt: null })]);
    const b = withOpen([pr(9, { createdAt: '2026-01-10T00:00:00Z' }), pr(8, { createdAt: '2026-01-10T00:00:00Z' })]);
    const merged = prMergeRepoViews([entry('/a', a), entry('/b', b), entry('/c', prRepoData())], stateWith(['open']));
    expect(merged.rows.map((row) => `${row.entry.path}#${row.pr.number}`)).toEqual(['/a#7', '/b#9', '/b#8', '/a#3']);
    expect(merged.views.get('/c')).toBeNull();
    expect(merged.hasMore).toBe(false);
    expect(merged.read).toBe(0);
    expect(merged.narrowed).toBe(false);
  });

  test('closed ones wait for a page not read yet, unless that page failed or the repository had an error', () => {
    const closed = (n: number, at: string): Pr => pr(n, { state: 'CLOSED', createdAt: at });
    const loaded = withOpen([], { page: { ...prEmptyPage('CLOSED'), loaded: true, hasNextPage: true, items: [closed(5, '2026-01-05T00:00:00Z')] } });
    const failedPage = withOpen([], { page: { ...prEmptyPage('CLOSED'), error: 'no page', items: [] } });
    const fresh = withOpen([], { page: prEmptyPage('CLOSED') });
    const unread = { ...prRepoData(), error: 'gh broke' };
    const state = stateWith(['closed']);
    const merged = prMergeRepoViews([entry('/a', loaded), entry('/b', failedPage)], state);
    expect(merged.lists.map((list) => [list.key, list.hasMore])).toEqual([
      ['/a', true],
      ['/b', false],
    ]);
    expect(merged.rows.map((row) => row.pr.number)).toEqual([5]);
    expect(prMergeRepoViews([entry('/a', fresh)], state).lists.at(0)?.hasMore).toBe(true);
    expect(prMergeRepoViews([entry('/a', unread), entry('/b', prRepoData())], state).lists.map((list) => list.hasMore)).toEqual([false, true]);
  });

  test('a state without a filter shows open and draft; the search marks where its words are and the key tells the rows', () => {
    const data = withOpen([pr(7, { title: 'Add widgets' }), pr(6, { title: 'Docs', isDraft: true })]);
    const bare = unchecked<PrTabState>({ ...stateWith(['open']), filter: undefined, people: undefined });
    expect(prMergeRepoViews([entry('/a', data)], bare).rows.map((row) => row.pr.number)).toEqual([6, 7]);
    const searching = stateWith(['open', 'draft'], { search: 'widgets' });
    const merged = prMergeRepoViews([entry('/a', { ...data, texts: { ...data.texts, map: new Map([[7, { updatedAt: '2026-01-20T00:00:00Z', body: 'widgets everywhere', comments: ['widgets'], files: [], truncated: false }]]) } })], searching);
    expect(merged.narrowed).toBe(true);
    expect(merged.rows.at(0)?.where).toMatchObject({ body: true });
    expect(prMultiViewKey(merged)).toBe('/a#7:description and 1 comment');
    expect(prMultiViewKey({ ...merged, search: { raw: '', terms: [] } })).toBe('/a#7:');
    expect(prMultiViewKey({ ...merged, rows: merged.rows.map((row) => ({ ...row, where: null })) })).toBe('/a#7:');
  });
});

describe('the remotes menu and the prompt of several repositories', () => {
  test('only repositories with two remotes or more are listed, each under its name, the current one checked', () => {
    const remotes = [
      { name: 'origin', slug: 'acme/w' },
      { name: 'fork', slug: 'me/w' },
    ];
    const picked: string[] = [];
    const a = entry('/a', { ...prRepoData('fork'), remotes }, 'Alpha');
    const b = entry('/b', { ...prRepoData(), remotes }, 'Beta');
    const c = entry('/c', { ...prRepoData(), remotes: remotes.slice(0, 1) }, 'Gamma');
    const d = entry('/d', { ...prRepoData(), remotes: unchecked<[]>(undefined) }, 'Delta');
    const items = prRemotesMenuItems([a, c, b, d], (path, remote) => picked.push(`${path}:${remote}`));
    expect(items.map((item) => item.head ?? item.label ?? 'sep')).toEqual(['Alpha', 'origin · acme/w', 'fork · me/w', 'sep', 'Beta', 'origin · acme/w', 'fork · me/w']);
    expect(items.filter((item) => item.icon).map((item) => item.label)).toEqual(['fork · me/w', 'origin · acme/w']);
    unchecked<() => void>(items.at(2)?.onClick)();
    unchecked<() => void>(items.at(5)?.onClick)();
    expect(picked).toEqual(['/a:fork', '/b:origin']);
  });

  test('the prompt names each repository once, with its pull requests, one after the other; none shown is empty', () => {
    const a = entry('/a', withOpen([]));
    const b = entry('/b', { ...withOpen([]), open: null });
    const rows = [
      { entry: a, pr: pr(7) },
      { entry: b, pr: pr(3) },
      { entry: a, pr: pr(5) },
    ];
    const text = prMultiPromptText('numbers', rows);
    expect(text.split('\nGet the information about ')).toHaveLength(2);
    expect(text).toContain('these 2 pull requests in acme/widgets on GitHub: #7, #5.');
    expect(text).toContain('this pull request on GitHub: #3.');
    expect(prMultiPromptText('titles', [])).toBe('');
    expect(prMultiPromptText('titles', [{ entry: a, pr: pr(7) }])).toContain('- #7 Change 7');
  });
});
