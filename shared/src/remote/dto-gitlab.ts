// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The answers of the GitLab methods (get-gitlab-*, edit-gitlab-*; src/main/remote-gitlab.ts and the modules in
// src/main/gitlab/): JSON as call() sends it, so undefined comes as null. Each answer is `{ ok: true, ... }` or
// `{ error, code }`; GitLab's tiers and versions differ, so a field a server does not give comes empty or null.

/** Why a call did not work, in words to show. Codes: glab-missing, glab-auth, no-project, not-found, forbidden, rate-limited, network, bad-request, conflict, stale, not-allowed, glab-failed. */
export type GitlabFailure = { ok?: false; error?: string; code?: string };

/** What an answer of a project says of the project: the remote used, the ones there are, where it lives. */
export type GitlabProject = {
  remote?: string;
  remotes?: { name: string; slug: string }[];
  host?: string;
  /** The project's path (group/subgroup/project). The issues call it `nameWithOwner`. */
  fullPath?: string;
  nameWithOwner?: string;
};

// --- Status (gitlab/status.ts) ---

export type GitlabHostLogin = { host: string; signedIn: boolean; tokenSource: string | null; error: string | null };
export type GitlabTarget = { host: string; path: string; remote: string; remotes: { name: string; host: string; slug: string }[] };

/** What the tab knows of a folder: `ready` is the only state with data to show; the others say what to do first. */
export type GitlabStatus =
  | { state: 'ready'; target: GitlabTarget; hosts: GitlabHostLogin[] }
  | { state: 'glab-missing'; error: string }
  | { state: 'no-project'; error: string; otherHosts: string[]; hosts: GitlabHostLogin[] }
  | { state: 'signed-out'; target: GitlabTarget; hosts: GitlabHostLogin[]; error: string }
  | { state: 'failed'; error: string; code: string };
export type StatusAnswer = GitlabStatus | GitlabFailure;

// --- Merge requests (gitlab/merge-request*.ts) ---

export type MrPerson = { id: number; username: string; name: string; avatar: string | null };
export type MrLabel = { name: string; /** Six hex digits without the `#`, or empty. */ color: string; description: string };
export type MrMilestone = { id: number; iid: number; title: string; state: string; dueDate: string | null };
export type MrTone = 'ok' | 'wait' | 'blocked' | 'none';
export type MrMergeability = { code: string; text: string; tone: MrTone };
export type PipelineMark = { id: number; status: string; url: string | null };

export type MergeRequestRow = {
  iid: number;
  id: number;
  title: string;
  url: string;
  /** opened, merged, closed or locked. */
  state: string;
  draft: boolean;
  /** `group/project!12`. */
  ref: string;
  author: MrPerson;
  createdAt: string | null;
  updatedAt: string | null;
  mergedAt: string | null;
  closedAt: string | null;
  labels: MrLabel[];
  assignees: MrPerson[];
  reviewers: MrPerson[];
  milestone: MrMilestone | null;
  sourceBranch: string;
  targetBranch: string;
  comments: number;
  upvotes: number;
  hasConflicts: boolean;
  mergeability: MrMergeability;
  pipeline: PipelineMark | null;
  approval: { approved: boolean; left: number } | null;
  sha: string;
};

export type MergeRequestHead = MergeRequestRow & {
  description: string;
  mergeWhenPipelineSucceeds: boolean;
  squash: boolean;
  removeSourceBranch: boolean;
  changesCount: number;
  divergedCommits: number;
  rebaseInProgress: boolean;
  mergeError: string | null;
  blockingDiscussionsResolved: boolean;
  locked: boolean;
  mergedBy: MrPerson | null;
  closedBy: MrPerson | null;
  canMerge: boolean;
  subscribed: boolean;
  sourceProjectId: number;
  targetProjectId: number;
};

export type MrNote = {
  id: number;
  author: MrPerson;
  createdAt: string | null;
  updatedAt: string | null;
  edited: boolean;
  body: string;
  mine: boolean;
  resolvable: boolean;
  resolved: boolean;
};
export type MrTimelineItem =
  | { kind: 'note'; id: string; discussionId: string; note: MrNote }
  | { kind: 'event'; id: string; type: string; actor: MrPerson; createdAt: string | null; body: string }
  | { kind: 'thread'; id: string; resolvable: boolean; resolved: boolean; resolvedBy: MrPerson | null; resolvedAt: string | null; notes: MrNote[]; position: { path: string; oldLine: number | null; newLine: number | null } | null };

export type MrApprovals = { approved: boolean; required: number; left: number; approvedBy: MrPerson[]; userHasApproved: boolean; userCanApprove: boolean };
export type MrCommit = { sha: string; shortId: string; title: string; message: string; authorName: string; authoredAt: string | null; url: string | null };
export type MrFile = { path: string; oldPath: string; status: 'added' | 'deleted' | 'renamed' | 'modified'; diff: string; insertions: number; deletions: number; tooLarge: boolean; collapsed: boolean };
export type MrPipeline = PipelineMark & { iid: number; ref: string; sha: string; source: string; createdAt: string | null; updatedAt: string | null };
export type MrJob = { id: number; name: string; stage: string; status: string; allowFailure: boolean; duration: number | null; url: string | null };

export type MergeRequestsAnswer =
  | GitlabFailure
  | (GitlabProject & {
      ok: true;
      state: 'opened' | 'merged' | 'closed' | 'all';
      page: number;
      items: MergeRequestRow[];
      nextPage: number | null;
      total: number | null;
      /** How many there are in each state for the same filters; null when GitLab did not say. */
      counts: { opened: number | null; merged: number | null; closed: number | null; all: number | null };
      /** The rows' pipeline and approval were added from GraphQL. */
      decorated: boolean;
    });

/** One part of a merge request's page. */
export type MergeRequestAnswer =
  | GitlabFailure
  | (GitlabProject &
      (
        | { ok: true; part: 'overview'; head: MergeRequestHead; timeline: { items: MrTimelineItem[]; truncated: boolean; error: string | null }; approvals: MrApprovals | null; me: string | null }
        | { ok: true; part: 'commits'; commits: MrCommit[]; truncated: boolean }
        | { ok: true; part: 'changes'; files: MrFile[]; truncated: boolean }
        | { ok: true; part: 'pipelines'; pipelines: MrPipeline[] }
        | { ok: true; part: 'jobs'; pipeline: number; jobs: MrJob[]; truncated: boolean }
      ));

export type MrBranch = { name: string; default: boolean; protected: boolean };
export type MergeRequestCandidatesAnswer = GitlabFailure | (GitlabProject & { ok: true; more: boolean } & ({ kind: 'labels'; items: MrLabel[] } | { kind: 'users'; items: MrPerson[] } | { kind: 'milestones'; items: MrMilestone[] } | { kind: 'branches'; items: MrBranch[] }));

/** The kinds `templates` (the list, and the branch read) and `template` (one's text). */
export type MergeRequestTemplatesAnswer = GitlabFailure | { ok: true; items?: { name: string; path: string }[]; ref?: string; text?: string };

/** A change that worked: `message` is the sentence to show ('' shows nothing). */
export type MergeRequestEditAnswer = GitlabFailure | { ok: true; kind: string; message: string; result: unknown };

// --- Issues (gitlab/issues*.ts) ---

export type IssuePerson = { id: string; login: string; name: string; avatar: string | null };
export type IssueLabel = { id: string; name: string; color: string; textColor: string; description: string; scoped: boolean };
export type IssueMilestone = { id: string; number: number; title: string; dueOn: string | null; state: string };

export type IssueRow = {
  number: number;
  title: string;
  url: string;
  state: 'OPEN' | 'CLOSED';
  createdAt: string | null;
  closedAt: string | null;
  updatedAt: string | null;
  author: string;
  authorAvatar: string | null;
  comments: number;
  upvotes: number;
  mergeRequests: number;
  confidential: boolean;
  locked: boolean;
  dueDate: string | null;
  weight: number | null;
  type: string;
  labels: IssueLabel[];
  assignees: IssuePerson[];
  milestone: { id: string; number: number; title: string } | null;
};

export type IssueFilter = {
  state?: 'opened' | 'closed' | 'all';
  search?: string;
  author?: string;
  assignee?: string;
  labels?: string[];
  milestone?: string;
  confidential?: 'any' | 'only' | 'not';
  sort?: string;
};

export type IssuesAnswer =
  | GitlabFailure
  | (GitlabProject & {
      ok: true;
      filter: Required<IssueFilter>;
      page: number;
      items: IssueRow[];
      nextPage: number | null;
      totalCount: number | null;
      openCount: number | null;
      closedCount: number | null;
    });

export type IssueReaction = { name: string; count: number; mine: boolean; mineId: string | null; users: string[] };
export type IssueMessage = {
  kind: 'comment';
  id: string;
  url: string;
  author: string;
  authorName: string;
  avatar: string | null;
  body: string;
  createdAt: string | null;
  editedAt: string | null;
  mine: boolean;
  internal: boolean;
  can: { update: boolean; delete: boolean; react: boolean };
  reactions: IssueReaction[];
};
export type IssueEvent = {
  kind: 'event';
  type: string;
  actor: string;
  createdAt: string | null;
  subject?: string;
  message?: string;
  from?: string;
  to?: string;
  labels?: { name: string; color: string }[];
};

export type IssueHead = {
  number: number;
  id: 'description';
  title: string;
  url: string;
  state: 'OPEN' | 'CLOSED';
  locked: boolean;
  confidential: boolean;
  createdAt: string | null;
  closedAt: string | null;
  dueDate: string | null;
  weight: number | null;
  type: string;
  reference: string;
  message: IssueMessage;
  commentCount: number;
  labels: IssueLabel[];
  assignees: IssuePerson[];
  milestone: IssueMilestone | null;
  relatedMergeRequests: { number: number; title: string; url: string; state: string; draft: boolean; author: string }[];
  /** What the signed-in account may do with the issue. */
  can: { update: boolean; close: boolean; reopen: boolean; react: boolean; write: boolean; delete: boolean; comment: boolean };
};

/** An issue (on the first page only) and one page of its notes, oldest first. */
export type IssueAnswer =
  | GitlabFailure
  | (GitlabProject & {
      ok: true;
      number: number;
      issue?: IssueHead;
      timeline: { items: (IssueMessage | IssueEvent)[]; totalCount: number | null; nextPage: number | null };
    });

export type IssueCandidatesAnswer = GitlabFailure | ({ ok: true; kind: 'labels'; items: IssueLabel[]; totalCount: number } | { ok: true; kind: 'users'; items: IssuePerson[]; totalCount: number } | { ok: true; kind: 'milestones'; items: (IssueMilestone & { description: string })[]; totalCount: number });

export type IssueEditAnswer = GitlabFailure | (GitlabProject & { ok: true; kind: string; message: string; result: unknown });

// --- Pipelines (gitlab/pipeline*.ts) ---

export type PipelinePerson = { username: string; name: string; avatarUrl: string | null; webUrl: string | null };

export type PipelineRow = {
  id: number;
  iid: number | null;
  projectId: number | null;
  sha: string;
  ref: string;
  tag: boolean;
  status: string;
  source: string;
  name: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  /** Seconds, once GitLab has said. */
  duration: number | null;
  queuedDuration: number | null;
  coverage: string | null;
  user: PipelinePerson | null;
  /** The merge request a merge request pipeline runs for. */
  mrIid: number | null;
  webUrl: string | null;
  yamlErrors: string | null;
};

export type PipelinesAnswer = GitlabFailure | { ok: true; items: PipelineRow[]; page: number; nextPage: number | null };

export type JobRunner = { id: number | null; description: string; shared: boolean; online: boolean };
export type JobRow = {
  id: number;
  name: string;
  stage: string;
  status: string;
  allowFailure: boolean;
  createdAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  duration: number | null;
  queuedDuration: number | null;
  coverage: number | null;
  webUrl: string | null;
  failureReason: string | null;
  tags: string[];
  runner: JobRunner | null;
  user: PipelinePerson | null;
  artifacts: { fileType: string; filename: string; size: number | null }[];
  hasArchive: boolean;
  artifactsExpireAt: string | null;
  erasedAt: string | null;
  pipelineId: number | null;
  ref: string;
  /** The pipeline a bridge job started. */
  downstream: { id: number; projectId: number | null; status: string; ref: string; sha: string; webUrl: string | null } | null;
};

export type PipelineStage = { name: string; status: string; jobs: JobRow[] };

export type PipelineAnswer =
  | GitlabFailure
  | {
      ok: true;
      pipeline: PipelineRow;
      stages: PipelineStage[];
      /** The test report's totals, when the project has one. */
      summary: { total: number; success: number; failed: number; skipped: number; error: number; time: number | null } | null;
      /** The variables the pipeline ran with; `value` is null when it is masked or protected. Null when GitLab does not say. */
      variables: { key: string; type: string; value: string | null }[] | null;
    };

export type JobAnswer =
  | GitlabFailure
  | {
      ok: true;
      job: JobRow;
      commit: { shortId: string; title: string; author: string; webUrl: string | null } | null;
      pipeline: { id: number; ref: string; sha: string; status: string } | null;
    };

/** A job's log as GitLab keeps it (colour codes in it), its last 2 MB when it is longer. */
export type JobLogAnswer = GitlabFailure | { ok: true; text: string; truncated: boolean };

export type PipelinesEditAnswer = GitlabFailure | { ok: true; kind: string; message: string; pipelineId?: number; jobId?: number; url?: string | null };

/** A variable the CI file declares, as the run form offers it. */
export type RunVariable = { key: string; value: string; description: string; options: string[] };

/** What "Run pipeline" needs: branches and tags to pick, and the variables declared at `ref`. */
export type RunFormAnswer = GitlabFailure | { ok: true; defaultBranch: string; branches: string[]; tags: string[]; ref: string; variables: RunVariable[] };

export type PipelineSchedule = {
  id: number;
  description: string;
  ref: string;
  cron: string;
  timezone: string;
  nextRunAt: string | null;
  active: boolean;
  owner: PipelinePerson | null;
  lastPipeline: { id: number; status: string; webUrl: string | null } | null;
};

export type ProjectRunner = { id: number; description: string; shared: boolean; type: string; paused: boolean; online: boolean; status: string };

export type ProjectDeployment = {
  id: number;
  iid: number | null;
  status: string;
  ref: string;
  sha: string;
  environment: string;
  createdAt: string | null;
  updatedAt: string | null;
  user: PipelinePerson | null;
  jobId: number | null;
  jobName: string | null;
  pipelineId: number | null;
};

export type ProjectEnvironment = { id: number; name: string; externalUrl: string | null; state: string; tier: string | null; lastDeployment: ProjectDeployment | null };

type PipelinesLists = { schedules: PipelineSchedule; runners: ProjectRunner; environments: ProjectEnvironment; deployments: ProjectDeployment };
export type PipelinesSection = keyof PipelinesLists;

/** A page of a Manage list of the Pipelines view. */
export type PipelinesManageAnswer<S extends PipelinesSection = 'schedules'> = GitlabFailure | { ok: true; section: S; items: PipelinesLists[S][]; page: number; nextPage: number | null };

/** The CI configuration at a ref, with GitLab's check of it. */
export type CiFileAnswer =
  | GitlabFailure
  | {
      ok: true;
      path: string;
      ref: string;
      defaultBranch: string;
      /** Null when the file is not there or not readable; `note` says why. */
      text: string | null;
      note: string | null;
      lint: { valid: boolean; errors: string[]; warnings: string[]; includes: { type: string; location: string }[]; mergedYaml: string | null } | null;
      lintError: string | null;
    };
