// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab for a paired phone: which of its channels a phone may call (remote-api.ts). projects.ts
// checks that the folder is attached to the project (requireGitFolder), and gitlab/*.ts check every value
// again, so this file only checks the shape of each parameter. Parameters are positional, in the order of the
// IPC handlers in ipc/gitlab*.ts.
//
// A phone may comment, approve, merge and close merge requests, change issues, and retry or cancel pipelines
// and jobs, as the desktop does: a paired phone can already run any command in a terminal session, so
// holding these back would protect nothing. The phone asks before each of them.
//
// Every change goes through one channel for each view (edit-gitlab-merge-request, edit-gitlab-issue,
// edit-gitlab-pipelines), whose parameters are checked here against the edits modules' own tables of kinds:
// what a phone may send is exactly what the desktop takes.
//
// The downloads here write into a folder the desktop's own dialog picks; a device has its own, of a job's log and
// artifacts (remote-downloads.ts). A phone runs a pipeline from the run form, reads the CI file with GitLab's
// check of it, and has the Manage lists (schedules, runners, environments, deployments).

import { normalizeFilter } from '../../shared/src/gitlab-issue-filter';
import { checkParams as checkIssue } from './gitlab/issues-edits';
import { checkParams as checkMergeRequest } from './gitlab/merge-request-edits';
import { checkParams as checkPipelines } from './gitlab/pipeline-edits';
import { allow } from './remote-api';
import { fields, isMaxAge, isPath, isPlainObject, isString, isText, oneOf, optional, type Check } from './remote-checks';
import { fieldsOf, isList } from '../common/unknown-values';

const isId = isString(200);

// A remote's name, never something that reads as an option.
const isRemote: Check = (v) => typeof v === 'string' && isString(200)(v) && !v.startsWith('-');
const isNumber: Check = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= 2_000_000_000;
const isBigId: Check = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0; // pipeline and job ids grow past 10^9
const isPage: Check = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 10_000;
const isName = isText(255);
const isSearch = isText(200);

const REMOTE_ONLY = optional(fields({ remote: optional(isRemote) }));

// The merge request list's filters, as merge-request-filters.ts reads them (it checks every value again).
const MR_LIST_OPTS = optional(
  fields({
    remote: optional(isRemote),
    state: optional(oneOf('opened', 'merged', 'closed', 'all')),
    page: optional(isPage),
    author: optional(isName),
    assignee: optional(isName),
    reviewer: optional(isName),
    labels: optional((v) => isList(v) && v.length <= 20 && v.every(isName)),
    milestone: optional(isName),
    draft: optional(oneOf('yes', 'no', '')),
    target: optional(isName),
    search: optional(isSearch),
    sort: optional(oneOf('created-desc', 'created-asc', 'updated-desc', 'updated-asc')),
    maxAge: optional(isMaxAge),
  }),
);
// One part of a merge request's page: its iid, or for the jobs the pipeline's id (merge-request-detail.ts).
const MR_OPTS = fields({
  remote: optional(isRemote),
  iid: optional(isNumber),
  part: optional(oneOf('overview', 'commits', 'changes', 'pipelines', 'jobs')),
  pipeline: optional(isBigId),
});
// What the pickers and the new merge request page read; `path` and `ref` name one template.
const MR_CANDIDATE_OPTS = fields({ remote: optional(isRemote), kind: oneOf('labels', 'users', 'milestones', 'branches', 'templates', 'template'), query: optional(isSearch), path: optional(isName), ref: optional(isName) }, ['kind']);

const ISSUE_LIST_OPTS = optional(
  fields({
    remote: optional(isRemote),
    // The filter of gitlab-issue-filter.ts: main reads it with the same normalizeFilter.
    filter: optional((v) => isPlainObject(v) && normalizeFilter(v) !== null),
    page: optional(isPage),
    maxAge: optional(isMaxAge),
  }),
);
const ISSUE_OPTS = fields({ remote: optional(isRemote), number: isNumber, page: optional(isPage) }, ['number']);
const ISSUE_CANDIDATE_OPTS = fields({ remote: optional(isRemote), kind: oneOf('labels', 'users', 'milestones'), query: optional(isSearch) }, ['kind']);

const PIPELINES_OPTS = optional(
  fields({
    remote: optional(isRemote),
    page: optional(isPage),
    status: optional(isName),
    ref: optional(isName),
    source: optional(isName),
    username: optional(isName),
  }),
);
const PIPELINE_OPTS = fields({ remote: optional(isRemote), pipelineId: isBigId }, ['pipelineId']);
const JOB_OPTS = fields({ remote: optional(isRemote), jobId: isBigId }, ['jobId']);
const RUN_FORM_OPTS = optional(fields({ remote: optional(isRemote), ref: optional(isName), query: optional(isSearch) }));
const MANAGE_OPTS = fields({ remote: optional(isRemote), section: oneOf('schedules', 'runners', 'environments', 'deployments'), page: optional(isPage), state: optional(oneOf('available', 'stopped', '')), environment: optional(isName) }, ['section']);
const CI_FILE_OPTS = optional(fields({ remote: optional(isRemote), ref: optional(isName) }));

/** One of an edits module's kinds, with its own fields and nothing else. */
const editOf =
  (check: (params: unknown) => unknown): Check =>
  (v) =>
    isPlainObject(v) && (v.remote === undefined || v.remote === null || isRemote(v.remote)) && !fieldsOf(check(v)).error;

allow('get-gitlab-status', [isId, isPath, REMOTE_ONLY]);
allow('get-gitlab-merge-requests', [isId, isPath, MR_LIST_OPTS]);
allow('get-gitlab-merge-request', [isId, isPath, MR_OPTS]);
allow('get-gitlab-merge-request-candidates', [isId, isPath, MR_CANDIDATE_OPTS]);
allow('edit-gitlab-merge-request', [isId, isPath, editOf(checkMergeRequest)]);
allow('get-gitlab-issues', [isId, isPath, ISSUE_LIST_OPTS]);
allow('get-gitlab-issue', [isId, isPath, ISSUE_OPTS]);
allow('get-gitlab-issue-candidates', [isId, isPath, ISSUE_CANDIDATE_OPTS]);
allow('get-gitlab-issue-templates', [isId, isPath, REMOTE_ONLY]);
allow('edit-gitlab-issue', [isId, isPath, editOf(checkIssue)]);
allow('get-gitlab-pipelines', [isId, isPath, PIPELINES_OPTS]);
allow('get-gitlab-pipeline', [isId, isPath, PIPELINE_OPTS]);
allow('get-gitlab-job', [isId, isPath, JOB_OPTS]);
allow('get-gitlab-job-log', [isId, isPath, JOB_OPTS]);
allow('get-gitlab-ci-file', [isId, isPath, CI_FILE_OPTS]);
allow('get-gitlab-run-form', [isId, isPath, RUN_FORM_OPTS]);
allow('get-gitlab-pipelines-manage', [isId, isPath, MANAGE_OPTS]);
allow('edit-gitlab-pipelines', [isId, isPath, editOf(checkPipelines)]);
