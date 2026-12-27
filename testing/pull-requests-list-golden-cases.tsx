// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows and the lists of one repository of list.golden.test.tsx.
import { pr, REPO, URL4 } from '../src/renderer/views/pull-requests/list.golden.scenarios';
import type { ListData, SearchLike, ShownView, TitleEdit, WhereLike } from '../src/renderer/views/pull-requests/list';
import type { PrRepo, PullRequest, RepoTag } from '../src/renderer/views/pull-requests/list-helpers';
import { call } from './pull-requests-list-golden-page';
import { partly, unchecked } from './stand-in';

const SEARCH = unchecked<SearchLike>(call('prParseSearch', 'change #3 login'));
const SEARCH_EMPTY = unchecked<SearchLike>(call('prParseSearch', ''));
const WHERE = {
  full: partly<WhereLike>({ title: true, body: true, comments: 2, files: ['a.sql', 'b.sql'] }),
  'one comment': partly<WhereLike>({ title: false, body: false, comments: 1, files: [] }),
  'title only': partly<WhereLike>({ title: true, body: false, comments: 0, files: [] }),
  'many files': partly<WhereLike>({ title: false, body: false, comments: 0, files: Array.from({ length: 14 }, (_, i) => `src/f${i}.sql`) }),
  'twelve files': partly<WhereLike>({ title: false, body: true, comments: 0, files: Array.from({ length: 12 }, (_, i) => `f${i}"<>&.sql`) }),
};
interface RowOpts {
  expanded?: boolean;
  repo?: PrRepo | null;
  now?: Date;
  titleEdit?: TitleEdit | null;
  search?: SearchLike | null;
  where?: WhereLike | null;
  repoTag?: Exclude<RepoTag, undefined>;
  repoIndex?: number | null;
}
export const ROWS: Record<string, [PullRequest, RowOpts]> = {
  'open default': [pr(4), { repo: REPO }],
  'open no repo': [pr(4), {}],
  'open collapsed no options': [pr(4), {}],
  'open expanded': [pr(4), { repo: REPO, expanded: true }],
  draft: [pr(4, { isDraft: true }), { repo: REPO, expanded: true }],
  'draft badges': [pr(4, { isDraft: true, mergeable: 'CONFLICTING', checks: 'PENDING' }), { repo: REPO }],
  closed: [pr(4, { state: 'CLOSED', closedAt: '2026-03-30T00:00:00Z' }), { repo: REPO }],
  'closed reader': [pr(4, { state: 'CLOSED', closedAt: '2026-03-30T00:00:00Z' }), { repo: { ...REPO, canWrite: false } }],
  merged: [pr(4, { state: 'MERGED', mergedAt: '2026-03-30T00:00:00Z' }), { repo: REPO }],
  'with url https': [pr(4, { url: URL4 }), { repo: REPO }],
  'with url http': [pr(4, { url: 'http://git.example.com/p/4' }), { repo: REPO }],
  'closed with url': [pr(4, { url: URL4, state: 'CLOSED' }), { repo: REPO }],
  'merged with url': [pr(4, { url: URL4, state: 'MERGED' }), { repo: REPO }],
  'can update title': [pr(4, { viewerCanUpdate: true }), { repo: REPO }],
  'title edit': [pr(4, { viewerCanUpdate: true }), { repo: REPO, titleEdit: { text: 'Draft title', busy: false, error: '' } }],
  'title edit busy': [pr(4), { repo: REPO, titleEdit: { text: 'x', busy: true, error: 'oops' } }],
  'no merge method': [pr(4), { repo: { ...REPO, mergeMethods: [] } }],
  conflicts: [pr(4, { mergeable: 'CONFLICTING' }), { repo: REPO }],
  'reader open': [pr(4), { repo: { ...REPO, canWrite: false } }],
  escaping: [pr(4, { title: '<script>alert("x")</script> & \'q\'', author: '<b>me</b> "x"', head: 'feat/<x>&"y"', base: 'main"z', url: 'https://x.example/?a="1"&b=<2>' }), { repo: REPO }],
  'no counts': [pr(4, { additions: undefined, deletions: undefined, changedFiles: undefined }), { repo: REPO }],
  'zero counts': [pr(4, { additions: 0, deletions: 0, changedFiles: 0 }), { repo: REPO }],
  'one file': [pr(4, { changedFiles: 1 }), { repo: REPO }],
  'big counts': [pr(4, { additions: 12345, deletions: 6789, changedFiles: 250 }), { repo: REPO }],
  'bad date': [pr(4, { createdAt: 'garbage' }), { repo: REPO }],
  'no date': [pr(4, { createdAt: null }), { repo: REPO }],
  'repo tag and index': [pr(3), { repo: REPO, repoTag: { name: 'api', color: '#d95926', title: '/code/api' }, repoIndex: 1 }],
  'repo index zero': [pr(3), { repo: REPO, repoTag: { name: 'api' }, repoIndex: 0 }],
  'tag without index': [pr(3), { repo: REPO, repoTag: { name: 'api', color: '#fff' } }],
  'search title': [pr(3), { repo: REPO, search: SEARCH }],
  'search with where': [pr(3), { repo: REPO, search: SEARCH, where: WHERE.full }],
  'search where one comment': [pr(3), { repo: REPO, search: SEARCH, where: WHERE['one comment'] }],
  'search where title only': [pr(3), { repo: REPO, search: SEARCH, where: WHERE['title only'] }],
  'search where many files': [pr(3), { repo: REPO, search: SEARCH, where: WHERE['many files'] }],
  'search where twelve files': [pr(3), { repo: REPO, search: SEARCH, where: WHERE['twelve files'] }],
  'search escaping title': [pr(3, { title: 'Change <3> & "login"' }), { repo: REPO, search: SEARCH }],
  'search empty terms': [pr(3), { repo: REPO, search: SEARCH_EMPTY, where: WHERE.full }],
  'where without search': [pr(3), { repo: REPO, where: WHERE.full }],
  'search with edit': [pr(3), { repo: REPO, search: SEARCH, titleEdit: { text: 'edit', busy: false, error: '' }, where: WHERE.full }],
  'search with pencil': [pr(3, { viewerCanUpdate: true }), { repo: REPO, search: SEARCH }],
};
export type Data = ListData & Record<string, unknown>;
export function repoData(patch: Record<string, unknown> = {}, page: Record<string, unknown> = {}): Data {
  const data = unchecked<Data>(call('prRepoData'));
  Object.assign(data, patch);
  Object.assign(data.page, page);
  return data;
}
export const open = (items: PullRequest[], extra: Record<string, unknown> = {}) => ({ repo: REPO, items, totalCount: items.length, truncated: false, ...extra });
export const TEXTS = (map: Record<number, unknown>, failed: number[] = [], error: string | null = null) => ({ map: new Map(Object.entries(map).map(([k, v]) => [Number(k), v])), pending: new Set<number>(), failed: new Set(failed), running: 0, error });

interface ListCase {
  data: () => Data;
  filter: string[];
  view?: (data: Data) => ShownView | null;
}
const viewOf = (state: Record<string, unknown>) => (data: Data) => unchecked<ShownView>(call('prShownView', data, state));

export const LIST_CASES: Record<string, ListCase> = {
  'open and draft': { data: () => repoData({ open: open([pr(2), pr(1, { isDraft: true })]) }), filter: ['open', 'draft'] },
  'open expanded': {
    data: () => {
      const d = repoData({ open: open([pr(2), pr(1)]) });
      unchecked<Set<number>>(d.expanded).add(1);
      return d;
    },
    filter: ['open'],
  },
  'draft only filter': { data: () => repoData({ open: open([pr(2), pr(1, { isDraft: true })]) }), filter: ['draft'] },
  'merged reading': { data: () => repoData({ open: open([pr(2), pr(1)]) }), filter: ['merged'] },
  'open and merged page more': { data: () => repoData({ open: open([pr(2)]) }, { key: 'MERGED', loaded: true, items: [pr(5, { state: 'MERGED' })], totalCount: 23, hasNextPage: true, endCursor: 'c1' }), filter: ['open', 'merged'] },
  'page loading': { data: () => repoData({ open: open([]) }, { key: 'MERGED', loaded: true, items: [pr(5, { state: 'MERGED' })], totalCount: 23, hasNextPage: true, loading: true }), filter: ['merged'] },
  'page done': { data: () => repoData({ open: open([]) }, { key: 'MERGED', loaded: true, items: [pr(5, { state: 'MERGED' })], totalCount: 1, hasNextPage: false }), filter: ['merged'] },
  'page done empty': { data: () => repoData({ open: open([]) }, { key: 'MERGED', loaded: true, items: [], totalCount: 0, hasNextPage: false }), filter: ['merged'] },
  'page error': { data: () => repoData({ open: open([pr(2)]) }, { key: 'CLOSED', error: 'HTTP 502 <bad> & "worse"' }), filter: ['open', 'closed'] },
  'closed and merged': { data: () => repoData({ open: open([pr(2)]) }, { key: 'CLOSED', loaded: true, items: [pr(7, { state: 'MERGED' }), pr(5, { state: 'CLOSED' })], totalCount: 2, hasNextPage: false }), filter: ['open', 'closed', 'merged'] },
  'empty open': { data: () => repoData({ open: open([]) }), filter: ['open', 'draft'] },
  'empty all': { data: () => repoData({ open: open([]) }, { loaded: true, key: 'x' }), filter: ['open', 'closed', 'merged'] },
  truncated: { data: () => repoData({ open: open([pr(2)], { truncated: true }) }), filter: ['open'] },
  'truncated and empty': { data: () => repoData({ open: open([], { truncated: true }) }), filter: ['open'] },
  'title edit': { data: () => repoData({ open: open([pr(2), pr(1)]), titleEdit: { number: 2, busy: false, error: '' }, drafts: new Map([['title:2', 'My draft "title"']]) }), filter: ['open'] },
  'title edit other': { data: () => repoData({ open: open([pr(2), pr(1)]), titleEdit: { number: 9, busy: true, error: 'x' } }), filter: ['open'] },
  'title edit busy no draft': { data: () => repoData({ open: open([pr(2, { title: 'Orig <t>' })]), titleEdit: { number: 2, busy: true, error: 'late' } }), filter: ['open'] },
  'reader repo': { data: () => repoData({ open: open([pr(2)], { repo: { ...REPO, canWrite: false } }) }), filter: ['open'] },
  'no repo': { data: () => repoData({ open: { items: [pr(2)] } }), filter: ['open'] },
  'with url rows': { data: () => repoData({ open: open([pr(2, { url: URL4 }), pr(1, { url: 'http://h.example/1' })]) }), filter: ['open'] },
  // With a view: People and the search.
  'people view': { data: () => repoData({ open: open([pr(3, { author: 'bob' }), pr(2, { author: 'alice' })]) }), filter: ['open'], view: viewOf({ filter: ['open'], people: ['bob'], search: '' }) },
  'people empty': { data: () => repoData({ open: open([pr(3, { author: 'bob' })]) }), filter: ['open'], view: viewOf({ filter: ['open'], people: ['zed', 'amy'], search: '' }) },
  'search unread': { data: () => repoData({ open: open([pr(3, { title: 'Add login' }), pr(2, { title: 'Fix login' }), pr(4, { title: 'Docs' })]) }), filter: ['open'], view: viewOf({ filter: ['open'], people: [], search: 'login' }) },
  'search read some': {
    data: () => repoData({ open: open([pr(3, { title: 'Add login' }), pr(2, { title: 'Docs' })]), texts: TEXTS({ 3: { body: 'x', comments: [], files: [] }, 2: { body: 'about login', comments: ['login!'], files: ['a.sql', 'login.sql'] } }) }),
    filter: ['open'],
    view: viewOf({ filter: ['open'], people: [], search: 'login' }),
  },
  'search matched': {
    data: () => repoData({ open: open([pr(3, { title: 'Add login' }), pr(2, { title: 'Docs' })]), texts: TEXTS({ 3: { body: '', comments: [], files: [] }, 2: { body: 'about login', comments: ['login!', 'and login'], files: ['*.sql', 'login.sql'] } }) }),
    filter: ['open'],
    view: viewOf({ filter: ['open'], people: [], search: 'login' }),
  },
  'search no match': { data: () => repoData({ open: open([pr(3, { title: 'Add' })]), texts: TEXTS({ 3: { body: '', comments: [], files: [] } }) }), filter: ['open'], view: viewOf({ filter: ['open'], people: [], search: '"no such <thing>"' }) },
  'search failed with error': { data: () => repoData({ open: open([pr(3, { title: 'Add' }), pr(2, { title: 'Two' })]), texts: TEXTS({}, [3, 2], 'rate <limited> & "slow"') }), filter: ['open'], view: viewOf({ filter: ['open'], people: [], search: 'login' }) },
  'search failed no error': { data: () => repoData({ open: open([pr(3, { title: 'Add' })]), texts: TEXTS({}, [3], null) }), filter: ['open'], view: viewOf({ filter: ['open'], people: [], search: 'login' }) },
  'search failed one': { data: () => repoData({ open: open([pr(3, { title: 'Add' })]), texts: TEXTS({}, [3], 'oops') }), filter: ['open'], view: viewOf({ filter: ['open'], people: [], search: 'login' }) },
  'search merged paged narrowed': {
    data: () => repoData({ open: open([pr(3, { title: 'Add login' })]), texts: TEXTS({ 3: { body: '', comments: [], files: [] } }) }, { key: 'MERGED', loaded: true, items: [pr(5, { state: 'MERGED', title: 'login again' })], totalCount: 230, hasNextPage: true }),
    filter: ['open', 'merged'],
    view: viewOf({ filter: ['open', 'merged'], people: [], search: 'login' }),
  },
  'narrowed people paged': { data: () => repoData({ open: open([pr(3, { author: 'bob' })]) }, { key: 'MERGED', loaded: true, items: [pr(5, { state: 'MERGED', author: 'bob' })], totalCount: 40, hasNextPage: true }), filter: ['open', 'merged'], view: viewOf({ filter: ['open', 'merged'], people: ['bob'], search: '' }) },
  'search waiting for page': { data: () => repoData({ open: open([]) }), filter: ['merged'], view: viewOf({ filter: ['merged'], people: ['bob'], search: '' }) },
  'search no terms': { data: () => repoData({ open: open([pr(3)]) }), filter: ['open'], view: viewOf({ filter: ['open'], people: [], search: '   ' }) },
};
