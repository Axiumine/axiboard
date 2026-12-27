// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists of several repositories of list.golden.test.tsx.
import { pr } from '../src/renderer/views/pull-requests/list.golden.scenarios';
import type { MergedViews } from '../src/renderer/views/pull-requests/list';
import type { MultiEntry, PrRepo, PullRequest } from '../src/renderer/views/pull-requests/list-helpers';
import { must } from './must';
import { call, L, type Fn } from './pull-requests-list-golden-page';
import { TEXTS, open, type Data } from './pull-requests-list-golden-cases';
import { unchecked } from './stand-in';

const API = '/code/api';
const WEB = '/code/web';
const DOCS = '/code/docs';
const REPO_OF = (name: string): PrRepo => ({ nameWithOwner: `acme/${name}`, url: '', canWrite: true, mergeMethods: ['merge'], defaultMethod: 'merge' });
const merged = (number: number, createdAt: string, extra: Record<string, unknown> = {}) => pr(number, { createdAt, state: 'MERGED', mergedAt: createdAt, ...extra });
const open3 = (number: number, createdAt: string, extra: Record<string, unknown> = {}) => pr(number, { createdAt, ...extra });

interface Spec {
  path: string;
  open?: PullRequest[] | null;
  page?: PullRequest[];
  more?: boolean;
  total?: number;
  patch?: Record<string, unknown>;
  pagePatch?: Record<string, unknown>;
  expanded?: number[];
}
let multiSeq = 0;
function multi(specs: Spec[], opts: { filter?: string[]; people?: string[]; search?: string; project?: string[] } = {}) {
  const id = `m${++multiSeq}`;
  const filter = opts.filter || ['open', 'draft'];
  const state = unchecked<Record<string, unknown> & { repos: Map<string, Data> }>(call('prTabState', id));
  Object.assign(state, { filter, people: opts.people || [], search: opts.search || '', repositories: specs.map((s) => ({ path: s.path })), selectedRepo: must(specs[0]).path, selectedRepos: specs.map((s) => s.path) });
  for (const spec of specs) {
    const data = unchecked<Data>(call('prRepoState', id, state, spec.path));
    data.open = spec.open === null ? null : unchecked<NonNullable<Data['open']>>(open(spec.open || [], { repo: REPO_OF(must(spec.path.split('/').pop())) }));
    if (spec.page) {
      data.page = { ...unchecked<Data['page']>(call('prEmptyPage', filter.includes('merged') ? 'MERGED' : 'CLOSED')), loaded: true, items: spec.page, totalCount: spec.total ?? spec.page.length, hasNextPage: !!spec.more, endCursor: spec.more ? 'c1' : null };
    }
    Object.assign(data, spec.patch || {});
    Object.assign(data.page, spec.pagePatch || {});
    for (const n of spec.expanded || []) unchecked<Set<number>>(data.expanded).add(n);
  }
  const project = { id, folders: (opts.project || specs.map((s) => s.path)).map((p) => ({ path: p })) };
  const entries = unchecked<MultiEntry[]>(call('prMultiEntries', project, state));
  const views = unchecked<MergedViews>(call('prMergeRepoViews', entries, state));
  return { entries, views, state: unchecked<{ filter: string[] }>(state) };
}

export const MULTI: Record<string, () => ReturnType<typeof multi>> = {
  'two open': () =>
    multi([
      { path: API, open: [open3(3, '2026-03-05T09:00:00Z'), open3(2, '2026-03-01T09:00:00Z')] },
      { path: WEB, open: [open3(3, '2026-03-05T09:00:00Z'), open3(9, '2026-03-10T09:00:00Z', { isDraft: true })] },
    ]),
  'expanded in one': () =>
    multi([
      { path: API, open: [open3(3, '2026-03-05T09:00:00Z')] },
      { path: WEB, open: [open3(3, '2026-03-04T09:00:00Z')], expanded: [3] },
    ]),
  'title edit': () =>
    multi([
      { path: API, open: [open3(3, '2026-03-05T09:00:00Z')], patch: { titleEdit: { number: 3, busy: false, error: 'nope' }, drafts: new Map([['title:3', 'New']]) } },
      { path: WEB, open: [open3(3, '2026-03-04T09:00:00Z')] },
    ]),
  'merged held': () =>
    multi(
      [
        { path: API, open: [], page: [merged(20, '2026-03-20T00:00:00Z'), merged(10, '2026-03-10T00:00:00Z')], more: true, total: 30 },
        { path: WEB, open: [], page: [merged(15, '2026-03-15T00:00:00Z'), merged(5, '2026-03-05T00:00:00Z')], more: false, total: 2 },
      ],
      { filter: ['merged'] },
    ),
  'merged no more': () =>
    multi(
      [
        { path: API, open: [], page: [merged(20, '2026-03-20T00:00:00Z')], more: false, total: 1 },
        { path: WEB, open: [open3(4, '2026-03-04T09:00:00Z')], page: [merged(15, '2026-03-15T00:00:00Z')], more: false, total: 1 },
      ],
      { filter: ['open', 'merged'] },
    ),
  'merged loading': () =>
    multi(
      [
        { path: API, open: [], page: [merged(20, '2026-03-20T00:00:00Z')], more: true, total: 30, pagePatch: { loading: true } },
        { path: WEB, open: [], page: [merged(15, '2026-03-15T00:00:00Z')], more: true, total: 30 },
      ],
      { filter: ['merged'] },
    ),
  'merged zero total': () =>
    multi(
      [
        { path: API, open: [], page: [], more: false, total: 0 },
        { path: WEB, open: [], page: [], more: false, total: 0 },
      ],
      { filter: ['merged'] },
    ),
  'page error': () =>
    multi(
      [
        { path: API, open: [], page: [merged(10, '2026-03-10T00:00:00Z')], more: false },
        { path: WEB, open: [], patch: { page: { ...unchecked<object>(unchecked<Fn>(L.prEmptyPage)('MERGED')), error: 'HTTP 502 <x> & "y"' } } },
      ],
      { filter: ['merged'] },
    ),
  'page error only': () =>
    multi(
      [
        { path: API, open: [], patch: { page: { ...unchecked<object>(unchecked<Fn>(L.prEmptyPage)('MERGED')), error: 'HTTP 502' } } },
        { path: WEB, open: [], patch: { page: { ...unchecked<object>(unchecked<Fn>(L.prEmptyPage)('MERGED')), error: 'HTTP 503' } } },
      ],
      { filter: ['merged'] },
    ),
  'page reading': () =>
    multi(
      [
        { path: API, open: [open3(4, '2026-03-04T09:00:00Z')] },
        { path: WEB, open: [] },
      ],
      { filter: ['open', 'merged'] },
    ),
  'page reading and error': () =>
    multi(
      [
        { path: API, open: [], patch: { page: { ...unchecked<object>(unchecked<Fn>(L.prEmptyPage)('MERGED')), error: 'late' } } },
        { path: WEB, open: [] },
      ],
      { filter: ['merged'] },
    ),
  'narrowed people': () =>
    multi(
      [
        { path: API, open: [], page: [merged(10, '2026-03-10T00:00:00Z', { author: 'bob' })], more: true },
        { path: WEB, open: [open3(3, '2026-03-04T09:00:00Z', { author: 'bob' }), open3(2, '2026-03-03T09:00:00Z', { author: 'alice' })], page: [], more: true },
      ],
      { filter: ['open', 'merged'], people: ['bob'] },
    ),
  'failed one among others': () =>
    multi([
      { path: API, open: [open3(3, '2026-03-05T09:00:00Z')] },
      { path: WEB, open: null, patch: { error: 'Sign in to GitHub <now> & "again"', errorCode: 'gh-auth' } },
    ]),
  'failed no message': () =>
    multi([
      { path: API, open: [open3(3, '2026-03-05T09:00:00Z')] },
      { path: WEB, open: null, patch: { error: null, errorCode: 'x', loading: false } },
    ]),
  'all failed': () =>
    multi([
      { path: API, open: null, patch: { error: 'Sign in to GitHub', errorCode: 'gh-auth' } },
      { path: WEB, open: null, patch: { error: 'No remote', errorCode: 'no-github-remote' } },
      { path: DOCS, open: null, patch: { error: 'Boom <1>', errorCode: 'weird' } },
    ]),
  'all reading': () =>
    multi([
      { path: API, open: null, patch: { loading: true } },
      { path: WEB, open: null, patch: { loading: true } },
    ]),
  'one reading one failed': () =>
    multi([
      { path: API, open: null, patch: { loading: true } },
      { path: WEB, open: null, patch: { error: 'x', errorCode: 'gh-auth' } },
    ]),
  'one read one reading': () =>
    multi([
      { path: API, open: [open3(3, '2026-03-05T09:00:00Z')] },
      { path: WEB, open: null, patch: { loading: true } },
    ]),
  'read one reading empty': () =>
    multi([
      { path: API, open: [] },
      { path: WEB, open: null, patch: { loading: true } },
    ]),
  empty: () =>
    multi([
      { path: API, open: [] },
      { path: WEB, open: [] },
    ]),
  'empty people': () =>
    multi(
      [
        { path: API, open: [open3(3, '2026-03-05T09:00:00Z', { author: 'bob' })] },
        { path: WEB, open: [] },
      ],
      { people: ['zed', 'amy'] },
    ),
  truncated: () =>
    multi([
      { path: API, open: [open3(3, '2026-03-05T09:00:00Z')], patch: { open: open([open3(3, '2026-03-05T09:00:00Z')], { repo: REPO_OF('api'), truncated: true }) } },
      { path: WEB, open: [open3(2, '2026-03-04T09:00:00Z')] },
    ]),
  'search unread': () =>
    multi(
      [
        { path: API, open: [open3(3, '2026-03-05T09:00:00Z', { title: 'Add login' })] },
        { path: WEB, open: [open3(3, '2026-03-04T09:00:00Z', { title: 'Fix login' }), open3(4, '2026-03-03T09:00:00Z', { title: 'Docs' })] },
      ],
      { search: 'login' },
    ),
  'search matched': () =>
    multi(
      [
        { path: API, open: [open3(3, '2026-03-05T09:00:00Z', { title: 'Add login' })], patch: { texts: TEXTS({ 3: { body: '', comments: ['login'], files: [] } }) } },
        { path: WEB, open: [open3(3, '2026-03-04T09:00:00Z', { title: 'Docs' }), open3(4, '2026-03-03T09:00:00Z', { title: 'More' })], patch: { texts: TEXTS({ 3: { body: 'the login page', comments: [], files: ['login.sql', 'a.sql'] }, 4: { body: '', comments: [], files: [] } }) } },
      ],
      { search: 'login' },
    ),
  'search failed texts': () =>
    multi(
      [
        { path: API, open: [open3(3, '2026-03-05T09:00:00Z', { title: 'Add' })], patch: { texts: TEXTS({}, [3], 'rate limited <b>') } },
        { path: WEB, open: [open3(4, '2026-03-03T09:00:00Z', { title: 'Docs' })], patch: { texts: TEXTS({ 4: { body: '', comments: [], files: [] } }) } },
      ],
      { search: 'login' },
    ),
  'search no match': () =>
    multi(
      [
        { path: API, open: [open3(3, '2026-03-05T09:00:00Z', { title: 'Add' })], patch: { texts: TEXTS({ 3: { body: '', comments: [], files: [] } }) } },
        { path: WEB, open: [], patch: { texts: TEXTS({}) } },
      ],
      { search: 'zzz' },
    ),
  'closed and merged mixed': () =>
    multi(
      [
        { path: API, open: [open3(8, '2026-03-08T09:00:00Z')], page: [merged(20, '2026-03-20T00:00:00Z', { state: 'CLOSED', closedAt: '2026-03-21T00:00:00Z' })], more: false },
        { path: WEB, open: [], page: [merged(15, '2026-03-15T00:00:00Z')], more: true, total: 20 },
      ],
      { filter: ['open', 'closed', 'merged'] },
    ),
  'single entry': () => multi([{ path: API, open: [open3(3, '2026-03-05T09:00:00Z')] }]),
  'extra project folder color': () =>
    multi(
      [
        { path: API, open: [open3(3, '2026-03-05T09:00:00Z')] },
        { path: WEB, open: [open3(2, '2026-03-04T09:00:00Z')] },
      ],
      { project: [DOCS, WEB, API] },
    ),
};
