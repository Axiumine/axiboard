// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the coverage tests of the Actions tab's controller share: a canned window.api, stand-ins for the views the
// controller calls (pageDeps), and a controller already started on one repository.
import { afterEach, beforeEach, vi } from 'vitest';
import type { Mock } from 'vitest';
import { must } from './must';
import type { ActionsApi } from './actions-api-names';
import { pageDeps } from '../src/renderer/views/actions/page-deps';
import type { ActionsPageDeps } from '../src/renderer/views/actions/page-deps';
import { ActionsTabController, resetActionsTabState } from '../src/renderer/views/actions/tab/controller';
import type { Repository, Workflow } from '../src/renderer/views/actions/tab/types';
import { partly } from './stand-in';

export type Api = ActionsApi;
export const REPO = '/home/user/demo-shop';
export const OTHER = '/home/user/other';
let seq = 0;
export const project = () => ({ id: `proj-${++seq}`, root: REPO, folders: [{ path: REPO }] });
export const workflow = (extra: Partial<Workflow> = {}): Workflow => ({ id: 11, name: 'CI', path: '.github/workflows/ci.yml', file: 'ci.yml', state: 'active', dynamic: false, ...extra });
export const repoInfo = { nameWithOwner: 'acme/demo-shop', host: 'github.com', owner: 'acme', repo: 'demo-shop', canWrite: true, isAdmin: false };

export interface Harness {
  /** The canned window.api of the test. */
  api: Api;
  /** What prLoadRepositories calls: it puts the repository in the state. */
  loadRepositories: Mock;
}

/** Registers the hooks of a test file: a fresh api and fresh stand-ins before each test, all put back after it. */
export function controllerHarness(): Harness {
  const saved: ActionsPageDeps = { ...pageDeps };
  const h = partly<Harness>({});
  beforeEach(() => {
    const empty = () => vi.fn(() => Promise.resolve(null));
    h.api = {
      getActionsWorkflows: vi.fn(() => Promise.resolve({ ok: true, workflows: [workflow()], lockfile: false, repo: repoInfo })),
      getActionsRuns: vi.fn(() => Promise.resolve({ ok: true, total: 0, runs: [] })),
      getActionsDispatchForm: vi.fn(() => Promise.resolve({ ok: true, fields: [] })),
      getActionsWorkflowFile: vi.fn(() => Promise.resolve({ ok: true, text: 'name: CI' })),
      getActionsRun: empty(),
      getActionsJob: empty(),
      getActionsStepLog: empty(),
      saveActionsLog: empty(),
      saveActionsArtifact: empty(),
      editActions: empty(),
      openFileWindow: empty(),
      getActionsRefs: empty(),
      getActionsCaches: empty(),
      getActionsRunners: empty(),
      getActionsDeployments: empty(),
    };
    Object.assign(window, { api: h.api });
    h.loadRepositories = vi.fn((_project: unknown, state: { repositories: Repository[] | null }) => {
      state.repositories = [{ path: REPO }];
      return Promise.resolve();
    });
    Object.assign(pageDeps, {
      prSavedRemote: () => null,
      prTabState: () => ({ selectedRepo: null }),
      gitGraphState: () => ({ selectedRepo: null }),
      gitTabState: () => ({ selectedRepo: null }),
      prRepoPaths: (p: { folders?: { path: string }[] }) => (p.folders || []).map((f) => f.path),
      prSameSet: (a: string[], b: string[]) => a.join('|') === b.join('|'),
      prLoadRepositories: h.loadRepositories,
    });
  });
  afterEach(() => {
    resetActionsTabState();
    Object.assign(pageDeps, saved);
    Reflect.deleteProperty(window, 'api');
    document.body.innerHTML = '';
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  return h;
}

/** A controller already started on one repository (its workflows are not read yet). */
export function started(repos: Repository[] = [{ path: REPO }]): ActionsTabController {
  const ctl = new ActionsTabController(project());
  ctl.state.repositories = repos;
  ctl.state.selectedRepo = must(repos[0]).path;
  ctl.mounted = true;
  return ctl;
}

export const flush = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};
