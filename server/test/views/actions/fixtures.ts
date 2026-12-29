// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Made-up answers of the Actions methods, for the tests of the Actions views.
import type { ActionsRepo, Job, Run, RunAnswer, RunsAnswer, Step, Workflow, WorkflowsAnswer } from '@axiboard/shared/remote/dto-actions';

export const DONE = '\u0000done';
export const SITE = 'https://example.test/acme/widgets';

export const run = (over: Partial<Run> = {}): Run => ({
  id: 11,
  number: 7,
  attempt: 1,
  title: 'Fix the parser',
  workflowId: 5,
  workflow: 'CI',
  path: '.github/workflows/ci.yml',
  event: 'push',
  status: 'completed',
  conclusion: 'success',
  branch: 'main',
  sha: 'abcdef1234567890',
  actor: 'ann',
  triggeringActor: 'ann',
  headRepository: 'acme/widgets',
  fromFork: false,
  pullRequests: [],
  commit: null,
  createdAt: '2026-01-02T10:00:00Z',
  startedAt: '2026-01-02T10:00:00Z',
  updatedAt: '2026-01-02T10:01:00Z',
  url: `${SITE}/actions/runs/11`,
  ...over,
});

export const workflow = (over: Partial<Workflow> = {}): Workflow => ({ id: 5, name: 'CI', path: '.github/workflows/ci.yml', file: 'ci.yml', state: 'active', url: `${SITE}/actions/workflows/ci.yml`, dynamic: false, ...over });

export const repoInfo = (over: Partial<ActionsRepo> = {}): ActionsRepo => ({
  nameWithOwner: 'acme/widgets',
  url: SITE,
  host: 'example.test',
  owner: 'acme',
  repo: 'widgets',
  permission: 'ADMIN',
  canWrite: true,
  isAdmin: true,
  archived: false,
  fork: false,
  defaultBranch: 'main',
  ...over,
});

export const runsAnswer = (runs: Run[], over: { total?: number; page?: number; notice?: string } = {}): Extract<RunsAnswer, { ok: true }> => ({ ok: true, total: runs.length, page: 1, perPage: 25, runs, text: '', rate: null, ...over });

export const workflowsAnswer = (workflows: Workflow[] = [workflow()], repo: Partial<ActionsRepo> = {}): Extract<WorkflowsAnswer, { ok: true }> => ({ ok: true, repo: repoInfo(repo), workflows, lockfile: false, rate: null });

export const step = (over: Partial<Step> = {}): Step => ({ number: 1, name: 'Set up', status: 'completed', conclusion: 'success', startedAt: '2026-01-02T10:00:00Z', completedAt: '2026-01-02T10:00:05Z', ...over });

export const job = (over: Partial<Job> = {}): Job => ({
  id: 31,
  name: 'build',
  status: 'completed',
  conclusion: 'success',
  startedAt: '2026-01-02T10:00:00Z',
  completedAt: '2026-01-02T10:00:45Z',
  url: `${SITE}/actions/runs/11/job/31`,
  runId: 11,
  attempt: 1,
  runnerName: 'runner-one',
  runnerGroup: 'default',
  labels: ['linux'],
  sha: 'abcdef1234567890',
  steps: [step()],
  ...over,
});

export type ReadRunAnswer = Extract<RunAnswer, { ok: true }>;

export const runAnswer = (over: Partial<ReadRunAnswer> = {}): ReadRunAnswer => ({
  ok: true,
  run: run(),
  attempt: 1,
  attempts: 1,
  jobs: [job()],
  artifacts: [],
  pendingDeployments: [],
  approvals: [],
  concurrency: [],
  annotations: {},
  workflow: { jobs: [], error: null, dynamic: false },
  rate: null,
  ...over,
});

export const deployment = (canApprove: boolean, id: number | null = 7): ReadRunAnswer['pendingDeployments'][number] => ({
  environment: { id, name: 'production', url: `${SITE}/deployments` },
  waitTimer: 0,
  waitTimerStartedAt: null,
  canApprove,
  reviewers: [
    { type: 'User', name: 'ann' },
    { type: 'User', name: 'bo' },
  ],
});

/** What a download the computer prepares takes: the file, one piece, and letting it go. */
export const download = (name: string) => ({
  prepare: { ok: true, download: 'd1', name, size: 3 },
  chunk: { ok: true, base64: Buffer.from('abc').toString('base64'), size: 3, modified: 1 },
});
