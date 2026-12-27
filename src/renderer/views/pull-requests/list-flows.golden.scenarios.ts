// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What GitHub (through main) answers to the flows of list-flows.golden.test.tsx.
import { unchecked } from '../../../../testing/stand-in';

export const NOW = Date.UTC(2026, 0, 10, 12, 0);

const iso = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const HEAD_OID = 'a'.repeat(40);

export const pr = (number: number, extra: Record<string, unknown> = {}) => ({
  id: `PR_${number}`,
  number,
  title: `Change ${number}`,
  state: 'OPEN',
  isDraft: false,
  author: 'dev-one',
  head: `feature/f${number}`,
  base: 'main',
  createdAt: iso(600 + number),
  additions: 10 + number,
  deletions: number,
  changedFiles: 2,
  comments: 0,
  commitCount: 1,
  checks: null,
  reviewDecision: null,
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'CLEAN',
  headOid: HEAD_OID,
  crossRepository: false,
  url: `https://github.com/acme/widgets/pull/${number}`,
  viewerDidAuthor: false,
  viewerCanUpdate: true,
  viewerCanClose: true,
  updatedAt: iso(60 + number),
  ...extra,
});

export const OPEN_ITEMS = [
  pr(7, { title: 'Add widgets', checks: 'SUCCESS', reviewDecision: 'APPROVED', comments: 2 }),
  pr(6, { title: 'Draft: rework the cart', isDraft: true, author: 'dev-two', checks: 'PENDING' }),
  pr(5, { title: 'Fix the totals', mergeable: 'CONFLICTING', reviewDecision: 'CHANGES_REQUESTED', checks: 'FAILURE', author: 'dev-two' }),
];

const PAGE_ITEMS = [pr(4, { title: 'Old merged change', state: 'MERGED', mergedAt: iso(2000) }), pr(3, { title: 'Closed idea', state: 'CLOSED', closedAt: iso(3000), author: 'dev-three' })];

export const REPO_INFO = {
  nameWithOwner: 'acme/widgets',
  url: 'https://github.com/acme/widgets',
  canWrite: true,
  mergeMethods: ['merge', 'squash', 'rebase'],
  defaultMethod: 'squash',
  deleteBranchOnMerge: true,
};
const REMOTES = [{ name: 'origin', slug: 'acme/widgets' }];

export type Results = Record<string, unknown>;
const clone = <T>(value: T): T => unchecked<T>(JSON.parse(JSON.stringify(value)));

export const listAnswer = (items: unknown[], extra: Record<string, unknown> = {}) => ({
  ok: true,
  repo: REPO_INFO,
  items: clone(items),
  totalCount: items.length,
  remote: 'origin',
  remotes: REMOTES,
  ...extra,
});

const FILES = {
  ok: true,
  truncated: false,
  files: [
    { index: 0, path: 'src/widget.js', status: 'modified', insertions: 3, deletions: 1, patch: '@@ -1,2 +1,4 @@\n a\n-b\n+c\n+d\n+e' },
    { index: 1, path: 'src/new/thing.js', status: 'added', insertions: 2, deletions: 0, patch: '@@ -0,0 +1,2 @@\n+x\n+y' },
    { index: 2, path: 'README.md', status: 'renamed', oldPath: 'README.txt', insertions: 0, deletions: 0, patch: '' },
  ],
};

/** The window.api answers; `override` replaces some. */
export function answers(override: Results = {}): Results {
  return {
    getPullRequests: () => Promise.resolve(listAnswer(OPEN_ITEMS)),
    getPullRequestsPage: (_p: string, _r: string, opts: { after?: string }) =>
      Promise.resolve(opts.after ? { ok: true, items: [clone(pr(2, { title: 'Older closed', state: 'CLOSED', closedAt: iso(4000) }))], totalCount: 3, hasNextPage: false, endCursor: null } : { ok: true, items: clone(PAGE_ITEMS), totalCount: 3, hasNextPage: true, endCursor: 'CUR1' }),
    getPullRequestTexts: (_p: string, _r: string, opts: { numbers: number[] }) =>
      Promise.resolve({
        ok: true,
        items: opts.numbers.map((n) => ({
          number: n,
          updatedAt: iso(60 + n),
          body: n === 5 ? 'This fixes the basket rounding.' : 'Nothing special.',
          comments: n === 7 ? ['The basket looks right now.'] : [],
          files: n === 6 ? ['db/schema.sql'] : ['src/widget.js'],
          truncated: false,
        })),
      }),
    getPullRequestFiles: () => Promise.resolve(clone(FILES)),
    getPullRequestViewed: () => Promise.resolve({ ok: true, viewed: {} }),
    getPullRequestFileDiff: () => Promise.resolve({ ok: true, diff: '@@ -1 +1 @@\n-old\n+new' }),
    editPullRequest: (_p: string, _r: string, opts: { kind?: string }) => Promise.resolve({ ok: true, message: `Done: ${opts.kind}.` }),
    runPullRequestAction: (_p: string, _r: string, opts: { action?: string }) => Promise.resolve({ ok: true, message: `Done: ${opts.action}.` }),
    ...override,
  };
}
