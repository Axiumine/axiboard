// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions view's Management pages (actions-manage-view.js: Caches, Runners,
// Deployments, reached from the Actions tab's sidebar of project-actions-view.js)
// against their React rewrite: the same canned window.api answers give the same
// #act-main HTML, notice, dialogs and api calls, at each page and after each
// interaction. Goldens: testing/golden/r8/__goldens__/manage-*.json.
// Run: npx vitest run src/renderer/views/actions/manage/manage.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import '../../../../../testing/pull-requests-page-setup';
import { test } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as gitGraphRender from '../../git-graph/render';
import { pullRequestsBeforeScripts } from '../../pull-requests/legacy-page';
import { installGitGraphDialogsIn } from '../../git-graph/dialogs/legacy-page';
import { renderManage } from './ManageView';
import { golden } from '../../../../../testing/golden-api';
import { evalWindow, harness, installIslands, islandsScript, pageScripts } from '../../../../../testing/actions-classic';

const require = createRequire(import.meta.url);
// git-graph-render.js's functions (render.ts since R12a), run against the page's globals.
const { installGitGraphRender } = require('../../../../../testing/git-graph-render-vm.js') as { installGitGraphRender(context: unknown, render: unknown): unknown };

const GOLDENS = path.join(import.meta.dirname, '../../../../../testing/golden/r8/__goldens__');
const missing = golden.missingDeps();
const skip = !!missing;
const TIMEOUT = 60_000;

const NOW = Date.UTC(2026, 0, 10, 12, 0);
const SHA = 'abcdef1234567890abcdef1234567890abcdef12';
const SHA2 = '1234567890abcdef1234567890abcdef12345678';

export const PROJECT = { id: 'p1', name: 'demo-shop', root: '/home/user/demo-shop', folders: [] as unknown[] };

type Results = Record<string, unknown>;
const ok = (value: unknown) => () => Promise.resolve(value);

const repo = (canWrite: boolean, isAdmin = canWrite) => ({
  nameWithOwner: 'acme/widgets',
  url: 'https://github.com/acme/widgets',
  host: 'github.com',
  owner: 'acme',
  repo: 'widgets',
  permission: canWrite ? 'write' : 'read',
  canWrite,
  isAdmin,
  defaultBranch: 'main',
});
const shell = (canWrite: boolean): Results => ({
  getActionsWorkflows: ok({ ok: true, workflows: [{ id: 11, name: 'CI', path: '.github/workflows/ci.yml', file: 'ci.yml', state: 'active' }], lockfile: false, repo: repo(canWrite), remotes: [] }),
  getActionsRuns: ok({ ok: true, total: 0, runs: [] }),
});

const cache = ({ id, key, ref, size }: { id: number; key: string; ref: string; size: number }, extra: Record<string, unknown> = {}) => ({
  id,
  key,
  ref,
  size,
  version: 'v1',
  createdAt: '2026-01-08T09:00:00Z',
  lastAccessedAt: '2026-01-10T11:00:00Z',
  ...extra,
});
const cachesPage = (page: number) => ({
  ok: true,
  total: 3,
  perPage: 2,
  usage: { count: 3, size: 3 * 1024 ** 3 + 5 * 1024 ** 2 },
  caches:
    page === 1
      ? [cache({ id: 7, key: 'npm-<linux>-abc123', ref: 'refs/heads/main', size: 1.5 * 1024 ** 3 }), cache({ id: 8, key: 'build-cache-"v2"', ref: 'refs/pull/12/merge', size: 800 * 1024 ** 2 }, { lastAccessedAt: '2026-01-03T08:00:00Z' })]
      : [cache({ id: 9, key: 'pip-linux', ref: 'refs/heads/feature/x', size: 5 * 1024 ** 2 }, { lastAccessedAt: null })],
});

const runner = ({ id, name, status }: { id: number; name: string; status: string }, labels: [string, boolean][], extra: Record<string, unknown> = {}) => ({
  id,
  name,
  os: 'Linux',
  status,
  labels: labels.map(([n, custom]) => ({ name: n, custom })),
  ...extra,
});
const runnersAnswer = {
  ok: true,
  admin: true,
  runners: [
    runner({ id: 1, name: 'builder-<01>', status: 'idle' }, [
      ['self-hosted', false],
      ['Linux', false],
      ['gpu', true],
    ]),
    runner(
      { id: 2, name: 'builder-02', status: 'active' },
      [
        ['self-hosted', false],
        ['X64', false],
      ],
      { ephemeral: true },
    ),
    runner(
      { id: 3, name: 'old-box', status: 'offline' },
      [
        ['self-hosted', false],
        ['arm', true],
        ['lab', true],
      ],
      { os: 'macOS' },
    ),
  ],
};

const deployment = (id: number, environment: string, state: string, extra: Record<string, unknown> = {}) => ({
  id,
  environment,
  state,
  status: state,
  ref: 'main',
  sha: SHA,
  creator: 'dev-one',
  createdAt: '2026-01-10T10:00:00Z',
  ...extra,
});
const deploymentsAnswer = (after?: string) =>
  after
    ? { ok: true, totalCount: 5, environments: [], deployments: [deployment(31, 'staging', 'inactive', { sha: SHA2, ref: 'v0.9', creator: null, logUrl: 'https://ci.example.com/log/31' })], hasNextPage: false, endCursor: null }
    : {
        ok: true,
        totalCount: 5,
        environments: [
          { name: 'production', active: { ref: 'v1.0', sha: SHA, createdAt: '2026-01-09T12:00:00Z', creator: 'dev-two', environmentUrl: 'https://shop.example.com' } },
          { name: 'staging', active: { ref: null, sha: SHA2, createdAt: '2026-01-10T11:30:00Z', creator: null, environmentUrl: null } },
          { name: 'preview', active: null },
        ],
        deployments: [
          deployment(41, 'production', 'active', { ref: 'v1.0', actions: { runId: 900, jobId: 5 }, environmentUrl: 'https://shop.example.com' }),
          deployment(42, 'staging', 'in_progress', { actions: { runId: 901, jobId: null } }),
          deployment(43, 'preview', 'failure', { status: 'failure', logUrl: 'https://ci.example.com/log/43', ref: '' }),
          deployment(44, 'preview', 'queued', { status: 'waiting' }),
        ],
        hasNextPage: true,
        endCursor: 'cursor-1',
      };

export const SCENARIOS: Record<string, { canWrite: boolean; results: Results }> = {
  typical: {
    canWrite: true,
    results: {
      ...shell(true),
      getActionsCaches: (_id: string, _path: string, opts: { page?: number }) => Promise.resolve(cachesPage(opts.page || 1)),
      getActionsRunners: ok(runnersAnswer),
      getActionsDeployments: (_id: string, _path: string, opts: { after?: string }) => Promise.resolve(deploymentsAnswer(opts.after)),
      editActions: ok({ ok: true, message: 'Done.' }),
      writeClipboard: ok(undefined),
    },
  },
  empty: {
    canWrite: true,
    results: {
      ...shell(true),
      getActionsCaches: ok({ ok: true, total: 0, perPage: 30, usage: { count: 0, size: 0 }, caches: [] }),
      getActionsRunners: ok({ ok: true, admin: true, runners: [] }),
      getActionsDeployments: ok({ ok: true, totalCount: 0, environments: [], deployments: [], hasNextPage: false }),
    },
  },
  readonly: {
    canWrite: false,
    results: {
      ...shell(false),
      getActionsCaches: (_id: string, _path: string, opts: { page?: number }) => Promise.resolve(cachesPage(opts.page || 1)),
      getActionsRunners: ok({ ok: true, admin: false, runners: [] }),
      getActionsDeployments: ok(deploymentsAnswer()),
    },
  },
  errors: {
    canWrite: true,
    results: {
      ...shell(true),
      getActionsCaches: ok({ ok: false, error: 'Sign in with gh auth login.', code: 'gh-auth' }),
      getActionsRunners: ok({ ok: false, error: 'No GitHub remote here.', code: 'no-github-remote' }),
      getActionsDeployments: ok({ ok: false, error: 'Server <error> 502' }),
    },
  },
  failing: {
    canWrite: true,
    results: {
      ...shell(true),
      getActionsCaches: (_id: string, _path: string, opts: { page?: number }) => Promise.resolve(cachesPage(opts.page || 1)),
      getActionsRunners: ok(runnersAnswer),
      getActionsDeployments: (_id: string, _path: string, opts: { after?: string }) => (opts.after ? Promise.resolve({ ok: false }) : Promise.resolve(deploymentsAnswer())),
      editActions: ok({ ok: false, error: 'GitHub said no.' }),
    },
  },
};

export type Page = 'caches' | 'runners' | 'deployments';

export interface View {
  document: Document;
  dialogs: unknown[];
  fake: { take(): { method: string; args: unknown[] }[]; setResult(method: string, result: unknown): void };
  html(selector?: string): string;
  click(selector: string): Promise<unknown>;
  input(selector: string, value: string): Promise<unknown>;
  change(selector: string, value?: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: Record<string, unknown>): Promise<unknown>;
  tick(ms: number): Promise<void>;
  /** The page of the sidebar, as its link opens it. */
  go(page: Page): Promise<unknown>;
  /** The notice the view set last (state.notice), or null. */
  notice(): unknown;
}

export function shot(view: View) {
  const overlay = view.document.querySelector('.gg-dialog-overlay');
  return {
    html: view.html('#act-main'),
    notice: view.notice(),
    dialog: overlay ? view.html('.gg-dialog-overlay') : null,
    dialogs: view.dialogs.splice(0),
    calls: view.fake.take(),
  };
}

const DIALOG_PRIMARY = '.gg-dialog-primary';
const DIALOG_CANCEL = '.gg-dialog-cancel';

export async function scenario(view: View, name: string) {
  const out: Record<string, unknown> = {};
  view.fake.take();
  await view.go('caches');
  out.caches = shot(view);
  if (name === 'typical' || name === 'readonly') {
    await view.click('[data-act="cache-direction"]');
    out.cachesAscending = shot(view);
    await view.change('#act-cache-sort', 'size_in_bytes');
    out.cachesBySize = shot(view);
    await view.click('[data-act="cache-page"][data-by="1"]');
    out.cachesPage2 = shot(view);
    await view.click('[data-act="cache-page"][data-by="-1"]');
    out.cachesPage1 = shot(view);
    await view.input('#act-cache-key', 'npm-');
    await view.keydown('#act-cache-key', 'Enter');
    out.cachesFiltered = shot(view);
  }
  if (name === 'typical') {
    await view.click('[data-act="cache-delete"][data-id="7"]');
    out.deleteAsked = shot(view);
    await view.click(DIALOG_CANCEL);
    out.deleteNo = shot(view);
    await view.click('[data-act="cache-delete"][data-id="8"]');
    await view.click(DIALOG_PRIMARY);
    out.deleteYes = shot(view);
  }
  if (name === 'failing') {
    await view.click('[data-act="cache-delete"][data-id="7"]');
    await view.click(DIALOG_PRIMARY);
    out.deleteFailed = shot(view);
    await view.click(DIALOG_CANCEL);
  }

  await view.go('runners');
  out.runners = shot(view);
  if (name === 'typical' || name === 'failing') {
    await view.click('[data-act="runner-menu"][data-id="1"]');
    await view.click('.ctx-menu .ctx-item:nth-child(1)');
    out.runnerLabelsCopied = shot(view);
    await view.click('[data-act="runner-menu"][data-id="1"]');
    await view.click('.ctx-menu .ctx-item:nth-child(2)');
    out.runnerLabelsDialog = shot(view);
    await view.input('#act-runner-labels', 'gpu, big ,, nightly');
    await view.click(DIALOG_PRIMARY);
    out.runnerLabelsSaved = shot(view);
    if (name === 'failing') await view.click(DIALOG_CANCEL);
    await view.click('[data-act="runner-menu"][data-id="3"]');
    await view.click('.ctx-menu .ctx-item:nth-child(4)');
    out.runnerRemoveAsked = shot(view);
    await view.click(DIALOG_PRIMARY);
    out.runnerRemoved = shot(view);
    if (name === 'failing') await view.click(DIALOG_CANCEL);
  }

  await view.go('deployments');
  out.deployments = shot(view);
  if (name === 'typical' || name === 'failing') {
    await view.click('[data-act="deploy-env"][data-env="staging"]');
    out.deploymentsStaging = shot(view);
    await view.click('[data-act="deploy-env"][data-env=""]');
    out.deploymentsAll = shot(view);
    await view.click('[data-act="deploy-more"]');
    out.deploymentsMore = shot(view);
  }
  return out;
}

/** What the React pages call in the page: the dialog, the context menu, the relative times. */
// projects-view.js left the page with R20b (the islands bundle publishes the project page): a script that is gone is not listed.
const REACT_SCRIPTS = pageScripts(['icons.js', 'session-config.js', 'utils.js', 'projects-view.js']);
for (const [name, { results, canWrite }] of Object.entries(SCENARIOS)) {
  test(`manage React equals legacy: ${name}`, { skip, timeout: TIMEOUT }, async () => {
    const prHelpers = await pullRequestsBeforeScripts();
    // projects-view.js leans on the Projects view's state and helpers, which the islands bundle publishes (R20a).
    const projectHelpers = islandsScript();
    const beforeScripts = (env: { window: unknown }) => {
      prHelpers(env);
      const win = evalWindow(env.window);
      installGitGraphDialogsIn(win);
      win.eval(projectHelpers);
      installIslands(win);
    };
    const react = await renderManage(harness, { results, time: NOW, project: PROJECT, canWrite, scripts: REACT_SCRIPTS, beforeScripts });
    installGitGraphRender(react.window, gitGraphRender);
    const out = await scenario(react, name);
    await react.unmount();
    golden.matchGolden(`manage-${name}`, out, { dir: GOLDENS });
  });
}
