// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the detail.coverage-*.test.tsx files share: a pull request open in the Pull Requests view
// (its tab state, its row in the page's body, <PrDetail> rendered in it), the window.api stub, the
// page seams (page-deps.ts) pointed at stubs, and the fixtures of the conversation, the commits,
// the checks and the files. Nothing here asserts: the tests do.
import { act, fireEvent, render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import { prRepoState, prTabState } from '../src/renderer/views/pull-requests/tab';
import type { Pr, PrRepoData, PrTabState, Project } from '../src/renderer/views/pull-requests/tab';
import { PrDetail, prdContext, prdState } from '../src/renderer/views/pull-requests/detail';
import type { ConversationEntry, DetailCtx, DetailState } from '../src/renderer/views/pull-requests/detail';
import type { PrMessage } from '../src/renderer/views/pull-requests/conversation';
import { pageDeps, pageHas } from '../src/renderer/views/pull-requests/page-deps';
import { partly, unchecked } from './stand-in';
import { callable, byName, callsOf } from './must';

export const REPO = '/work/demo-repo';
export const PROJECT_BASE: Project = { id: 'cov', name: 'demo', root: REPO, folders: [{ path: REPO }] };
export const HEAD_OID = 'a'.repeat(40);

let counter = 0;

/** A pull request as the list has it. */
export function listPr(extra: Record<string, unknown> = {}): Pr {
  return {
    id: 'PR_7',
    number: 7,
    title: 'Add widgets',
    state: 'OPEN',
    isDraft: false,
    author: 'dev-one',
    head: 'feature/widgets',
    base: 'main',
    createdAt: '2026-01-10T00:00:00Z',
    changedFiles: 2,
    comments: 1,
    commitCount: 2,
    headOid: HEAD_OID,
    crossRepository: false,
    url: 'https://github.com/acme/widgets/pull/7',
    viewerDidAuthor: false,
    viewerCanUpdate: true,
    viewerCanClose: true,
    ...extra,
  };
}

/** A comment of the timeline. */
export function comment(extra: Record<string, unknown> = {}): PrMessage {
  const base = {
    kind: 'comment',
    id: 'IC_1',
    url: 'https://github.com/acme/widgets/pull/7#issuecomment-1',
    author: 'dev-two',
    avatar: null,
    association: 'MEMBER',
    body: 'Looks good',
    bodyHtml: '<p>Looks good</p>',
    createdAt: '2026-01-10T01:00:00Z',
    editedAt: null,
    can: { update: true, delete: true, minimize: true, react: true },
    minimized: null,
    reactions: [],
  };
  return { ...base, ...extra };
}

/** What the conversation tab holds once read. */
export function conversationEntry(extra: Record<string, unknown> = {}, head: Record<string, unknown> = {}): ConversationEntry {
  return {
    pr: {
      id: 'PR_7',
      author: 'dev-one',
      avatar: null,
      association: 'OWNER',
      state: 'OPEN',
      body: 'Adds widgets.',
      bodyHtml: '<p>Adds widgets.</p>',
      createdAt: '2026-01-10T00:00:00Z',
      comments: 1,
      commitCount: 2,
      checks: 'SUCCESS',
      reviewDecision: 'REVIEW_REQUIRED',
      mergeable: 'MERGEABLE',
      mergeStateStatus: 'CLEAN',
      headOid: HEAD_OID,
      mine: false,
      pendingReviewId: null,
      can: { update: true, assign: true, label: true, updateBranch: false, close: true, reopen: false },
      reviewers: [{ kind: 'user', login: 'dev-two', avatar: null, state: 'REQUESTED' }],
      assignees: [{ login: 'dev-one', avatar: null }],
      labels: [{ id: 'L_1', name: 'enhancement', color: '84b6eb' }],
      url: 'https://github.com/acme/widgets/pull/7',
      ...head,
    },
    items: [comment()],
    threads: [],
    hasNextPage: false,
    endCursor: null,
    loadedAt: Date.now(),
    ...extra,
  };
}

export function thread(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'PRRT_1',
    path: 'src/widget.js',
    line: 12,
    resolved: false,
    outdated: false,
    resolvedBy: null,
    reviewId: 'PRR_1',
    can: { resolve: true, unresolve: false, reply: true },
    diffHunk: '@@ -1,2 +1,3 @@\n a\n+b',
    comments: [comment({ kind: 'review-comment', id: 'PRRC_1', body: 'Rename this', bodyHtml: '<p>Rename this</p>' })],
    ...extra,
  };
}

export const COMMITS_ENTRY = {
  list: [
    { oid: '2'.repeat(40), short: '2222222', headline: 'Fix the widget', author: 'dev-one', avatar: null, date: '2026-01-10T02:00:00Z', checks: 'SUCCESS', url: 'https://github.com/acme/widgets/commit/2', body: '' },
    { oid: '1'.repeat(40), short: '1111111', headline: 'Add the widget', author: 'dev-one', avatar: null, date: '2026-01-10T01:00:00Z', checks: 'SUCCESS', url: 'https://github.com/acme/widgets/commit/1', body: 'More.' },
  ],
  totalCount: 2,
  truncated: false,
};

export function checksEntry(buckets: string[] = ['pass', 'fail']): Record<string, unknown> {
  return {
    list: buckets.map((bucket, i) => ({
      id: 500 + i,
      name: `job-${i}`,
      group: 'CI',
      bucket,
      status: 'COMPLETED',
      actions: true,
      runId: 900,
      title: `Job ${i}`,
      event: 'pull_request',
      startedAt: '2026-01-10T03:00:00Z',
      completedAt: '2026-01-10T03:02:00Z',
      required: i === 0,
      url: `https://github.com/acme/widgets/actions/runs/900/job/${500 + i}`,
    })),
    summary: { pass: 1, fail: 1, pending: 0, skipped: 0, cancelled: 0 },
    rollup: 'FAILURE',
    headOid: HEAD_OID,
    loadedAt: Date.now(),
  };
}

const API_NAMES = [
  'getPullRequests',
  'getPullRequestConversation',
  'getPullRequestCommits',
  'getPullRequestChecks',
  'getPullRequestViewed',
  'getPullRequestCommitFiles',
  'getPullRequestFiles',
  'getPullRequestFileDiff',
  'getPullRequestJobLog',
  'getPullRequestBranches',
  'getPullRequestCandidates',
  'editPullRequest',
  'runPullRequestAction',
  'renderPullRequestMarkdown',
  'writeClipboard',
  'openExternal',
] as const;

type Api = Record<(typeof API_NAMES)[number], ReturnType<typeof vi.fn>>;

/** What a call answers when a test gives it nothing: the list is never read for real here. */
const DEFAULT_ANSWERS: Record<string, unknown> = { getPullRequests: { ok: false, error: 'The list is not read in this test.' } };

/** The calls window.api answers, each a spy; `answers` replace the default `{ ok: true }` (a function answers each call). */
export function installApi(answers: Record<string, unknown> = {}): Api {
  const spy = (name: string): ReturnType<typeof vi.fn> => {
    const given = name in answers ? answers[name] : DEFAULT_ANSWERS[name];
    return typeof given === 'function' ? vi.fn(callable(given)) : vi.fn(() => Promise.resolve(given ?? { ok: true }));
  };
  const api = partly<Api>(Object.fromEntries(API_NAMES.map((name) => [name, spy(name)])));
  Object.assign(window, { api: api });
  return api;
}

export type Seams = { showContextMenu: ReturnType<typeof vi.fn>; openActionsRun: ReturnType<typeof vi.fn> };

/** Points the page seams at stubs that put the view on screen: Git, Pull Requests, the icons as `<i data-icon>`. */
export function installSeams(project: Project): { restore(): void } & Seams {
  const saved = { ...pageDeps };
  const savedHas = { ...pageHas };
  const seams: Seams = { showContextMenu: vi.fn(), openActionsRun: vi.fn() };
  Object.assign(pageDeps, {
    PICONS: () => new Proxy({}, { get: (_t, name: string) => (size?: number) => `<i data-icon="${name}" data-size="${size ?? ''}"></i>` }),
    showContextMenu: seams.showContextMenu,
    openActionsRun: seams.openActionsRun,
    selectedProject: () => project,
    projectTab: () => 'git',
    projectGitView: () => 'pulls',
  });
  return {
    ...seams,
    restore: () => {
      Object.assign(pageDeps, saved);
      Object.assign(pageHas, savedHas);
    },
  };
}

export type Opened = {
  project: Project;
  state: PrTabState;
  data: PrRepoData;
  d: DetailState;
  pr: Pr;
  ctx: DetailCtx;
  api: Api;
  seams: Seams;
  body: HTMLElement;
  detail: HTMLElement;
  rerender(pr?: Pr): void;
  cleanup(): void;
};

type OpenOptions = {
  tab?: string;
  pr?: Pr;
  api?: Record<string, unknown>;
  conversation?: ConversationEntry | null;
  commits?: unknown;
  checks?: unknown;
  viewed?: unknown;
  files?: Record<string, unknown> | null;
  state?: (state: PrTabState, data: PrRepoData) => void;
  render?: boolean;
};

/** The state of the pull request's tabs as a test gives it (what is not given is not read yet). */
function presetTabs(d: DetailState, data: PrRepoData, options: OpenOptions): void {
  d.tab = options.tab ?? 'conversation';
  const preset = byName(d);
  if (options.conversation !== null) preset.conversation = options.conversation ?? conversationEntry();
  if (options.commits !== undefined) preset.commits = options.commits;
  if (options.checks !== undefined) preset.checks = options.checks;
  preset.viewed = options.viewed ?? { map: {}, loadedAt: Date.now() };
  for (const [key, entry] of Object.entries(options.files ?? {})) data.files.set(key, unchecked(entry));
}

/** The page's body with the row of the pull request, as the list draws it. */
function pageBody(number: number): { body: HTMLElement; item: HTMLElement; detail: HTMLElement } {
  const body = document.createElement('div');
  body.id = 'git-workspace-view';
  const list = body.appendChild(document.createElement('div'));
  list.id = 'pr-list';
  const item = list.appendChild(document.createElement('div'));
  item.className = 'pr-item';
  item.setAttribute('data-pr', String(number));
  const detail = item.appendChild(document.createElement('div'));
  detail.className = 'pr-detail';
  document.body.appendChild(body);
  return { body, item, detail };
}

/** An open pull request: the row in the page's body, the state, the api, <PrDetail> rendered in its `.pr-detail`. */
export function openDetail(options: OpenOptions = {}): Opened {
  counter += 1;
  const project: Project = { ...PROJECT_BASE, id: `cov-${counter}` };
  const api = installApi(options.api);
  const seamsKit = installSeams(project);
  const pr = options.pr ?? listPr();
  const state = prTabState(project.id);
  state.repositories = [{ path: REPO }];
  state.selectedRepo = REPO;
  const data = prRepoState(project.id, state, REPO);
  data.open = { repo: { nameWithOwner: 'acme/widgets' }, items: [pr], totalCount: 1, truncated: false };
  data.expanded.add(pr.number);
  const d = prdState(data, pr);
  presetTabs(d, data, options);
  options.state?.(state, data);
  const { body, item, detail } = pageBody(pr.number);
  const ctx = prdContext(project, state, REPO, { item, pr });
  let result: { rerender(tree: ReactElement): void; unmount(): void } | null = null;
  const draw = (shown: Pr): void => {
    const tree = <PrDetail project={project} state={state} repoPath={REPO} pr={shown} />;
    if (result) result.rerender(tree);
    else result = render(tree, { container: detail });
  };
  if (options.render !== false)
    act(() => {
      draw(pr);
    });
  const cleanup = (): void => {
    result?.unmount();
    body.remove();
    seamsKit.restore();
  };
  return {
    project,
    state,
    data,
    d,
    pr,
    ctx,
    api,
    seams: seamsKit,
    body,
    detail,
    rerender: (next) => {
      act(() => {
        draw(next ?? pr);
      });
    },
    cleanup,
  };
}

/** Lets what is asked of the api, and what its answers paint, settle. */
export async function settle(ms = 0): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, ms));
  });
}

export const all = <E extends Element = HTMLElement>(selector: string, root: ParentNode = document): E[] => [...root.querySelectorAll<E>(selector)];
export const one = (selector: string, root: ParentNode = document): HTMLElement => {
  const found = root.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`No element for ${selector}`);
  return found;
};

/** A click, and what its handler started up to its first await. */
export async function clickOn(target: Element): Promise<void> {
  await act(async () => {
    fireEvent.click(target);
    await Promise.resolve();
  });
}

/** The third argument of every call a spy got (the options of a window.api call). */
export const optionsOf = (spy: ReturnType<typeof vi.fn>): unknown[] => callsOf(spy).map((call) => call[2]);

/** What was asked of editPullRequest, in order. */
export const editsOf = (o: Opened): unknown[] => optionsOf(o.api.editPullRequest);
