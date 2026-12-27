// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the component tests of the Issues view share: a faked window.api, the seam the page fills (pageDeps), a
// real controller with its state filled by hand, the fixtures of an issue, and a render that follows the controller.
import { act, render, type RenderResult } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { IssuesController } from '../src/renderer/views/issues/controller';
import type { IssueCtx } from '../src/renderer/views/issues/issue-actions';
import { resetIssuesTabState } from '../src/renderer/views/issues/model';
import type { Issue, IssueDetail, IssueHead, IssuesRepoData, Message, TimelineEvent } from '../src/renderer/views/issues/model';
import type { MenuItem } from '../src/renderer/ui/menu-model';
import { pageDeps } from '../src/renderer/views/issues/page-deps';
import type { IssuesRepository } from '../src/renderer/views/issues/page-deps';

export const PROJECT = { id: 'p1' };
export const PATH = '/code/widgets';
export const NWO = 'acme/widgets';
export const URL_OF = (number: number): string => `https://github.com/${NWO}/issues/${number}`;

export const message = (id: string, extra: Partial<Message> = {}): Message => ({
  kind: 'comment',
  id,
  url: `${URL_OF(7)}#${id}`,
  author: 'ann',
  avatar: null,
  association: 'NONE',
  body: 'Hello',
  bodyHtml: '<p>Hello</p>',
  createdAt: '2026-01-01T00:00:00Z',
  editedAt: null,
  mine: false,
  can: { update: true, delete: true, minimize: true, react: true },
  minimized: null,
  reactions: [],
  ...extra,
});

export type HeadExtra = Partial<Omit<IssueHead, 'can'>> & { can?: Partial<IssueHead['can']> };

export const head = (extra: HeadExtra = {}): IssueHead => {
  const { can, ...rest } = extra;
  return {
    id: 'I1',
    number: 7,
    title: 'Fix the cart',
    url: URL_OF(7),
    state: 'OPEN',
    stateReason: null,
    locked: false,
    lockReason: null,
    pinned: false,
    createdAt: '2026-01-01T00:00:00Z',
    closedAt: null,
    message: message('I1', { body: 'The cart breaks', bodyHtml: '<p>The cart breaks</p>' }),
    commentCount: 2,
    labels: [],
    assignees: [],
    milestone: null,
    participants: { totalCount: 0, items: [] },
    can: { update: true, close: true, reopen: true, react: true, label: true, delete: true, write: true, ...can },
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

export const issue = (number: number, extra: Partial<Issue> = {}): Issue => ({
  id: `i${number}`,
  number,
  title: `Issue ${number}`,
  url: URL_OF(number),
  state: 'OPEN',
  stateReason: null,
  createdAt: '2026-01-01T00:00:00Z',
  closedAt: null,
  updatedAt: null,
  pinned: false,
  author: 'ann',
  authorAvatar: null,
  comments: 0,
  labels: [],
  assignees: [],
  milestone: null,
  ...extra,
});

export const timeline = (items: IssueDetail['items'] = [], extra: Record<string, unknown> = {}) => ({
  items,
  totalCount: items.length,
  hasNextPage: false,
  endCursor: null,
  ...extra,
});

const untouched = { ...pageDeps };

type Fn = Mock<(...args: unknown[]) => Promise<unknown>>;

export interface World {
  api: { [name in 'getIssues' | 'getIssue' | 'getIssueCandidates' | 'getIssueTemplates' | 'editIssue' | 'renderPullRequestMarkdown' | 'getProjectPlan' | 'writeClipboard' | 'openWebWindow' | 'openExternal']: Fn };
  deps: { startMenu: Mock; openHere: Mock; saveRemote: Mock };
  repositories: IssuesRepository[];
}

/** A stand-in for a method of window.api that answers `value`. */
const answering = (value: unknown): Fn => vi.fn<(...args: unknown[]) => Promise<unknown>>(() => Promise.resolve(value));

/** A fake window.api and a filled pageDeps: call it in beforeEach, and tearDownWorld in afterEach. */
export function setUpWorld(): World {
  resetIssuesTabState();
  const api: World['api'] = {
    getIssues: answering({ ok: true, nameWithOwner: NWO, items: [] }),
    getIssue: answering({ ok: true, issue: head(), timeline: timeline() }),
    getIssueCandidates: answering({ ok: true, items: [] }),
    getIssueTemplates: answering({ ok: true, templates: [] }),
    editIssue: answering({ ok: true }),
    renderPullRequestMarkdown: answering({ ok: true, html: '<p>rendered</p>' }),
    getProjectPlan: answering({ links: [] }),
    writeClipboard: answering(undefined),
    openWebWindow: answering(undefined),
    openExternal: answering(undefined),
  };
  Object.assign(window, { api: api });
  const repositories: IssuesRepository[] = [{ path: PATH }];
  const deps = { startMenu: vi.fn(), openHere: vi.fn(), saveRemote: vi.fn() };
  Object.assign(pageDeps, {
    repoPaths: () => repositories.map((repo) => repo.path),
    loadRepositories: (_project: unknown, holder: { repositories: IssuesRepository[] | null }) => {
      holder.repositories = repositories;
      return Promise.resolve();
    },
    savedRemote: () => null,
    Badge: ({ itemText }: { itemText: string }) => <span className="badge">{itemText}</span>,
    ...deps,
  });
  return { api, deps, repositories };
}

export function tearDownWorld(): void {
  Object.assign(pageDeps, untouched);
  resetIssuesTabState();
}

/** Markup as the DOM writes it back (self-closing tags become pairs). */
export function domHtml(html: string): string {
  return new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
}

export const flush = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

export interface Rig {
  ctl: IssuesController;
  data: IssuesRepoData;
  repo: IssuesRepository;
}

/** A real controller of the project, ready, with the repository's data as a read list leaves it. */
export function makeCtl(extra: Partial<IssuesRepoData> = {}): Rig {
  const ctl = new IssuesController(PROJECT);
  const repo = { path: PATH };
  ctl.state.repositories = [repo];
  ctl.ready = true;
  const data = ctl.repoData(PATH);
  Object.assign(data, { nameWithOwner: NWO, repoId: 'R1', loadedAt: Date.now(), ...extra });
  return { ctl, data, repo };
}

/** The context of the open issue's page, its detail holding `head` (and what `detail` sets). */
export function ctxOf(ctl: IssuesController, extra: { head?: HeadExtra; detail?: Partial<IssueDetail> } = {}): IssueCtx {
  const issueHead = head(extra.head);
  const detail = ctl.detailOf(PATH, issueHead.number);
  Object.assign(detail, { head: issueHead, ...extra.detail });
  return { ctl, path: PATH, number: issueHead.number, detail, head: issueHead };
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
