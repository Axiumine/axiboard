// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The answers of the Actions methods (get-actions-*, edit-actions), the Task Manager's
// (get-process-usage, get-project-disk-usage, stop-owner, ...) and the tasks'
// (list-project-tasks, get-task-run): JSON as the desktop sends it.

export type ErrorCode = 'gh-missing' | 'gh-auth' | 'no-github-remote' | 'not-found' | 'rate-limited' | 'bad-request' | 'gh-failed' | 'git-failed' | 'not-admin' | 'conflict' | 'forbidden';

/** `code` is an ErrorCode, or one that a newer desktop sends. */
export type Failure = { ok?: false; error?: string; code?: string };
export type Remotes = { remote?: string; remotes?: { name: string; host: string; slug: string }[] };
export type Rate = { limit: number; remaining: number; resetAt: number | null };

export type ActionsRepo = {
  nameWithOwner: string;
  url: string;
  host: string;
  owner: string;
  repo: string;
  permission: string | null;
  canWrite: boolean;
  isAdmin: boolean;
  archived: boolean;
  fork: boolean;
  defaultBranch: string | null;
};

export type Workflow = { id: number; name: string; path: string; file: string; state: string; url: string; dynamic: boolean };
export type WorkflowsAnswer = (Remotes & { ok: true; repo: ActionsRepo; workflows: Workflow[]; lockfile: boolean; rate: Rate | null }) | (Failure & Remotes);

export type Run = {
  id: number;
  number: number;
  attempt: number;
  title: string;
  workflowId: number | null;
  workflow: string;
  path: string;
  event: string;
  status: string | null;
  conclusion: string | null;
  branch: string;
  sha: string;
  actor: string;
  triggeringActor: string;
  headRepository: string;
  fromFork: boolean;
  pullRequests: { number: number; head: string; base: string }[];
  commit: { id: string; message: string; author: string } | null;
  createdAt: string | null;
  startedAt: string | null;
  updatedAt: string | null;
  url: string;
};
export type RunsAnswer = (Remotes & { ok: true; total: number; page: number; perPage: number; runs: Run[]; text: string; notice?: string; rate: Rate | null }) | (Failure & Remotes);

export type Step = { number: number; name: string; status: string | null; conclusion: string | null; startedAt: string | null; completedAt: string | null };
export type Job = {
  id: number;
  name: string;
  status: string | null;
  conclusion: string | null;
  startedAt: string | null;
  completedAt: string | null;
  url: string;
  runId: number | null;
  attempt: number;
  runnerName: string;
  runnerGroup: string;
  labels: string[];
  sha: string;
  steps: Step[];
};
export type Artifact = { id: number; name: string; size: number; digest: string | null; expiresAt: string | null };
export type PendingDeployment = {
  environment: { id: number | null; name: string; url: string };
  waitTimer: number;
  waitTimerStartedAt: string | null;
  canApprove: boolean;
  reviewers: { type: string; name: string }[];
};
export type Approval = { state: string; user: string; comment: string; environments: string[] };
export type Annotation = { path: string; startLine: number | null; endLine: number | null; level: string; title: string; message: string; details: string; url: string };
export type YamlJob = { key: string; name: string; needs: string[]; matrix: boolean; uses: string | null };

export type RunAnswer =
  | (Remotes & {
      ok: true;
      run: Run;
      attempt: number;
      attempts: number;
      jobs: Job[];
      artifacts: Artifact[];
      pendingDeployments: PendingDeployment[];
      approvals: Approval[];
      concurrency: { name: string; members: { runId: number | null; position: number | null }[] }[];
      annotations: Record<string, { items: Annotation[]; total: number }>;
      workflow: { jobs: YamlJob[]; error: string | null; dynamic: boolean };
      rate: Rate | null;
    })
  | (Failure & Remotes);

export type JobAnswer = { ok: true; job: Job; annotations: Annotation[]; rate: Rate | null } | Failure;
export type LogAnswer = { ok: true; text: string; truncated: boolean } | (Failure & { pending?: boolean });
// `error` on an answer that is ok: the file is there but YAML cannot read it.
export type FileAnswer = { ok: true; path: string; ref: string; text: string; error?: string } | Failure;

export type DispatchField = { name: string; type: 'string' | 'boolean' | 'choice' | 'number' | 'environment'; description: string; required: boolean; default: string; options: string[] };
export type DispatchAnswer =
  | {
      ok: true;
      workflow: Workflow;
      ref: string;
      defaultBranch: string | null;
      canWrite: boolean;
      fields: DispatchField[];
      environments: string[];
      events: string[];
      schedule: { cron: string; timezone: string }[];
      available: boolean;
      reason: string;
    }
  | Failure;
export type RefsAnswer = { ok: true; defaultBranch: string | null; branches: string[]; tags: string[] } | Failure;

export type Cache = { id: number; key: string; ref: string; version: string; size: number; createdAt: string | null; lastAccessedAt: string | null };
export type CachesAnswer = { ok: true; caches: Cache[]; total: number; page: number; perPage: number; usage: { count: number; size: number } | null } | Failure;
export type Runner = { id: number; name: string; os: string; status: 'idle' | 'active' | 'offline'; busy: boolean; ephemeral: boolean; labels: { name: string; custom: boolean }[] };
export type RunnersAnswer = { ok: true; admin: boolean; runners: Runner[]; total: number; repo: ActionsRepo } | Failure;
/** A job (or a whole run) that has not started: actions-pending.ts's PendingJob. */
export type PendingJob = {
  key: string;
  runId: number;
  attempt: number;
  jobId: number | null;
  workflow: string;
  title: string;
  job: string;
  branch: string;
  event: string;
  actor: string;
  labels: string[];
  state: string;
  reason: string;
  url: string;
  since: string;
};
export type PendingJobsAnswer = (Remotes & { ok: true; owner: string; repo: string; jobs: PendingJob[]; runs: number; truncated: boolean; runnersComplete: boolean; rate: Rate | null }) | (Failure & Remotes);
export type Deployment = {
  id: number;
  environment: string;
  state: string;
  ref: string;
  sha: string;
  creator: string;
  createdAt: string | null;
  status: string;
  logUrl: string;
  environmentUrl: string;
  actions: { runId: number; jobId: number | null } | null;
};
export type DeploymentsAnswer =
  | {
      ok: true;
      environments: { id: number; name: string; active: Deployment | null }[];
      deployments: Deployment[];
      totalCount: number;
      hasNextPage: boolean;
      endCursor: string | null;
    }
  | Failure;

export type EditParams =
  | { kind: 'dispatch'; workflowId: number | string; ref: string; inputs?: Record<string, string> }
  | { kind: 'rerun'; runId: number; failedOnly?: boolean; debug?: boolean }
  | { kind: 'rerun-job'; jobId: number; debug?: boolean }
  | { kind: 'cancel' | 'force-cancel' | 'delete-run' | 'delete-logs' | 'approve-fork'; runId: number }
  | { kind: 'enable' | 'disable'; workflowId: number | string }
  | { kind: 'review-deployments'; runId: number; environmentIds: number[]; state: 'approved' | 'rejected'; comment?: string }
  | { kind: 'delete-artifact'; artifactId: number }
  | { kind: 'delete-cache'; cacheId: number }
  | { kind: 'runner-remove'; runnerId: number }
  | { kind: 'runner-labels'; runnerId: number; labels: string[] };
export type EditAnswer = { ok: true; kind: string; message: string; runId?: number; url?: string | null } | Failure;

// --- The Task Manager (get-process-usage and its stops) ---

/** One process of a session's or task's tree, root first, `depth` below the root. */
export type OwnedProcess = {
  pid: number;
  ppid: number;
  rssBytes: number;
  /** null where the computer does not measure CPU (Windows). */
  cpu: number | null;
  name: string;
  depth: number;
  command: string | null;
  /** The name, or the interpreter with its script ("node cli.js"). */
  label: string;
};

/** A live session or a running task, measured over its whole process tree. */
export type Owner = {
  kind: 'session' | 'task';
  /** Session id; for a task, its project path and label joined. */
  id: string;
  pid: number | null;
  type: 'cli' | 'terminal' | 'task';
  runtime?: string | null;
  projectPath: string | null;
  /** Tasks only. */
  label?: string;
  startedAt: number | null;
  busy?: boolean;
  stopRequested: boolean;
  rssBytes: number;
  cpu: number | null;
  processCount: number;
  processes: OwnedProcess[];
  /** False when its pid was not in the process table. */
  found: boolean;
};

/** A disk of the computer and its free space; the one of home and the projects is primary and first. */
export type Disk = { name: string; mount: string; totalBytes: number; freeBytes: number; primary: boolean };

/** What each memory number is: the footprint Activity Monitor shows (macOS), the resident size, or the working set (Windows). */
export type MemoryMeasure = 'footprint' | 'rss' | 'working-set';

export type ProcessUsage = {
  platform: string;
  totalMemBytes: number;
  /** In use on the whole computer (from a desktop of 5.6.1 or later). */
  usedMemBytes?: number;
  /** How busy the processors of the whole computer are, 0 to 100 (from a desktop of 3.0.2 or later); null when it is not known yet. */
  cpuPercent?: number | null;
  memoryMeasure?: MemoryMeasure;
  /** Axiboard's own processes: the app, its helpers and the terminal host (herdr-core). */
  app: { rssBytes: number; cpu: number | null; processCount: number };
  /** The app and every session and task together (5.6.1 or later). */
  axiboard?: { rssBytes: number; processCount: number };
  /** Free disk space (5.6.1 or later). */
  disks?: Disk[];
  /** Heaviest first. */
  owners: Owner[];
  sampledAt: number;
};

/** What names an owner to stop-owner, kill-owned-process and force-stop-owner: nothing else is accepted. */
export type OwnerRef = { kind: 'session'; id: string } | { kind: 'task'; projectPath: string; label: string };

/** A task's run, as get-task-run answers (task-manager.js serializeRun, with its output). */
export type TaskRun = {
  projectPath: string;
  label: string;
  state: string;
  running: boolean;
  startedAt: number | null;
  endedAt: number | null;
  exitCode: number | null;
  signal: string | null;
  error: string | null;
  stopRequested: boolean;
  /** A task of its own, or a compound (its children run it). */
  type?: string;
  virtual?: boolean;
  output?: string;
};

/** The answer of get-task-run: the run with its output, `{ error }` when the folder or label is refused, null when it never ran. */
export type TaskRunAnswer = TaskRun | { error: string } | null;

/** One task of list-project-tasks (task-manager.js listTasks): the file's fields, and its run without output. */
export type ProjectTask = {
  label: string;
  type?: string;
  detail?: string;
  /** Why the task cannot run, and false when it is of a kind that cannot. */
  error?: string | null;
  supported?: boolean;
  /** Where its file is: `inherited` from a parent project, for a worktree that has none of its own. */
  taskSource?: { filePath: string; inherited: boolean; parentPath?: string } | null;
  run?: TaskRun | null;
};

export type ProjectTasksAnswer = { tasks: ProjectTask[]; error: string | null; hasTaskFile: boolean };

/** The answer of stop-owner, force-stop-owner and kill-owned-process. */
export type OwnerActionResult = { ok?: boolean; error?: string } | null;

export type { ProjectDiskUsage } from '../usage-chart';
