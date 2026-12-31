// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tab.coverage-*.test.tsx files share: the Pull Requests tab drawn into the page's body
// (renderProjectPullRequestsTab), the window.api stub, the page seams (page-deps.ts) pointed at
// stubs, and the fixtures of GitHub's answers. Nothing here asserts: the tests do.
import { act } from '@testing-library/react';
import { vi } from 'vitest';
import { pageDeps, pageHas } from '../src/renderer/views/pull-requests/page-deps';
import { renderProjectPullRequestsTab, prTabState } from '../src/renderer/views/pull-requests/tab';
import type { Pr, PrTabState, Project } from '../src/renderer/views/pull-requests/tab';
import { unmountIsland } from '../src/renderer/app/mount';
import { partly } from './stand-in';
import { callable } from './must';

export const REPO_A = '/work/demo-a';
export const REPO_B = '/work/demo-b';
export const HEAD_OID = 'b'.repeat(40);
export const REPO_INFO = {
  nameWithOwner: 'acme/widgets',
  url: 'https://github.com/acme/widgets',
  canWrite: true,
  mergeMethods: ['merge', 'squash', 'rebase'],
  defaultMethod: 'squash',
  deleteBranchOnMerge: true,
};

let counter = 0;

/** A pull request as GitHub's list gives it. */
export function pr(number: number, extra: Record<string, unknown> = {}): Pr {
  return {
    id: `PR_${number}`,
    number,
    title: `Change ${number}`,
    state: 'OPEN',
    isDraft: false,
    author: 'dev-one',
    head: `feature/f${number}`,
    base: 'main',
    createdAt: `2026-01-${String(20 - number).padStart(2, '0')}T00:00:00Z`,
    updatedAt: '2026-01-20T00:00:00Z',
    changedFiles: 2,
    comments: 0,
    headOid: HEAD_OID,
    crossRepository: false,
    url: `https://github.com/acme/widgets/pull/${number}`,
    viewerDidAuthor: false,
    viewerCanUpdate: true,
    viewerCanClose: true,
    ...extra,
  };
}

/** The answer of getPullRequests. */
export function listAnswer(items: Pr[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { ok: true, repo: REPO_INFO, items, totalCount: items.length, remote: 'origin', remotes: [{ name: 'origin', slug: 'acme/widgets' }], ...extra };
}

/** The answer of getPullRequestsPage. */
export function pageAnswer(items: Pr[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { ok: true, items, totalCount: items.length, hasNextPage: false, endCursor: null, ...extra };
}

const API_NAMES = [
  'getPullRequests',
  'getPullRequestsPage',
  'getPullRequestFiles',
  'getPullRequestTexts',
  'editPullRequest',
  'runPullRequestAction',
  'writeClipboard',
  'openWebWindow',
  'openExternal',
  'getPullRequestConversation',
  'getPullRequestCommits',
  'getPullRequestChecks',
  'checkAgentLanding',
  'allowAgentLanding',
  'getPullRequestViewed',
  'getPullRequestBranches',
  'getPullRequestFileDiff',
  'setChosenRemote',
] as const;

export type Api = Record<(typeof API_NAMES)[number], ReturnType<typeof vi.fn>>;

// No project of these tests asks a review before landing.
const UNSAID: Record<string, unknown> = { checkAgentLanding: { ok: true } };

/** window.api: each call a spy answering `answers[name]` (a function answers each call); `{ ok: false }` when none is given. */
export function installApi(answers: Record<string, unknown> = {}): Api {
  const spy = (name: string): ReturnType<typeof vi.fn> => {
    const given = answers[name];
    if (typeof given === 'function') return vi.fn(callable(given));
    return vi.fn(() => Promise.resolve(name in answers ? given : (UNSAID[name] ?? { ok: false, error: 'Not read in this test.' })));
  };
  const api = partly<Api>(Object.fromEntries(API_NAMES.map((name) => [name, spy(name)])));
  Object.assign(window, { api: api });
  return api;
}

export type Seams = {
  showContextMenu: ReturnType<typeof vi.fn>;
  openWebPagePanel: ReturnType<typeof vi.fn>;
  openActionsRun: ReturnType<typeof vi.fn>;
  restore(): void;
};

/** Points the page seams at stubs that put the tab on screen (Git, Pull Requests), over `repos`. */
export function installSeams(project: Project, repos: string[]): Seams {
  const saved = { ...pageDeps };
  const savedHas = { ...pageHas };
  const spies = { showContextMenu: vi.fn(), openWebPagePanel: vi.fn(), openActionsRun: vi.fn() };
  Object.assign(pageDeps, {
    PICONS: () => new Proxy({}, { get: (_t, name: string) => (size?: number) => `<i data-icon="${name}" data-size="${size ?? ''}"></i>` }),
    ...spies,
    selectedProject: () => project,
    projectTab: () => 'git',
    projectGitView: () => 'pulls',
    gitGraphRepoList: () => repos.map((path) => ({ path })),
    gitGraphLoadRepositories: (_project: unknown, holder: { repositories?: unknown[] }) => {
      holder.repositories = repos.map((path) => ({ path }));
      return Promise.resolve();
    },
    gitGraphSortRepositories: (list: unknown[]) => list,
    gitGraphState: () => ({ repositoryDropdownOrder: 'attachmentOrder', selectedRepo: null }),
  });
  return {
    ...spies,
    restore: () => {
      Object.assign(pageDeps, saved);
      Object.assign(pageHas, savedHas);
    },
  };
}

export type Mounted = {
  project: Project;
  state: PrTabState;
  body: HTMLElement;
  api: Api;
  seams: Seams;
  cleanup(): void;
  /** The tab drawn again from the project's state, as the Git workspace does. */
  redraw(): Promise<void>;
};

export type MountOptions = {
  repos?: string[];
  answers?: Record<string, unknown>;
  /** Called with the state before the tab is drawn (repositories already read, a selection made...). */
  prepare?: (state: PrTabState, project: Project) => void;
  /** Draw the tab at once: false leaves the body empty for the test to draw. */
  draw?: boolean;
};

/** Lets what the api answers and what those answers paint settle. */
export async function settle(rounds = 4, ms = 0): Promise<void> {
  for (let i = 0; i < rounds; i += 1)
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, ms));
    });
}

/** The tab of a new project, drawn in the page's body, its pull requests read. */
export async function mountTab(options: MountOptions = {}): Promise<Mounted> {
  counter += 1;
  const repos = options.repos ?? [REPO_A];
  const project: Project = { id: `tab-cov-${counter}`, name: 'demo', root: repos.at(0) ?? '', folders: repos.map((path) => ({ path })) };
  const api = installApi(options.answers ?? { getPullRequests: () => Promise.resolve(listAnswer([pr(7)])) });
  const seams = installSeams(project, repos);
  const state = prTabState(project.id);
  options.prepare?.(state, project);
  const body = document.createElement('div');
  body.id = 'git-workspace-view';
  document.body.appendChild(body);
  const draw = async (): Promise<void> => {
    act(() => {
      renderProjectPullRequestsTab(project, body);
    });
    await settle();
  };
  if (options.draw !== false) await draw();
  return {
    project,
    state,
    body,
    api,
    seams,
    redraw: draw,
    // The roots go before the page does: a render React still has scheduled would run after jsdom is torn down and fail the run.
    cleanup: () => {
      act(() => {
        for (const node of [body, ...document.body.children]) unmountIsland(node, { sync: true });
      });
      body.remove();
      seams.restore();
    },
  };
}

export const all = <E extends Element = HTMLElement>(selector: string, root: ParentNode = document): E[] => [...root.querySelectorAll<E>(selector)];
export const one = (selector: string, root: ParentNode = document): HTMLElement => {
  const found = root.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`No element for ${selector}`);
  return found;
};
