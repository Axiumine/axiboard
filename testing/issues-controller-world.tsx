// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the Issues view's controller share: a canned window.api, a page-deps made of stand-ins, the
// repositories of the project, and the fixtures of an issue and of a page of them.
import { afterEach, beforeEach, vi } from 'vitest';
import type { Mock } from 'vitest';
import { IssuesController } from '../src/renderer/views/issues/controller';
import { resetIssuesTabState } from '../src/renderer/views/issues/model';
import type { Issue, IssuesAnswer } from '../src/renderer/views/issues/model';
import { pageDeps } from '../src/renderer/views/issues/page-deps';
import type { IssuesRepository } from '../src/renderer/views/issues/page-deps';

const untouched = { ...pageDeps };
export const project = { id: 'p1' };
export const PATH = '/code/widgets';

export const issue = (number: number): Issue => ({
  id: `I_${number}`,
  number,
  title: `Issue ${number}`,
  url: `https://github.com/acme/widgets/issues/${number}`,
  state: 'OPEN',
  stateReason: null,
  createdAt: null,
  closedAt: null,
  updatedAt: null,
  pinned: false,
  author: 'ann',
  authorAvatar: null,
  comments: 0,
  labels: [],
  assignees: [],
  milestone: null,
});

export const page = (items: Issue[], extra: Partial<IssuesAnswer> = {}): IssuesAnswer => ({
  ok: true,
  nameWithOwner: 'acme/widgets',
  repoId: 'R_1',
  items,
  totalCount: items.length,
  openCount: items.length,
  closedCount: 2,
  hasNextPage: false,
  endCursor: null,
  ...extra,
});

type Fn = Mock<(...args: unknown[]) => unknown>;
type GetIssues = (project: string, path: string, query: Record<string, unknown>) => unknown;

export const api: { getIssues: Mock<GetIssues>; getIssue: Fn; getIssueTemplates: Fn; getProjectPlan: Fn } = {
  getIssues: vi.fn<GetIssues>(),
  getIssue: vi.fn(),
  getIssueTemplates: vi.fn(),
  getProjectPlan: vi.fn(),
};
export const deps = {
  loadRepositories: vi.fn<(project: unknown, holder: { repositories: unknown }) => Promise<void>>(),
  repoPaths: vi.fn<() => string[]>(),
  savedRemote: vi.fn<(...args: unknown[]) => string | null>(),
  saveRemote: vi.fn<(...args: unknown[]) => void>(),
};
/** The repositories the stand-ins answer with: a test sets them. */
export const world: { repositories: IssuesRepository[] } = { repositories: [] };

/** Registers the hooks of a test file: a fresh state and fresh stand-ins before each test, all put back after it. */
export function setUpIssuesControllerWorld(): void {
  beforeEach(() => {
    resetIssuesTabState();
    vi.resetAllMocks();
    world.repositories = [{ path: PATH }];
    Object.assign(window, { api: api });
    api.getIssues.mockResolvedValue(page([issue(1)]));
    api.getIssue.mockResolvedValue({ ok: true });
    api.getIssueTemplates.mockResolvedValue({ ok: true, templates: [] });
    api.getProjectPlan.mockResolvedValue({ links: [] });
    deps.repoPaths.mockImplementation(() => world.repositories.map((repo) => repo.path));
    deps.loadRepositories.mockImplementation((_project, holder) => {
      holder.repositories = world.repositories;
      return Promise.resolve();
    });
    deps.savedRemote.mockReturnValue(null);
    Object.assign(pageDeps, deps);
  });

  afterEach(() => {
    Object.assign(pageDeps, untouched);
  });
}

export const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** A controller whose repositories are already read. */
export function shown(extra: Partial<IssuesRepository> = {}): IssuesController {
  world.repositories = [{ path: PATH, ...extra }];
  const ctl = new IssuesController(project);
  ctl.state.repositories = world.repositories;
  return ctl;
}

export const lastQuery = (): Record<string, unknown> | undefined => api.getIssues.mock.lastCall?.[2];
