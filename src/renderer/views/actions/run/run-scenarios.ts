// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Canned data and steps for the run page and the job page of the Actions tab
// (actions-run-view.js): the legacy capture and the React equivalence test
// both run these. Goldens: testing/golden/r8/__goldens__/run-*.json.
/// <reference types="node" />

export const NOW = Date.UTC(2026, 0, 1, 15, 30);
const MIN = 60 * 1000;
const iso = (ago: number) => new Date(NOW - ago).toISOString();

export type Results = Record<string, unknown>;
const ok = (value: unknown) => () => Promise.resolve(value);

export const REPO_PATH = '/home/user/demo-shop';
const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';

const repo = (canWrite: boolean) => ({
  nameWithOwner: 'acme/demo-shop',
  url: 'https://github.com/acme/demo-shop',
  host: 'github.com',
  owner: 'acme',
  repo: 'demo-shop',
  permission: canWrite ? 'write' : 'read',
  canWrite,
  isAdmin: false,
  defaultBranch: 'main',
});

const REMOTE = { getProjects: ok([]), getProjectTree: ok({ projects: [] }), remoteAccessStatus: ok({ enabled: false, running: false, port: null, error: null, clients: [], paired: 0 }), listRemoteDevices: ok([]) };

const workflows = (canWrite: boolean) =>
  ok({
    ok: true,
    repo: repo(canWrite),
    remotes: [],
    lockfile: false,
    workflows: [
      { id: 11, name: 'CI', path: '.github/workflows/ci.yml', state: 'active' },
      { id: 12, name: 'Deploy', path: '.github/workflows/deploy.yml', state: 'active' },
    ],
  });

interface JobState {
  status: string;
  conclusion: string | null;
  startAgo: number | null;
  endAgo: number | null;
}

const job = (id: number, name: string, { status, conclusion, startAgo, endAgo }: JobState, extra: Record<string, unknown> = {}) => ({
  id,
  runId: 900,
  name,
  status,
  conclusion,
  createdAt: iso(20 * MIN),
  startedAt: startAgo === null ? null : iso(startAgo),
  completedAt: endAgo === null ? null : iso(endAgo),
  url: `https://github.com/acme/demo-shop/actions/runs/900/job/${id}`,
  sha: SHA,
  labels: ['ubuntu-latest'],
  runnerName: 'runner-1',
  runnerGroup: 'GitHub Actions',
  steps: [],
  ...extra,
});

const run = (extra: Record<string, unknown> = {}) => ({
  id: 900,
  number: 42,
  title: 'Fix the <cart> total',
  workflow: 'CI',
  path: '.github/workflows/ci.yml',
  status: 'completed',
  conclusion: 'success',
  event: 'push',
  branch: 'main',
  sha: SHA,
  actor: 'ada',
  triggeringActor: 'ada',
  pullRequests: [],
  attempt: 1,
  createdAt: iso(20 * MIN),
  startedAt: iso(19 * MIN),
  updatedAt: iso(10 * MIN),
  url: 'https://github.com/acme/demo-shop/actions/runs/900',
  ...extra,
});

const yamlJobs = [
  { key: 'lint', name: 'Lint' },
  { key: 'test', name: 'Test', needs: ['lint'], matrix: true },
  { key: 'build', name: 'Build', needs: ['test'] },
  { key: 'deploy', name: 'Deploy', needs: ['build'] },
];

const successJobs = [
  job(1, 'Lint', { status: 'completed', conclusion: 'success', startAgo: 19 * MIN, endAgo: 17 * MIN }),
  job(2, 'Test (node 20)', { status: 'completed', conclusion: 'success', startAgo: 17 * MIN, endAgo: 13 * MIN }),
  job(3, 'Test (node 22)', { status: 'completed', conclusion: 'success', startAgo: 17 * MIN, endAgo: 12 * MIN }),
  job(4, 'Build', { status: 'completed', conclusion: 'success', startAgo: 12 * MIN, endAgo: 10 * MIN }),
];

const artifact = (id: number, name: string, size: number, { digest, expires }: { digest: string | null; expires: number | null }) => ({
  id,
  name,
  size,
  digest,
  expiresAt: expires === null ? null : new Date(NOW + expires).toISOString(),
});

const log = [
  '2026-01-01T15:00:01.0000000Z ##[group]Run npm test',
  '2026-01-01T15:00:01.5000000Z npm test -- --ci',
  '2026-01-01T15:00:02.0000000Z ##[endgroup]',
  '2026-01-01T15:00:03.0000000Z > demo@1.0.0 test',
  '2026-01-01T15:00:04.0000000Z PASS src/cart.test.js',
  '2026-01-01T15:00:05.0000000Z ##[error]FAIL src/<total>.test.js',
  '2026-01-01T15:00:06.0000000Z ##[warning]Deprecated call',
  '2026-01-01T15:00:07.0000000Z Error: expected 3 received 4',
  '',
].join('\n');

/** What main answers for the log of a step: the third one's is long, the second one's is not there yet. */
function stepLog(step: number) {
  if (step === 3) return { ok: true, text: log, truncated: true };
  if (step === 2) return { ok: false, error: 'not found', pending: true };
  return { ok: true, text: '2026-01-01T15:00:01.0000000Z Hello\n', truncated: false };
}

const steps = [
  { number: 1, name: 'Set up job', status: 'completed', conclusion: 'success', startedAt: iso(9 * MIN), completedAt: iso(9 * MIN - 2000) },
  { number: 2, name: 'Checkout', status: 'completed', conclusion: 'success', startedAt: iso(9 * MIN - 2000), completedAt: iso(9 * MIN - 5000) },
  { number: 3, name: 'Run <tests>', status: 'completed', conclusion: 'failure', startedAt: iso(9 * MIN - 5000), completedAt: iso(8 * MIN) },
  { number: 4, name: 'Upload report', status: 'completed', conclusion: 'skipped', startedAt: null, completedAt: null },
  { number: 5, name: 'Deploy preview', status: 'in_progress', conclusion: null, startedAt: iso(30000), completedAt: null },
  { number: 6, name: 'Post cleanup', status: 'queued', conclusion: null, startedAt: null, completedAt: null },
];

const failedJob = job(7, 'Test (node 20)', { status: 'completed', conclusion: 'failure', startAgo: 9 * MIN, endAgo: 8 * MIN }, { steps });

export interface Scenario {
  results: Results;
  /** The page the view opens on, as openActionsRun takes it. */
  open: { runId: number; jobId?: number; attempt?: number | null };
  /** The steps after load: names the driver in run-view.golden.test.tsx understands. */
  steps: string[];
}

export const SCENARIOS: Record<string, Scenario> = {
  success: {
    open: { runId: 900 },
    results: {
      ...REMOTE,
      getActionsWorkflows: workflows(true),
      getActionsRun: ok({
        ok: true,
        run: run(),
        jobs: successJobs,
        attempt: 1,
        attempts: 1,
        workflow: { jobs: yamlJobs },
        annotations: {},
        artifacts: [artifact(5, 'coverage', 2_345_678, { digest: 'sha256:0123456789abcdef0123456789abcdef', expires: 3 * 24 * 60 * MIN }), artifact(6, 'dist', 512, { digest: null, expires: null })],
        pendingDeployments: [],
        approvals: [],
        concurrency: [],
        rate: { remaining: 4000, limit: 5000 },
      }),
      saveActionsArtifact: ok({ ok: true, message: 'Saved coverage.' }),
    },
    steps: ['graph-toggle', 'zoom-out', 'artifact-download', 'usage'],
  },
  failed: {
    open: { runId: 900, attempt: 2 },
    results: {
      ...REMOTE,
      getActionsWorkflows: workflows(false),
      getActionsRun: ok({
        ok: true,
        run: run({ conclusion: 'failure', event: 'pull_request', pullRequests: [{ number: 17 }], attempt: 2 }),
        jobs: [job(1, 'Lint', { status: 'completed', conclusion: 'success', startAgo: 19 * MIN, endAgo: 17 * MIN }), failedJob, job(8, 'Orphan', { status: 'completed', conclusion: 'cancelled', startAgo: 17 * MIN, endAgo: 16 * MIN })],
        attempt: 2,
        attempts: 3,
        workflow: { jobs: yamlJobs, error: 'the file has a <syntax> problem' },
        annotations: {
          1: [{ level: 'warning', title: 'Unused', message: 'x is never used', path: 'src/a.js', startLine: 12 }],
          7: {
            items: [
              { level: 'failure', title: '', message: 'Process completed with exit code 1.', path: '.github' },
              { level: 'notice', message: 'See the log', path: 'src/<b>.js' },
            ],
            total: 5,
          },
        },
        artifacts: [artifact(9, 'report <html>', 1024 * 1024 * 12, { digest: 'sha256:fedcba9876543210fedcba9876543210', expires: -1000 })],
        pendingDeployments: [],
        approvals: [],
        concurrency: [],
        rate: null,
      }),
    },
    steps: ['usage'],
  },
  waiting: {
    open: { runId: 900 },
    results: {
      ...REMOTE,
      getActionsWorkflows: workflows(true),
      getActionsRun: ok({
        ok: true,
        run: run({ status: 'waiting', conclusion: null, event: 'workflow_dispatch', updatedAt: iso(MIN), pullRequests: [] }),
        jobs: [job(1, 'Lint', { status: 'completed', conclusion: 'success', startAgo: 19 * MIN, endAgo: 17 * MIN }), job(2, 'Test (node 20)', { status: 'in_progress', conclusion: null, startAgo: 5 * MIN, endAgo: null }), job(3, 'Test (node 22)', { status: 'queued', conclusion: null, startAgo: null, endAgo: null })],
        attempt: 1,
        attempts: 1,
        workflow: { jobs: yamlJobs },
        annotations: {},
        artifacts: [],
        pendingDeployments: [
          { environment: { id: 3, name: 'production' }, canApprove: true, reviewers: [{ name: 'ada' }, { name: 'grace' }], waitTimer: 30, waitTimerStartedAt: iso(10 * MIN) },
          { environment: { id: 4, name: 'staging <eu>' }, canApprove: false, reviewers: [], waitTimer: 5, waitTimerStartedAt: iso(20 * MIN) },
        ],
        approvals: [
          { state: 'approved', user: 'ada', environments: ['dev'], comment: 'ship <it>' },
          { state: 'rejected', user: 'bob', environments: ['dev', 'qa'], comment: '' },
        ],
        concurrency: [
          {
            name: 'deploy-main',
            members: [
              { runId: 899, position: 0 },
              { runId: 900, position: 1 },
            ],
          },
        ],
        rate: { remaining: 150, limit: 5000, resetAt: iso(-30 * MIN) },
      }),
    },
    steps: ['approve-dialog'],
  },
  fork: {
    open: { runId: 900 },
    results: {
      ...REMOTE,
      getActionsWorkflows: workflows(true),
      getActionsRun: ok({
        ok: true,
        run: run({ status: 'completed', conclusion: 'action_required', event: 'pull_request_target', pullRequests: [{ number: 3 }], triggeringActor: '' }),
        jobs: [],
        attempt: 1,
        attempts: 1,
        workflow: { jobs: [] },
        annotations: {},
        artifacts: [],
        pendingDeployments: [],
        approvals: [],
        concurrency: [],
      }),
    },
    steps: [],
  },
  job: {
    open: { runId: 900, jobId: 7 },
    results: {
      ...REMOTE,
      getActionsWorkflows: workflows(true),
      getActionsRun: ok({
        ok: true,
        run: run({ conclusion: 'failure' }),
        jobs: [failedJob],
        attempt: 1,
        attempts: 1,
        workflow: { jobs: yamlJobs },
        annotations: {},
        artifacts: [],
        pendingDeployments: [],
        approvals: [],
        concurrency: [],
      }),
      getActionsJob: ok({ ok: true, job: failedJob, annotations: [{ level: 'failure', title: 'Test', message: 'Exit 1', path: 'src/a.js', startLine: 3 }] }),
      getActionsStepLog: (_project: string, _repo: string, opts: { step: number }) => Promise.resolve(stepLog(opts.step)),
      saveActionsLog: ok({ ok: true, message: 'Log saved.' }),
    },
    steps: ['open-step-2', 'retry-step-2', 'open-step-1', 'timestamps', 'search', 'next-hit', 'fold-group', 'collapse-all'],
  },
  controls: {
    open: { runId: 900, attempt: 2 },
    results: {
      ...REMOTE,
      getActionsWorkflows: workflows(true),
      getActionsRun: ok({
        ok: true,
        run: run({ status: 'in_progress', conclusion: null, attempt: 2, updatedAt: iso(MIN) }),
        jobs: [job(1, 'Lint', { status: 'completed', conclusion: 'success', startAgo: 19 * MIN, endAgo: 17 * MIN }), job(2, 'Test (node 20)', { status: 'in_progress', conclusion: null, startAgo: 5 * MIN, endAgo: null })],
        attempt: 2,
        attempts: 2,
        workflow: { jobs: yamlJobs },
        annotations: {},
        artifacts: [],
        pendingDeployments: [],
        approvals: [],
        concurrency: [],
      }),
      editActions: ok({ ok: true, message: 'Cancelling the run.' }),
    },
    steps: ['link-copy', 'copy-done', 'attempt-menu', 'run-more', 'cancel-dialog', 'dialog-cancel', 'cancel-dialog', 'dialog-submit'],
  },
  'controls-done': {
    open: { runId: 900 },
    results: {
      ...REMOTE,
      getActionsWorkflows: workflows(true),
      getActionsRun: ok({
        ok: true,
        run: run({ conclusion: 'failure' }),
        jobs: [job(1, 'Lint', { status: 'completed', conclusion: 'success', startAgo: 19 * MIN, endAgo: 17 * MIN }), failedJob],
        attempt: 1,
        attempts: 1,
        workflow: { jobs: yamlJobs },
        annotations: { 7: [{ level: 'failure', message: 'Exit 1', path: 'src/a.js', startLine: 3 }] },
        artifacts: [artifact(5, 'coverage', 2048, { digest: null, expires: null })],
        pendingDeployments: [],
        approvals: [],
        concurrency: [],
      }),
      openFileWindow: ok(true),
      editActions: ok({ ok: false, error: 'GitHub said <no>.' }),
    },
    steps: ['rerun-menu', 'run-more', 'open-annotation', 'artifact-delete', 'dialog-submit', 'dialog-cancel'],
  },
  error: {
    open: { runId: 900, jobId: 7 },
    results: {
      ...REMOTE,
      getActionsWorkflows: workflows(true),
      getActionsRun: ok({ ok: false, error: 'GitHub said <no>.', code: 'not-found' }),
      getActionsJob: ok({ ok: false, error: 'Sign in again.', code: 'gh-auth' }),
    },
    steps: [],
  },
  jobless: {
    open: { runId: 900, jobId: 20 },
    results: {
      ...REMOTE,
      getActionsWorkflows: workflows(true),
      getActionsRun: ok({
        ok: true,
        run: run({ status: 'in_progress', conclusion: null }),
        jobs: [job(20, 'Queued job', { status: 'queued', conclusion: null, startAgo: null, endAgo: null })],
        attempt: 1,
        attempts: 1,
        workflow: { jobs: [] },
        annotations: {},
        artifacts: [],
        pendingDeployments: [],
        approvals: [],
        concurrency: [],
      }),
      getActionsJob: ok({ ok: true, job: job(20, 'Queued job', { status: 'queued', conclusion: null, startAgo: null, endAgo: null }, { labels: [], runnerName: '' }), annotations: [] }),
    },
    steps: [],
  },
};
