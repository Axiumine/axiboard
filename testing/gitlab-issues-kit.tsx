// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the component tests of the GitLab Issues view share: a faked window.api, the seam the page fills (pageDeps), a real
// controller with its state filled by hand, the fixtures of an issue, and a render that follows the controller.
import { act, render, type RenderResult } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import type { MenuItem } from '../src/renderer/ui/menu-model';
import { IssuesController, resetIssuesControllers } from '../src/renderer/views/gitlab/issues/controller';
import type { IssueCtx } from '../src/renderer/views/gitlab/issues/issue-actions';
import type { Issue, IssueDetail, IssueHead, IssuesTarget, Message, TimelineEvent } from '../src/renderer/views/gitlab/issues/model';
import { pageDeps } from '../src/renderer/views/gitlab/page-deps';
import type { GitlabRepository } from '../src/renderer/views/gitlab/page-deps';

export const PROJECT = { id: 'p1' };
export const PATH = '/code/widgets';
export const TARGET: IssuesTarget = { remote: 'origin', host: 'gitlab.com', path: 'acme/widgets' };
export const URL_OF = (number: number): string => `https://gitlab.com/acme/widgets/-/issues/${number}`;

export const message = (id: string, extra: Partial<Message> = {}): Message => ({
  kind: 'comment',
  id,
  url: `${URL_OF(7)}#note_${id}`,
  author: 'ann',
  authorName: 'Ann',
  avatar: null,
  body: 'Hello',
  createdAt: '2026-01-01T00:00:00Z',
  editedAt: null,
  mine: false,
  internal: false,
  can: { update: true, delete: true, react: true },
  reactions: [],
  ...extra,
});

export type HeadExtra = Partial<Omit<IssueHead, 'can'>> & { can?: Partial<IssueHead['can']> };

export const head = (extra: HeadExtra = {}): IssueHead => {
  const { can, ...rest } = extra;
  return {
    id: 'description',
    number: 7,
    title: 'Fix the cart',
    url: URL_OF(7),
    state: 'OPEN',
    locked: false,
    confidential: false,
    createdAt: '2026-01-01T00:00:00Z',
    closedAt: null,
    dueDate: null,
    weight: null,
    type: 'issue',
    reference: 'acme/widgets#7',
    message: message('description', { body: 'The cart breaks' }),
    commentCount: 2,
    labels: [],
    assignees: [],
    milestone: null,
    relatedMergeRequests: [],
    can: { update: true, close: true, reopen: true, react: true, write: true, delete: true, comment: true, ...can },
    ...rest,
  };
};

export const event = (type: string, extra: Partial<TimelineEvent> = {}): TimelineEvent => ({
  kind: 'event',
  type,
  actor: 'ann',
  createdAt: '2026-01-02T00:00:00Z',
  ...extra,
});

export const label = (name: string, color = 'd73a4a') => ({ id: name, name, color, textColor: 'ffffff', description: '', scoped: name.includes('::') });
export const person = (login: string, id = login) => ({ id, login, name: login.toUpperCase(), avatar: null });

export const issue = (number: number, extra: Partial<Issue> = {}): Issue => ({
  number,
  title: `Issue ${number}`,
  url: URL_OF(number),
  state: 'OPEN',
  createdAt: '2026-01-01T00:00:00Z',
  closedAt: null,
  updatedAt: null,
  author: 'ann',
  authorAvatar: null,
  comments: 0,
  upvotes: 0,
  mergeRequests: 0,
  confidential: false,
  locked: false,
  dueDate: null,
  weight: null,
  type: 'issue',
  labels: [],
  assignees: [],
  milestone: null,
  ...extra,
});

export const timeline = (items: IssueDetail['items'] = [], extra: Record<string, unknown> = {}) => ({ items, totalCount: items.length, nextPage: null, ...extra });

const untouched = { ...pageDeps };

type Fn = Mock<(...args: unknown[]) => Promise<unknown>>;

export interface World {
  api: { [name in 'getGitlabIssues' | 'getGitlabIssue' | 'getGitlabIssueCandidates' | 'getGitlabIssueTemplates' | 'editGitlabIssue' | 'getProjectPlan' | 'writeClipboard' | 'openWebWindow' | 'openExternal']: Fn };
  deps: { startMenu: Mock; openHere: Mock };
  repositories: GitlabRepository[];
}

/** A stand-in for a method of window.api that answers `value`. */
const answering = (value: unknown): Fn => vi.fn<(...args: unknown[]) => Promise<unknown>>(() => Promise.resolve(value));

/** A fake window.api and a filled pageDeps: call it in beforeEach, and tearDownWorld in afterEach. */
export function setUpWorld(): World {
  resetIssuesControllers();
  const api: World['api'] = {
    getGitlabIssues: answering({ ok: true, items: [], nextPage: null, openCount: 0, closedCount: 0, page: 1 }),
    getGitlabIssue: answering({ ok: true, issue: head(), timeline: timeline() }),
    getGitlabIssueCandidates: answering({ ok: true, items: [] }),
    getGitlabIssueTemplates: answering({ ok: true, templates: [] }),
    editGitlabIssue: answering({ ok: true }),
    getProjectPlan: answering({ links: [] }),
    writeClipboard: answering(undefined),
    openWebWindow: answering(undefined),
    openExternal: answering(undefined),
  };
  Object.assign(window, { api: api });
  const repositories: GitlabRepository[] = [{ path: PATH }];
  const deps = { startMenu: vi.fn(), openHere: vi.fn() };
  Object.assign(pageDeps, {
    repoPaths: () => repositories.map((repo) => repo.path),
    loadRepositories: (_project: unknown, holder: { repositories: GitlabRepository[] | null }) => {
      holder.repositories = repositories;
      return Promise.resolve();
    },
    SessionBadge: ({ text }: { text: string }) => <span className="badge">{text}</span>,
    ...deps,
  });
  return { api, deps, repositories };
}

export function tearDownWorld(): void {
  Object.assign(pageDeps, untouched);
  Reflect.deleteProperty(window, 'api');
  resetIssuesControllers();
}

export const flush = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** A real controller of the project's repository, opened on the project, its list as a read leaves it. */
export function makeCtl(extra: Partial<IssuesController['data']> = {}): IssuesController {
  const ctl = new IssuesController(PROJECT, PATH);
  Object.assign(ctl.data, { target: TARGET, loadedAt: Date.now(), ...extra });
  return ctl;
}

/** The context of the open issue's page, its detail holding `head` (and what `detail` sets). */
export function ctxOf(ctl: IssuesController, extra: { head?: HeadExtra; detail?: Partial<IssueDetail> } = {}): IssueCtx {
  const issueHead = head(extra.head);
  const detail = ctl.detailOf(issueHead.number);
  Object.assign(detail, { head: issueHead, ...extra.detail });
  return { ctl, target: TARGET, number: issueHead.number, detail, head: issueHead };
}

function Live({ ctl, view }: Readonly<{ ctl: IssuesController; view: () => ReactElement }>): ReactElement {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  return view();
}

/** Renders `view`, and draws it again whenever the controller bumps. */
export const renderLive = (ctl: IssuesController, view: () => ReactElement): RenderResult => render(<Live ctl={ctl} view={view} />);

/** The rows the last menu shown through the mocked showContextMenu had. */
export const menuOf = (show: Mock): MenuItem[] => (show.mock.lastCall?.[0] as MenuItem[] | undefined) ?? [];

/** What a row of a menu says: its label, its heading, or "-" for a separator. */
export function menuText(item: MenuItem): string {
  if (item.sep) return '-';
  return item.label ?? item.head ?? '';
}

/** The row of the last menu with this label. */
export const menuEntry = (show: Mock, label: string): MenuItem => menuOf(show).find((item) => item.label === label) ?? {};
