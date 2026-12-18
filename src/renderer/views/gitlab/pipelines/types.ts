// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main answers to the Pipelines view (src/main/gitlab/pipeline*.ts), as the view reads it, and where the view can be.

export interface Person {
  username: string;
  name: string;
  avatarUrl: string | null;
  webUrl: string | null;
}

export interface Pipeline {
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
  duration: number | null;
  queuedDuration: number | null;
  coverage: string | null;
  user: Person | null;
  mrIid: number | null;
  webUrl: string | null;
  yamlErrors: string | null;
}

export interface Downstream {
  id: number;
  projectId: number | null;
  status: string;
  ref: string;
  sha: string;
  webUrl: string | null;
}

export interface ArtifactFile {
  fileType: string;
  filename: string;
  size: number | null;
}

export interface Job {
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
  runner: { id: number | null; description: string; shared: boolean; online: boolean } | null;
  user: Person | null;
  artifacts: ArtifactFile[];
  hasArchive: boolean;
  artifactsExpireAt: string | null;
  erasedAt: string | null;
  pipelineId: number | null;
  ref: string;
  downstream: Downstream | null;
}

export interface Stage {
  name: string;
  status: string;
  jobs: Job[];
}

export interface TestSummary {
  total: number;
  success: number;
  failed: number;
  skipped: number;
  error: number;
  time: number | null;
}

export interface PipelineVariable {
  key: string;
  type: string;
  value: string | null;
}

export interface PipelineList {
  items: Pipeline[];
  page: number;
  nextPage: number | null;
}

export interface PipelineDetail {
  pipeline: Pipeline;
  stages: Stage[];
  summary: TestSummary | null;
  variables: PipelineVariable[] | null;
}

export interface JobDetail {
  job: Job;
  commit: { shortId: string; title: string; author: string; webUrl: string | null } | null;
  pipeline: { id: number; ref: string; sha: string; status: string } | null;
}

export interface JobLog {
  text: string;
  truncated: boolean;
}

export interface Lint {
  valid: boolean;
  errors: string[];
  warnings: string[];
  includes: { type: string; location: string }[];
  mergedYaml: string | null;
}

export interface CiFile {
  path: string;
  ref: string;
  defaultBranch: string;
  text: string | null;
  note: string | null;
  lint: Lint | null;
  lintError: string | null;
}

export interface RunVariableDefault {
  key: string;
  value: string;
  description: string;
  options: string[];
}

export interface RunForm {
  defaultBranch: string;
  branches: string[];
  tags: string[];
  ref: string;
  variables: RunVariableDefault[];
}

export interface Schedule {
  id: number;
  description: string;
  ref: string;
  cron: string;
  timezone: string;
  nextRunAt: string | null;
  active: boolean;
  owner: Person | null;
  lastPipeline: { id: number; status: string; webUrl: string | null } | null;
}

export interface Runner {
  id: number;
  description: string;
  shared: boolean;
  type: string;
  paused: boolean;
  online: boolean;
  status: string;
}

export interface Deployment {
  id: number;
  iid: number | null;
  status: string;
  ref: string;
  sha: string;
  environment: string;
  createdAt: string | null;
  updatedAt: string | null;
  user: Person | null;
  jobId: number | null;
  jobName: string | null;
  pipelineId: number | null;
}

export interface Environment {
  id: number;
  name: string;
  externalUrl: string | null;
  state: string;
  tier: string | null;
  lastDeployment: Deployment | null;
}

export type Section = 'schedules' | 'runners' | 'environments' | 'deployments';

export interface ManageAnswer {
  section: Section;
  items: (Schedule | Runner | Environment | Deployment)[];
  page: number;
  nextPage: number | null;
}

/** What main answers when something changed: the sentence for the notice, and what it made. */
export interface Edited {
  ok: true;
  kind: string;
  message: string;
  pipelineId?: number;
  jobId?: number;
  url?: string | null;
}

export interface Filters {
  status: string;
  ref: string;
  source: string;
  username: string;
}

/** Where the view is: the list, a pipeline, a job, the CI file, a Manage list. */
export type Page =
  | { kind: 'list' }
  | { kind: 'pipeline'; id: number }
  | { kind: 'job'; id: number }
  | { kind: 'ci' }
  | { kind: 'manage'; section: Section };
