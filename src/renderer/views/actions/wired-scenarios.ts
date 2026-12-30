// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab as a whole (the shell with the run and job pages and the
// Management pages in its page area): the flows that go from one part to
// another (a run opened from the list, its sidebar's tabs and jobs, back,
// Management's pages, a deployment's log, polling a running run, "Try again"
// on a run that could not be read). The goldens
// (testing/golden/r8/__goldens__/wired-*.json) were captured from the legacy
// view with these steps, before its three scripts were deleted; the React
// equivalence test (wired.golden.test.tsx) drives the same ones.
/// <reference types="node" />
import { must } from '../../../../testing/must';
import { SCENARIOS as TAB, NOW, PROJECT } from './tab/scenarios';
import type { Env, Scenario } from './tab/scenarios';
import { SCENARIOS as RUN } from './run/run-scenarios';

export { NOW, PROJECT };

type Results = Record<string, unknown>;
const ok = (value: unknown) => () => Promise.resolve(value);
const SHA = 'abcdef1234567890abcdef1234567890abcdef12';
const SHA2 = '1234567890abcdef1234567890abcdef12345678';

const runAnswer = (scenario: string) => (must(RUN[scenario], `the ${scenario} scenario of a run`).results as Results).getActionsRun;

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

const manage: Results = {
  getActionsCaches: ok({
    ok: true,
    total: 1,
    perPage: 30,
    usage: { count: 1, size: 5 * 1024 ** 2 },
    caches: [{ id: 7, key: 'npm-linux-abc123', ref: 'refs/heads/main', size: 5 * 1024 ** 2, version: 'v1', createdAt: '2026-01-08T09:00:00Z', lastAccessedAt: '2026-01-10T11:00:00Z' }],
  }),
  getActionsRunners: ok({ ok: true, admin: true, runners: [{ id: 1, name: 'builder-01', os: 'Linux', status: 'idle', labels: [{ name: 'self-hosted', custom: false }] }] }),
  getActionsDeployments: ok({
    ok: true,
    totalCount: 2,
    environments: [{ name: 'production', active: { ref: 'v1.0', sha: SHA, createdAt: '2026-01-09T12:00:00Z', creator: 'dev-two', environmentUrl: 'https://shop.example.com' } }],
    deployments: [deployment(41, 'production', 'active', { ref: 'v1.0', actions: { runId: 900, jobId: 7 } }), deployment(42, 'staging', 'inactive', { sha: SHA2, actions: { runId: 900, jobId: null } })],
    hasNextPage: false,
    endCursor: null,
  }),
};

const typical = must(TAB.typical, 'the typical scenario of the tab').results;
const jobRun = must(RUN.job, 'the job scenario of a run');

export const SCENARIOS: Record<string, Scenario> = {
  flow: {
    project: PROJECT,
    results: {
      ...typical,
      ...manage,
      getActionsRun: runAnswer('job'),
      getActionsJob: (jobRun.results as Results).getActionsJob,
      getActionsStepLog: (jobRun.results as Results).getActionsStepLog,
    },
  },
  active: {
    project: PROJECT,
    results: { ...typical, getActionsRun: runAnswer('controls') },
  },
  error: {
    project: PROJECT,
    results: { ...typical, getActionsRun: runAnswer('error'), getActionsJob: (must(RUN.error, 'the error scenario of a run').results as Results).getActionsJob },
  },
};

export const ROOT = '#git-workspace-view';
const SKIP_EDGES = { skip: 'svg.act-graph-edges' };

export type WiredEnv = Env & { document: Document; html(selector?: string, opts?: Record<string, unknown>): string };

function shot(view: WiredEnv) {
  const dialog = view.document.querySelector('.gg-dialog-overlay');
  return {
    html: view.html(ROOT, SKIP_EDGES),
    dialog: dialog ? view.html('.gg-dialog-overlay') : null,
    menus: view.menus.splice(0),
    calls: view.fake.take(),
  };
}

async function driveFlow1(view: WiredEnv, out: Record<string, unknown>): Promise<void> {
  await view.click('[data-act="open-run"][data-id="9001"]');
  out.run = shot(view);
  await view.click('#act-side [data-act="run-tab"][data-tab="usage"]');
  out.usage = shot(view);
  await view.click('#act-side [data-act="run-tab"][data-tab="workflow"]');
  out.workflowFile = shot(view);
  await view.click('#act-side [data-act="run-tab"][data-tab="summary"]');
  out.summary = shot(view);
  await view.click('#act-main [data-act="run-more"]');
  out.runMore = shot(view);
  await view.click('#act-side [data-act="open-job"][data-id="7"]');
  out.job = shot(view);
  await view.click('#act-main [data-act="step-toggle"][data-step="1"]');
  out.stepOpened = shot(view);
  await view.click('#act-main [data-act="job-more"]');
  out.jobMore = shot(view);
  await view.click('#act-main [data-act="rerun-job"]');
  out.rerunDialog = shot(view);
  await view.click('.gg-dialog-cancel');
  out.rerunCancelled = shot(view);
}

async function driveFlow2(view: WiredEnv, out: Record<string, unknown>): Promise<void> {
  await view.click('#act-main [data-act="back"]');
  out.backToRun = shot(view);
  await view.click('#act-side [data-act="back"]');
  out.backToList = shot(view);
  await view.tick(30000);
  out.polled = shot(view);
  await view.click('[data-act="nav-caches"]');
  out.caches = shot(view);
  await view.click('[data-act="nav-runners"]');
  out.runners = shot(view);
  await view.click('[data-act="nav-deployments"]');
  out.deployments = shot(view);
  await view.click('[data-act="deploy-log"]');
  out.deployLog = shot(view);
  await view.click('#act-main [data-act="back"]');
  out.backToDeployments = shot(view);
  await view.click('#act-refresh');
  out.refreshed = shot(view);
}

async function driveActive(view: WiredEnv, out: Record<string, unknown>): Promise<void> {
  await view.click('[data-act="open-run"][data-id="9002"]');
  out.run = shot(view);
  await view.tick(60000);
  out.polled = shot(view);
  await view.click('#act-side [data-act="run-tab"][data-tab="usage"]');
  await view.tick(60000);
  out.polledUsage = shot(view);
  await view.click('#act-main [data-act="cancel-run"]');
  out.cancelDialog = shot(view);
  await view.tick(60000);
  out.heldByDialog = shot(view);
  await view.click('.gg-dialog-cancel');
  await view.tick(60000);
  out.pollingAgain = shot(view);
}

async function driveError(view: WiredEnv, out: Record<string, unknown>): Promise<void> {
  await view.click('[data-act="open-run"][data-id="9001"]');
  out.run = shot(view);
  await view.click('#act-main [data-act="retry"]');
  out.retried = shot(view);
  await view.click('#act-side [data-act="back"]');
  out.back = shot(view);
}

/** The steps of each scenario, in order. */
const DRIVES: readonly [string, (view: WiredEnv, out: Record<string, unknown>) => Promise<void>][] = [
  ['flow', driveFlow1],
  ['flow', driveFlow2],
  ['active', driveActive],
  ['error', driveError],
];

export async function drive(view: WiredEnv, name: string) {
  const out: Record<string, unknown> = { loaded: shot(view) };
  for (const [scenario, steps] of DRIVES) if (scenario === name) await steps(view, out);
  return out;
}
