// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab's cases, shared by the legacy capture (gone with the legacy
// view) and the React equivalence test (tab.golden.test.tsx): the project, the canned window.api answers, and
// what is driven in the view. Goldens: testing/golden/r8/__goldens__/tab-*.json.
/// <reference types="node" />
import { must } from '../../../../../testing/must';

export const NOW = Date.UTC(2026, 0, 10, 12, 0);

export interface Project {
  id: string;
  name: string;
  root: string;
  folders: { path: string }[];
}

export const PROJECT: Project = { id: 'p1', name: 'demo-shop', root: '/home/user/demo-shop', folders: [{ path: '/home/user/demo-shop' }] };
export const PROJECT_MULTI: Project = {
  id: 'p2',
  name: 'demo-multi',
  root: '/home/user/demo-shop',
  folders: [{ path: '/home/user/demo-shop' }, { path: '/home/user/demo-lib' }],
};

type Results = Record<string, unknown>;
const ok = (value: unknown) => () => Promise.resolve(value);
const fail = (message: string) => () => Promise.reject(new Error(message));

const repoInfo = (canWrite = true) => ({
  nameWithOwner: 'acme/widgets',
  url: 'https://github.com/acme/widgets',
  host: 'github.com',
  owner: 'acme',
  repo: 'widgets',
  permission: canWrite ? 'WRITE' : 'READ',
  canWrite,
  isAdmin: false,
  defaultBranch: 'main',
});

const wf = (id: number, name: string, file: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  path: `.github/workflows/${file}`,
  file,
  state: 'active',
  dynamic: false,
  url: `https://github.com/acme/widgets/actions/workflows/${file}`,
  ...extra,
});

const WORKFLOWS = [wf(11, 'CI', 'ci.yml'), wf(13, 'Dependabot Updates', 'dependabot-updates', { dynamic: true, path: 'dynamic/dependabot/dependabot-updates' }), wf(12, 'Nightly <build>', 'nightly.yml', { state: 'disabled_manually' }), wf(14, 'Stale', 'stale.yml', { state: 'disabled_inactivity' })];

const REMOTES = [
  { name: 'origin', slug: 'acme/widgets' },
  { name: 'upstream', slug: 'other/widgets' },
];

const workflowsOk =
  (list: unknown[], canWrite = true, extra: Record<string, unknown> = {}) =>
  () =>
    Promise.resolve({
      ok: true,
      workflows: list,
      lockfile: true,
      repo: repoInfo(canWrite),
      remotes: REMOTES,
      rate: { remaining: 4000, limit: 5000, resetAt: '2026-01-10T13:00:00Z' },
      ...extra,
    });

const MIX: [string, string | null][] = [
  ['completed', 'success'],
  ['completed', 'failure'],
  ['in_progress', null],
  ['queued', null],
  ['waiting', null],
  ['completed', 'cancelled'],
  ['completed', 'skipped'],
  ['completed', 'neutral'],
  ['completed', 'timed_out'],
  ['completed', 'action_required'],
  ['completed', 'startup_failure'],
  ['completed', 'stale'],
];

const run = (i: number, extra: Record<string, unknown> = {}) => {
  const [status, conclusion] = must(MIX[i % MIX.length], 'a state of the mix');
  const minutes = 100 + i * 7;
  return {
    id: 9000 + i,
    number: 100 - i,
    attempt: 1,
    title: i === 3 ? 'Fix <b>the</b> widget' : `Change number ${i}`,
    workflowId: i % 3 === 0 ? 12 : 11,
    workflow: i % 3 === 0 ? 'Nightly <build>' : 'CI',
    path: '.github/workflows/ci.yml',
    event: ['push', 'pull_request', 'schedule', 'workflow_dispatch', 'merge_group'][i % 5],
    status,
    conclusion,
    branch: i % 4 === 1 ? 'feature/x' : 'main',
    sha: `abcdef${i}234567890abcdef1234567890abcdef12`.slice(0, 40),
    actor: i % 2 ? 'dev-two' : 'dev-one',
    triggeringActor: 'dev-one',
    headRepository: i % 6 === 5 ? 'someone/widgets' : 'acme/widgets',
    fromFork: i % 6 === 5,
    pullRequests: [],
    createdAt: new Date(NOW - minutes * 60_000).toISOString(),
    startedAt: new Date(NOW - minutes * 60_000 + 5000).toISOString(),
    updatedAt: new Date(NOW - (minutes - 3) * 60_000 - 8000).toISOString(),
    url: `https://github.com/acme/widgets/actions/runs/${9000 + i}`,
    ...extra,
  };
};

/** Runs as main answers them: `total` of them in pages of 25, the qualifiers narrowing the list. */
const runsAnswer =
  (total: number) =>
  (_project: string, _repo: string, opts: { page?: number; query?: string; workflowId?: number | null } = {}) => {
    const query = opts.query || '';
    const page = opts.page || 1;
    const failed = /is:failure/.test(query);
    let count = opts.workflowId ? 30 : total;
    if (failed) count = 7;
    const all = Array.from({ length: count }, (_, i) => run(failed ? 1 + 12 * i : i));
    const runs = all.slice((page - 1) * 25, page * 25);
    return Promise.resolve({ ok: true, total: count, runs, remotes: REMOTES, rate: { remaining: 3990, limit: 5000, resetAt: '2026-01-10T13:00:00Z' } });
  };

const dispatchForm = (_p: string, _r: string, opts: { workflowId?: number } = {}) =>
  Promise.resolve(
    opts.workflowId === 11
      ? { ok: true, available: true, ref: 'main', events: ['push', 'workflow_dispatch'], fields: [], environments: [], schedule: [{ cron: '0 3 * * 1', timezone: 'UTC' }] }
      : { ok: true, available: false, reason: 'This workflow has no workflow_dispatch trigger.', ref: 'main', events: ['push'], fields: [], environments: [], schedule: [] },
  );

const dispatchFormRich = (_p: string, _r: string, opts: { workflowId?: number } = {}) =>
  Promise.resolve(
    opts.workflowId === 11
      ? {
          ok: true,
          available: true,
          ref: 'main',
          events: ['push', 'workflow_dispatch'],
          environments: [],
          schedule: [],
          fields: [
            { name: 'level', type: 'choice', options: ['info', 'debug'], default: 'info', description: 'Log level', required: true },
            { name: 'dry', type: 'boolean', default: 'true', description: 'Dry run' },
            { name: 'note', type: 'string', default: '', description: 'A <note>' },
          ],
        }
      : { ok: true, available: false, reason: 'No trigger.', ref: 'main', events: [], fields: [], environments: [], schedule: [] },
  );

const editAnswer = (_p: string, _r: string, opts: { kind?: string } = {}) => Promise.resolve(opts.kind === 'delete-run' ? { ok: false, error: 'GitHub said no <x>.' } : { ok: true, message: `Done: ${opts.kind}.` });

const file = () => Promise.resolve({ ok: true, path: '.github/workflows/ci.yml', ref: 'main', text: 'name: CI\non: [push]\njobs:\n  test: <x>\n' });

const base = (results: Results): Results => ({
  getActionsWorkflowFile: file,
  getActionsRefs: ok({ ok: true, branches: ['main', 'feature/x'], tags: ['v1'] }),
  editActions: ok({ ok: true, message: 'Workflow enabled.' }),
  ...results,
});

const many = Array.from({ length: 55 }, (_, i) => wf(100 + i, `Workflow ${String(i).padStart(2, '0')}`, `w${i}.yml`));

/** `savedRemotes`: the remote chosen before for a repository, by its folder (git-workspace/chosen-remotes.ts). */
export interface Scenario {
  project: Project;
  results: Results;
  savedRemotes?: Record<string, string>;
}

export const SCENARIOS: Record<string, Scenario> = {
  'gh-missing': {
    project: PROJECT,
    results: base({
      getActionsWorkflows: ok({ ok: false, code: 'gh-missing', error: 'Install the GitHub CLI (gh) to see GitHub Actions.' }),
      getActionsRuns: ok({ ok: false, code: 'gh-missing', error: 'Install the GitHub CLI (gh) to see GitHub Actions.' }),
    }),
  },
  'gh-auth': {
    project: PROJECT,
    results: base({
      getActionsWorkflows: ok({ ok: false, code: 'gh-auth', error: 'Sign in with `gh auth login`.' }),
      getActionsRuns: ok({ ok: false, code: 'gh-auth', error: 'Sign in with `gh auth login`.' }),
    }),
  },
  'no-remote': {
    project: PROJECT,
    results: base({
      getActionsWorkflows: ok({ ok: false, code: 'no-github-remote', error: 'No GitHub remote.' }),
      getActionsRuns: () => new Promise(() => {}),
    }),
  },
  loading: {
    project: PROJECT,
    results: base({ getActionsWorkflows: () => new Promise(() => {}), getActionsRuns: () => new Promise(() => {}) }),
  },
  empty: {
    project: PROJECT,
    results: base({
      getActionsWorkflows: workflowsOk([], true, { remotes: [] }),
      getActionsRuns: ok({ ok: true, total: 0, runs: [], remotes: [] }),
    }),
  },
  error: {
    project: PROJECT,
    results: base({
      getActionsWorkflows: ok({ ok: false, code: 'rate-limited', error: 'API rate limit exceeded <soon>.' }),
      getActionsRuns: fail('socket hang up'),
    }),
  },
  typical: {
    project: PROJECT,
    results: base({ getActionsWorkflows: workflowsOk(WORKFLOWS), getActionsRuns: runsAnswer(60), getActionsDispatchForm: dispatchForm }),
    savedRemotes: { '/home/user/demo-shop': 'upstream' },
  },
  dialogs: {
    project: PROJECT,
    results: base({ getActionsWorkflows: workflowsOk(WORKFLOWS), getActionsRuns: runsAnswer(30), getActionsDispatchForm: dispatchFormRich, editActions: editAnswer }),
  },
  many: {
    project: PROJECT,
    results: base({ getActionsWorkflows: workflowsOk(many, false), getActionsRuns: runsAnswer(3), getActionsDispatchForm: dispatchForm }),
  },
  multi: {
    project: PROJECT_MULTI,
    results: base({
      getActionsWorkflows: (_p: string, repo: string) => (repo.endsWith('demo-lib') ? Promise.resolve({ ok: false, code: 'no-github-remote', error: 'No remote.' }) : workflowsOk(WORKFLOWS)()),
      getActionsRuns: (project: string, repo: string, opts?: Parameters<ReturnType<typeof runsAnswer>>[2]) => (repo.endsWith('demo-lib') ? Promise.resolve({ ok: false, code: 'no-github-remote', error: 'No remote.' }) : runsAnswer(30)(project, repo, opts)),
      getActionsDispatchForm: dispatchForm,
    }),
  },
};

export interface Env {
  fake: { take(): { method: string; args: unknown[] }[]; setResult(method: string, result: unknown): void };
  html(selector?: string): string;
  click(selector: string): Promise<unknown>;
  input(selector: string, value: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: Record<string, unknown>): Promise<unknown>;
  tick(ms: number): Promise<void>;
  menus: unknown[];
  /** The items of the last context menu opened, with their handlers. */
  lastMenu: { label?: string; onClick?: () => void }[];
  run(fn: (win: unknown) => unknown): Promise<unknown>;
  change(selector: string, value?: string): Promise<unknown>;
}

export const ROOT = '#git-workspace-view';

export function shot(view: Env) {
  return {
    html: view.html(ROOT),
    menus: view.menus.splice(0),
    calls: view.fake.take(),
  };
}

function maybe(view: Env, selector: string): string | null {
  try {
    return view.html(selector);
  } catch {
    return null;
  }
}

/** A shot that also holds what the view put in document.body: the dialog and the filter menu. */
function shotDialogs(view: Env) {
  return { ...shot(view), dialog: maybe(view, '.gg-dialog-overlay'), filterMenu: maybe(view, '.pr-filter-menu') };
}

const pick = (view: Env, label: string) =>
  view.run(() => {
    const item = view.lastMenu.find((i) => i.label === label);
    if (!item || !item.onClick) throw new Error(`no menu item ${label}`);
    item.onClick();
  });

async function driveError(view: Env, out: Record<string, unknown>): Promise<void> {
  await view.click('[data-act="retry"]');
  out.retried = shot(view);
}

async function driveTypical1(view: Env, out: Record<string, unknown>): Promise<void> {
  await view.click('#act-side-toggle');
  out.sideOpen = shot(view);
  await view.click('[data-act="run-menu"][data-id="9001"]');
  out.runMenu = shot(view);
  await view.click('[data-act="nav-workflow"][data-id="11"]');
  out.workflowCi = shot(view);
  await view.click('[data-act="workflow-menu"]');
  out.workflowMenu = shot(view);
  await view.input('#act-query', 'is:failure');
  await view.keydown('#act-query', 'Enter');
  out.filtered = shot(view);
  await view.click('[data-act="clear-filter"]');
  out.cleared = shot(view);
  await view.click('[data-act="page-next"]');
  out.page2 = shot(view);
  await view.click('[data-act="page-prev"]');
  await view.click('[data-act="nav-workflow"][data-id="12"]');
  out.workflowNightly = shot(view);
}

async function driveTypical2(view: Env, out: Record<string, unknown>): Promise<void> {
  await view.click('[data-act="enable"]');
  out.enabled = shot(view);
  await view.click('.wt-notice-close');
  out.noticeClosed = shot(view);
  await view.tick(3000);
  out.afterChange = shot(view);
  await view.click('[data-act="view-workflow-file"]');
  out.file = shot(view);
  await view.click('[data-act="back"]');
  out.back = shot(view);
  await view.click('[data-act="nav-all"]');
  await view.input('#act-query', 'widget');
  await view.keydown('#act-query', 'Enter');
  out.textFilter = shot(view);
  await view.keydown('#act-query', 'Escape');
  out.escaped = shot(view);
  await view.click('#act-refresh');
  out.refreshed = shot(view);
  await view.tick(30000);
  out.polled = shot(view);
  await view.tick(60000);
  out.polledAgain = shot(view);
}

async function driveDialogs1(view: Env, out: Record<string, unknown>): Promise<void> {
  await view.click('[data-act="nav-workflow"][data-id="11"]');
  out.workflow = shotDialogs(view);
  await view.click('[data-act="dispatch"]');
  out.dispatchDialog = shotDialogs(view);
  await view.input('#act-in-note', 'hi');
  await view.change('#act-in-level', 'debug');
  await view.click('.gg-dialog-primary');
  out.dispatched = shotDialogs(view);
  await view.click('[data-act="workflow-menu"]');
  await pick(view, 'Create status badge');
  out.badgeDialog = shotDialogs(view);
  await view.input('#act-badge-branch', 'dev');
  await view.change('#act-badge-event', 'push');
  out.badgeEdited = shotDialogs(view);
  await view.click('.gg-dialog-primary');
  out.badgeCopied = shotDialogs(view);
}

async function driveDialogs2(view: Env, out: Record<string, unknown>): Promise<void> {
  await view.click('[data-act="run-menu"][data-id="9001"]');
  await pick(view, 'Re-run failed jobs');
  out.rerunDialog = shotDialogs(view);
  await view.click('#act-debug');
  await view.click('.gg-dialog-primary');
  out.rerunDone = shotDialogs(view);
  await view.click('[data-act="run-menu"][data-id="9002"]');
  await pick(view, 'Cancel run');
  out.cancelDialog = shotDialogs(view);
  await view.click('.gg-dialog-cancel');
  out.cancelled = shotDialogs(view);
  await view.click('[data-act="run-menu"][data-id="9000"]');
  await pick(view, 'Delete workflow run');
  await view.click('.gg-dialog-primary');
  out.deleteFailed = shotDialogs(view);
  await view.click('.gg-dialog-cancel');
  await view.click('[data-act="workflow-menu"]');
  await pick(view, 'Disable workflow');
  await view.click('.gg-dialog-primary');
  out.disabled = shotDialogs(view);
  await view.tick(3000);
  out.afterChange = shotDialogs(view);
  await view.click('[data-act="filter-menu"][data-key="event"]');
  out.eventMenu = shotDialogs(view);
  await view.click('.act-menu-option[data-value="push"]');
  out.eventChosen = shotDialogs(view);
  await view.click('[data-act="filter-menu"][data-key="branch"]');
  out.branchMenu = shotDialogs(view);
  await view.input('.act-menu-filter', 'feat');
  await view.tick(300);
  out.branchTyped = shotDialogs(view);
  await view.keydown('.act-menu-filter', 'Enter');
  out.branchChosen = shotDialogs(view);
}

async function driveMany(view: Env, out: Record<string, unknown>): Promise<void> {
  await view.click('[data-act="nav-more"]');
  out.showMore = shot(view);
  await view.click('[data-act="nav-workflow"][data-id="140"]');
  out.workflowReadOnly = shot(view);
}

async function driveMulti(view: Env, out: Record<string, unknown>): Promise<void> {
  await view.click('.gg-repo-name[data-index="1"]');
  out.second = shot(view);
  await view.click('[data-act="retry"]');
  out.retried = shot(view);
  await view.click('.gg-repo-name[data-index="0"]');
  out.first = shot(view);
}

/** The steps of each scenario, in order. */
const DRIVES: readonly [string, (view: Env, out: Record<string, unknown>) => Promise<void>][] = [
  ['error', driveError],
  ['typical', driveTypical1],
  ['typical', driveTypical2],
  ['dialogs', driveDialogs1],
  ['dialogs', driveDialogs2],
  ['many', driveMany],
  ['multi', driveMulti],
];

export async function drive(view: Env, name: string) {
  const out: Record<string, unknown> = { loaded: shot(view) };
  for (const [scenario, steps] of DRIVES) if (scenario === name) await steps(view, out);
  return out;
}
