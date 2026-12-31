// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What GitHub (through main) answers to the flows of detail-flows.golden.test.tsx, and what a step of
// a flow records of the view.
import { unchecked } from '../../../../testing/stand-in';

export const NOW = Date.UTC(2026, 0, 10, 12, 0);

const iso = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const HEAD_OID = 'a'.repeat(40);
const avatar = (n: number) => `https://avatars.example.com/u/${n}?v=4`;

export const LIST_PR = {
  id: 'PR_7',
  number: 7,
  title: 'Add widgets',
  state: 'OPEN',
  isDraft: false,
  author: 'dev-one',
  head: 'feature/widgets',
  base: 'main',
  createdAt: iso(600),
  additions: 120,
  deletions: 8,
  changedFiles: 4,
  comments: 2,
  commitCount: 2,
  checks: 'SUCCESS',
  reviewDecision: 'REVIEW_REQUIRED',
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'CLEAN',
  headOid: HEAD_OID,
  crossRepository: false,
  url: 'https://github.com/acme/widgets/pull/7',
  viewerDidAuthor: false,
  viewerCanUpdate: true,
  viewerCanClose: true,
};

export const REPO_INFO = {
  nameWithOwner: 'acme/widgets',
  canWrite: true,
  mergeMethods: ['merge', 'squash', 'rebase'],
  defaultMethod: 'squash',
  deleteBranchOnMerge: true,
};

export const message = (extra: Record<string, unknown> = {}) => ({
  kind: 'comment',
  id: 'IC_1',
  url: 'https://github.com/acme/widgets/pull/7#issuecomment-1',
  author: 'dev-two',
  avatar: avatar(2),
  association: 'MEMBER',
  body: 'Looks **good**',
  bodyHtml: '<p>Looks <strong>good</strong></p>',
  createdAt: iso(300),
  editedAt: null,
  can: { update: false, delete: false, minimize: false, react: true },
  minimized: null,
  reactions: [{ content: 'THUMBS_UP', count: 1, mine: false }],
  ...extra,
});

export const CONVERSATION = {
  ok: true,
  pr: {
    id: 'PR_7',
    author: 'dev-one',
    avatar: avatar(1),
    association: 'OWNER',
    state: 'OPEN',
    body: 'Adds widgets.',
    bodyHtml: '<p>Adds widgets.</p>',
    createdAt: iso(600),
    comments: 2,
    commitCount: 2,
    checks: 'SUCCESS',
    reviewDecision: 'REVIEW_REQUIRED',
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'CLEAN',
    headOid: HEAD_OID,
    mine: false,
    pendingReviewId: null,
    can: { update: true, assign: true, label: true, updateBranch: false, close: true, reopen: false },
    reviewers: [{ kind: 'user', login: 'dev-two', avatar: avatar(2), state: 'REQUESTED' }],
    assignees: [{ login: 'dev-one', avatar: avatar(1) }],
    labels: [{ id: 'L_1', name: 'enhancement', color: '84b6eb', description: 'New feature' }],
  },
  timeline: {
    items: [{ kind: 'commit', oid: '1'.repeat(40), short: '1111111', headline: 'Add the widget', author: 'dev-one', createdAt: iso(500), checks: 'SUCCESS' }, message(), { kind: 'event', type: 'labeled', actor: 'dev-one', createdAt: iso(200), label: { name: 'enhancement', color: '84b6eb' } }],
    hasNextPage: false,
    endCursor: null,
  },
  threads: [],
};

export const COMMITS = {
  ok: true,
  totalCount: 2,
  truncated: false,
  commits: [
    { oid: '2'.repeat(40), short: '2222222', headline: 'Fix the widget', author: 'dev-one', avatar: avatar(1), date: iso(100), checks: 'SUCCESS', url: 'https://github.com/acme/widgets/commit/2', body: '' },
    { oid: '1'.repeat(40), short: '1111111', headline: 'Add the widget', author: 'dev-one', avatar: avatar(1), date: iso(500), checks: 'SUCCESS', url: 'https://github.com/acme/widgets/commit/1', body: 'Longer text.' },
  ],
};

export const CHECKS = {
  ok: true,
  headOid: HEAD_OID,
  rollup: 'FAILURE',
  summary: { pass: 1, fail: 1, pending: 0, skipped: 0, cancelled: 0 },
  checks: [
    { id: 501, name: 'build', group: 'CI', bucket: 'pass', status: 'COMPLETED', actions: true, runId: 900, title: 'Build', event: 'pull_request', startedAt: iso(30), completedAt: iso(27), required: true, url: 'https://github.com/acme/widgets/actions/runs/900' },
    { id: 502, name: 'test', group: 'CI', bucket: 'fail', status: 'COMPLETED', actions: true, runId: 900, title: 'Test', event: 'pull_request', startedAt: iso(30), completedAt: iso(26), required: false, url: 'https://github.com/acme/widgets/actions/runs/900' },
  ],
};

export const THREAD_CONVERSATION = {
  ...CONVERSATION,
  timeline: { ...CONVERSATION.timeline, items: [message({ kind: 'review', id: 'PRR_1', state: 'COMMENTED', body: '', submittedAt: iso(250) })] },
  threads: [
    {
      id: 'PRRT_1',
      path: 'src/widget.js',
      line: 12,
      resolved: false,
      outdated: false,
      resolvedBy: null,
      reviewId: 'PRR_1',
      can: { resolve: true, unresolve: false, reply: true },
      diffHunk: '@@ -1,2 +1,3 @@\n a\n+b',
      comments: [message({ kind: 'review-comment', id: 'PRRC_1', body: 'Rename this', bodyHtml: '<p>Rename this</p>' })],
    },
  ],
};

export type Results = Record<string, unknown>;

/** Every answer is a fresh copy: the view changes what it is given (a reaction toggled in place). */
export const clone = <T>(value: T): T => unchecked<T>(JSON.parse(JSON.stringify(value)));

/** The window.api answers; `override` replaces some. A merge takes the pull request off the open list. */
export function answers(override: Results = {}): Results {
  let items: unknown[] = [LIST_PR];
  return {
    getPullRequests: () => Promise.resolve({ ok: true, repo: REPO_INFO, items, totalCount: items.length, remote: 'origin', remotes: [{ name: 'origin', slug: 'acme/widgets' }] }),
    getPullRequestConversation: () => Promise.resolve(clone(CONVERSATION)),
    getPullRequestCommits: () => Promise.resolve(clone(COMMITS)),
    getPullRequestChecks: () => Promise.resolve(clone(CHECKS)),
    getPullRequestViewed: () => Promise.resolve({ ok: true, viewed: {} }),
    checkAgentLanding: () => Promise.resolve({ ok: true }),
    renderPullRequestMarkdown: (_p: string, _r: string, opts: { text?: string }) => Promise.resolve({ ok: true, html: `<p>Rendered: <strong>${String(opts.text)}</strong></p>` }),
    editPullRequest: (_p: string, _r: string, opts: { kind?: string }) => Promise.resolve({ ok: true, message: `Done: ${opts.kind}.` }),
    runPullRequestAction: (_p: string, _r: string, opts: { action?: string }) => {
      if (opts.action === 'merge') items = [];
      return Promise.resolve({ ok: true, message: `Done: ${opts.action}.` });
    },
    ...override,
  };
}

export interface View {
  fake: { take(): { method: string; args: unknown[] }[]; setResult(method: string, result: unknown): void };
  errors?: Error[];
  html(selector?: string): string;
  click(selector: string): Promise<unknown>;
  input(selector: string, value: string): Promise<unknown>;
  change(selector: string, value?: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: Record<string, unknown>): Promise<unknown>;
  tick(ms: number): Promise<void>;
  run(fn: (win: Record<string, unknown> & { document: Document }) => unknown): Promise<unknown>;
  unmount(): Promise<void>;
}

function maybe(view: View, selector: string): string | null {
  try {
    return view.html(selector);
  } catch {
    return null;
  }
}

/** The detail and what surrounds it: the row, the notice, the dialog on top, the api calls since the last shot. */
export function shot(view: View, step: string) {
  return {
    step,
    html: maybe(view, '.pr-detail'),
    rowHtml: maybe(view, '.pr-row'),
    noticeHtml: maybe(view, '#pr-notice'),
    dialogHtml: maybe(view, '.gg-dialog-overlay'),
    // The list itself, when no row is left in it (a merged pull request leaves the open list).
    listHtml: maybe(view, '.pr-row') ? null : maybe(view, '#pr-list'),
    calls: view.fake.take(),
  };
}
