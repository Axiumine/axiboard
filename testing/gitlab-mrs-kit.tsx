// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the component tests of the GitLab Merge Requests view share: a faked window.api, the seam the page fills (pageDeps), a real
// controller with its state filled by hand, the fixtures of a merge request, and a render that follows the controller.
import { act, render, type RenderResult } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { resetGitlabTabStates } from '../src/renderer/views/gitlab/model';
import type { GitlabTarget } from '../src/renderer/views/gitlab/model';
import { pageDeps } from '../src/renderer/views/gitlab/page-deps';
import { MrsController, resetMrsControllers } from '../src/renderer/views/gitlab/mrs/controller';
import type { MrCtx } from '../src/renderer/views/gitlab/mrs/mr-actions';
import { emptyDetail } from '../src/renderer/views/gitlab/mrs/model';
import type { Approvals, CommitView, FileView, JobView, Label, Mergeability, MrDetail, MrHead, MrRow, MrsData, NoteView, Person, PipelineView, TimelineItem } from '../src/renderer/views/gitlab/mrs/model';
import type { MenuItem } from '../src/renderer/ui/menu-model';

export const PROJECT = { id: 'p1' };
export const PATH = '/code/widgets';
export const FULL = 'acme/widgets';
export const URL_OF = (iid: number): string => `https://gitlab.com/${FULL}/-/merge_requests/${iid}`;

export const TARGET: GitlabTarget = { remote: 'origin', host: 'gitlab.com', path: FULL, remotes: [{ name: 'origin', host: 'gitlab.com', slug: FULL }] };

export const ann: Person = { id: 7, username: 'ann', name: 'Ann Lee', avatar: null };
export const bob: Person = { id: 8, username: 'bob', name: 'Bob Ray', avatar: 'https://gitlab.com/b.png' };
export const bug: Label = { name: 'bug', color: 'd9534f', description: 'Broken' };

export const ok: Mergeability = { code: 'mergeable', text: 'Ready to merge', tone: 'ok' };

export const row = (iid: number, extra: Partial<MrRow> = {}): MrRow => ({
  iid,
  id: 900 + iid,
  title: `Merge request ${iid}`,
  url: URL_OF(iid),
  state: 'opened',
  draft: false,
  ref: `${FULL}!${iid}`,
  author: ann,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
  mergedAt: null,
  closedAt: null,
  labels: [],
  assignees: [],
  reviewers: [],
  milestone: null,
  sourceBranch: 'feat/x',
  targetBranch: 'main',
  comments: 0,
  upvotes: 0,
  hasConflicts: false,
  mergeability: ok,
  pipeline: null,
  approval: null,
  sha: 'a'.repeat(40),
  ...extra,
});

export const head = (extra: Partial<MrHead> = {}): MrHead => ({
  ...row(12),
  description: 'Adds **widgets**.',
  mergeWhenPipelineSucceeds: false,
  squash: false,
  removeSourceBranch: false,
  changesCount: 2,
  divergedCommits: 0,
  rebaseInProgress: false,
  mergeError: null,
  blockingDiscussionsResolved: true,
  locked: false,
  mergedBy: null,
  closedBy: null,
  canMerge: true,
  subscribed: false,
  ...extra,
});

export const note = (id: number, extra: Partial<NoteView> = {}): NoteView => ({
  id,
  author: bob,
  createdAt: '2026-01-02T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
  edited: false,
  body: `Note ${id}`,
  mine: false,
  resolvable: false,
  resolved: false,
  ...extra,
});

export const comment = (id: number, extra: Partial<NoteView> = {}): TimelineItem => ({ kind: 'note', id: `n${id}`, discussionId: `d${id}`, note: note(id, extra) });

export const event = (type: string, body = 'approved this merge request', extra: Partial<Extract<TimelineItem, { kind: 'event' }>> = {}): TimelineItem => ({
  kind: 'event',
  id: `e-${type}`,
  type,
  actor: bob,
  createdAt: '2026-01-03T00:00:00Z',
  body,
  ...extra,
});

export const thread = (id: string, notes: NoteView[], extra: Partial<Extract<TimelineItem, { kind: 'thread' }>> = {}): TimelineItem => ({
  kind: 'thread',
  id,
  resolvable: true,
  resolved: false,
  resolvedBy: null,
  resolvedAt: null,
  notes,
  position: null,
  ...extra,
});

export const approvals = (extra: Partial<Approvals> = {}): Approvals => ({ approved: false, required: 0, left: 0, approvedBy: [], userHasApproved: false, userCanApprove: true, ...extra });

export const commit = (sha: string, extra: Partial<CommitView> = {}): CommitView => ({ sha, shortId: sha.slice(0, 8), title: `Commit ${sha.slice(0, 2)}`, message: 'Body', authorName: 'Ann', authoredAt: '2026-01-01T00:00:00Z', url: `https://gitlab.com/c/${sha}`, ...extra });

export const file = (path: string, extra: Partial<FileView> = {}): FileView => ({ path, oldPath: path, status: 'modified', diff: '@@ -1 +1 @@\n-a\n+b', insertions: 1, deletions: 1, tooLarge: false, collapsed: false, ...extra });

export const pipeline = (id: number, extra: Partial<PipelineView> = {}): PipelineView => ({
  id,
  status: 'success',
  url: `https://gitlab.com/p/${id}`,
  iid: id + 1000,
  ref: 'refs/merge-requests/12/merge',
  sha: 's',
  source: 'merge_request_event',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
  ...extra,
});

export const job = (id: number, extra: Partial<JobView> = {}): JobView => ({ id, name: `job-${id}`, stage: 'test', status: 'success', allowFailure: false, duration: 12.4, url: `https://gitlab.com/j/${id}`, ...extra });

const untouched = { ...pageDeps };

type Fn = Mock<(...args: unknown[]) => Promise<unknown>>;
type Name = 'getGitlabMergeRequests' | 'getGitlabMergeRequest' | 'getGitlabMergeRequestCandidates' | 'editGitlabMergeRequest' | 'checkAgentLanding' | 'allowAgentLanding' | 'getProjectPlan' | 'getOverlappingPulls' | 'getPullConflicts' | 'resolvePullConflicts' | 'writeClipboard' | 'openWebWindow' | 'openExternal';

export interface World {
  api: Record<Name, Fn>;
  deps: { startMenu: Mock; openHere: Mock };
}

const answering = (value: unknown): Fn => vi.fn<(...args: unknown[]) => Promise<unknown>>(() => Promise.resolve(value));

/** A fake window.api and a filled pageDeps: call it in beforeEach, and tearDownWorld in afterEach. */
export function setUpWorld(): World {
  resetGitlabTabStates();
  resetMrsControllers();
  const api = {
    getGitlabMergeRequests: answering({ ok: true, items: [], counts: { opened: 0, merged: 0, closed: 0, all: 0 }, nextPage: null }),
    getGitlabMergeRequest: answering({ ok: true, head: head(), timeline: { items: [], truncated: false, error: null }, approvals: null, me: 'ann' }),
    getGitlabMergeRequestCandidates: answering({ ok: true, items: [] }),
    editGitlabMergeRequest: answering({ ok: true }),
    checkAgentLanding: answering({ ok: true }),
    allowAgentLanding: answering({ ok: true }),
    getProjectPlan: answering({ links: [] }),
    getOverlappingPulls: answering({ ok: true, items: [], incomplete: false }),
    getPullConflicts: answering({ ok: true, files: [], more: 0 }),
    resolvePullConflicts: answering({ ok: true, branch: 'feat', commit: 'a'.repeat(40) }),
    writeClipboard: answering(undefined),
    openWebWindow: answering(undefined),
    openExternal: answering(undefined),
  } satisfies World['api'];
  Object.assign(window, { api: api });
  // The page's Markdown parser and sanitizer, as plain stand-ins: the text in a paragraph, and the HTML as it is.
  Object.assign(window, { marked: { parse: (text: string) => `<p>${text}</p>` }, DOMPurify: { sanitize: (html: string) => html } });
  const deps = { startMenu: vi.fn(), openHere: vi.fn() };
  Object.assign(pageDeps, {
    SessionBadge: ({ text }: { text: string }) => <span className="badge">{text}</span>,
    gitDiffLines: (diff: string, options: { filename: string }) => `<span data-file="${options.filename}">${diff.length}</span>`,
    ...deps,
  });
  return { api, deps };
}

export function tearDownWorld(): void {
  Object.assign(pageDeps, untouched);
  resetMrsControllers();
  resetGitlabTabStates();
  Reflect.deleteProperty(window, 'api');
  Reflect.deleteProperty(window, 'marked');
  Reflect.deleteProperty(window, 'DOMPurify');
}

export const flush = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

export interface Rig {
  ctl: MrsController;
  data: MrsData;
}

/** A real controller of the project, with the list's data as a read leaves it. */
export function makeCtl(extra: Partial<MrsData> = {}): Rig {
  const ctl = new MrsController(PROJECT, PATH, TARGET);
  Object.assign(ctl.data, { loadedAt: Date.now(), ...extra });
  return { ctl, data: ctl.data };
}

/** The context of the open merge request's page, its detail holding `head` (and what `detail` sets). */
export function ctxOf(ctl: MrsController, extra: { head?: Partial<MrHead>; detail?: Partial<MrDetail> } = {}): MrCtx {
  const mr = head(extra.head);
  const detail = ctl.detailOf(mr.iid);
  Object.assign(detail, { head: mr, me: 'ann' }, extra.detail);
  return { ctl, iid: mr.iid, detail, head: mr };
}

export { emptyDetail };

function Live({ ctl, view }: Readonly<{ ctl: MrsController; view: () => ReactElement }>): ReactElement {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  return view();
}

/** Renders `view`, and draws it again whenever the controller bumps. */
export const renderLive = (ctl: MrsController, view: () => ReactElement): RenderResult => render(<Live ctl={ctl} view={view} />);

/** The rows the last menu shown through the mocked showContextMenu had. */
export const menuOf = (show: Mock): MenuItem[] => (show.mock.lastCall?.[0] as MenuItem[] | undefined) ?? [];

/** What a row of a menu says: its label, its heading, or "-" for a separator. */
export const menuText = (item: MenuItem): string => (item.sep ? '-' : (item.label ?? item.head ?? ''));

/** The row of the last menu with this label. */
export const menuEntry = (show: Mock, label: string): MenuItem => menuOf(show).find((item) => item.label === label) ?? {};
