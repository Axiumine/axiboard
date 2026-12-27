// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull requests and the tables of cases of list.golden.test.tsx.
import type { PrRepo, PullRequest, RepoTag } from './list-helpers';
import type { TitleEdit } from './list';

const HEAD = 'c'.repeat(40);
export function pr(number: number, extra: Record<string, unknown> = {}): PullRequest {
  return {
    number,
    title: `Change ${number}`,
    url: '',
    state: 'OPEN',
    isDraft: false,
    createdAt: `2026-03-${String(number).padStart(2, '0')}T09:00:00Z`,
    closedAt: null,
    mergedAt: null,
    author: 'dev-one',
    head: `feature-${number}`,
    headOid: HEAD,
    base: 'main',
    crossRepository: false,
    additions: 4,
    deletions: 2,
    changedFiles: 3,
    mergeable: 'MERGEABLE',
    reviewDecision: null,
    checks: null,
    viewerDidAuthor: false,
    ...extra,
  };
}
export const REPO: PrRepo = { nameWithOwner: 'acme/widgets', url: '', permission: 'WRITE', canWrite: true, mergeMethods: ['merge', 'squash'], defaultMethod: 'squash', deleteBranchOnMerge: true };
export const URL4 = 'https://github.com/acme/widgets/pull/4';

export const PRS: Record<string, PullRequest> = {
  open: pr(1),
  draft: pr(1, { isDraft: true }),
  closed: pr(1, { state: 'CLOSED' }),
  merged: pr(1, { state: 'MERGED' }),
  'draft closed': pr(1, { state: 'CLOSED', isDraft: true }),
  'no state': { number: 1 },
  'lower case': pr(1, { state: 'merged' }),
};
export const FILTERS: (readonly string[] | null | undefined)[] = [['open', 'draft'], ['open'], ['draft'], ['closed'], ['merged'], ['closed', 'merged'], ['merged', 'open', 'closed'], ['open', 'draft', 'closed', 'merged'], [], null, undefined, ['nonsense'], ['draft', 'open'], ['open', 'draft', 'open']];

export const TOGGLES: [string[], string][] = [
  [['open', 'draft'], 'merged'],
  [['open', 'draft'], 'closed'],
  [['open', 'draft', 'closed', 'merged'], 'open'],
  [['merged'], 'merged'],
  [['merged'], 'nonsense'],
  [['open', 'draft'], 'open'],
  [['draft'], 'open'],
  [['merged', 'closed'], 'draft'],
  [['closed'], 'open'],
];

export const WORDS = [[], ['a'], ['a', 'b'], ['a', 'b', 'c'], ['one', 'two', 'three', 'four']];

export const ISOS: (string | null | undefined)[] = ['2026-03-31T23:59:30Z', '2026-03-31T23:00:00Z', '2026-03-31T12:00:00Z', '2026-03-20T00:00:00Z', '2025-12-01T00:00:00Z', '2020-01-01T00:00:00Z', '2026-04-02T00:00:00Z', '', null, undefined, 'garbage', '2026-03-31T23:59:00Z'];

export const WHENS: Record<string, PullRequest> = {
  open: pr(4),
  draft: pr(4, { isDraft: true }),
  closed: pr(4, { state: 'CLOSED', closedAt: '2026-03-30T00:00:00Z' }),
  'closed no date': pr(4, { state: 'CLOSED' }),
  merged: pr(4, { state: 'MERGED', mergedAt: '2026-03-29T00:00:00Z', closedAt: '2026-03-28T00:00:00Z' }),
  'merged closed only': pr(4, { state: 'MERGED', closedAt: '2026-03-28T00:00:00Z' }),
  'merged no dates': pr(4, { state: 'MERGED' }),
  'bad created': pr(4, { createdAt: 'nope' }),
};

export const EDITS: Record<string, [PullRequest, PrRepo | null]> = {
  'repo writer': [pr(1), REPO],
  'author only': [pr(1, { viewerDidAuthor: true }), { ...REPO, canWrite: false }],
  neither: [pr(1), { ...REPO, canWrite: false }],
  'no repo': [pr(1), null],
  'no repo author': [pr(1, { viewerDidAuthor: true }), null],
};

export const BLOCKS: Record<string, [PullRequest, PrRepo | null]> = {
  free: [pr(1), REPO],
  draft: [pr(1, { isDraft: true }), REPO],
  closed: [pr(1, { state: 'CLOSED' }), REPO],
  merged: [pr(1, { state: 'MERGED' }), REPO],
  'no write': [pr(1), { ...REPO, canWrite: false }],
  'no repo': [pr(1), null],
  'no methods': [pr(1), { ...REPO, mergeMethods: [] }],
  'methods missing': [pr(1), { canWrite: true }],
  conflicts: [pr(1, { mergeable: 'CONFLICTING', base: 'release/1.0' }), REPO],
  'conflicts draft': [pr(1, { mergeable: 'CONFLICTING', isDraft: true }), REPO],
  unknown: [pr(1, { mergeable: 'UNKNOWN' }), REPO],
};

export const BADGES: Record<string, PullRequest> = {
  none: pr(1),
  draft: pr(1, { isDraft: true }),
  all: pr(1, { mergeable: 'CONFLICTING', reviewDecision: 'APPROVED', checks: 'SUCCESS' }),
  'conflict approved fail': pr(1, { mergeable: 'CONFLICTING', reviewDecision: 'APPROVED', checks: 'FAILURE' }),
  changes: pr(1, { reviewDecision: 'CHANGES_REQUESTED', checks: 'ERROR' }),
  pending: pr(1, { checks: 'PENDING' }),
  expected: pr(1, { checks: 'EXPECTED', isDraft: true }),
  'review required': pr(1, { reviewDecision: 'REVIEW_REQUIRED', checks: 'NEUTRAL' }),
  'merged hides': pr(1, { state: 'MERGED', checks: 'FAILURE', mergeable: 'CONFLICTING', reviewDecision: 'APPROVED' }),
  'closed hides': pr(1, { state: 'CLOSED', checks: 'SUCCESS' }),
};

export const EDITS_TITLE: Record<string, TitleEdit> = {
  plain: { text: 'New title', busy: false, error: '' },
  busy: { text: 'New title', busy: true, error: '' },
  error: { text: 'x', busy: false, error: 'HTTP 422 <bad> & "worse"' },
  'busy and error': { text: 'x', busy: true, error: 'late' },
  quotes: { text: 'He said "hi" & \'bye\' <b>', busy: false, error: '' },
  empty: { text: '', busy: false, error: '' },
  'no flags': { text: 'only text' },
};

export const TAGS: Record<string, RepoTag> = {
  null: null,
  undefined: undefined,
  'no name': { name: '', color: '#fff' },
  full: { name: 'api', color: '#d95926', title: '/code/api' },
  'no title': { name: 'web', color: '#00ff00' },
  'no color': { name: 'docs', title: '/code/docs' },
  'name only': { name: 'solo' },
  escaping: { name: '<b>x</b> & "y"', color: 'red"; x:"', title: 'a"b<c>&\'d' },
};
