// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api for GitLab's views (src/main/gitlab), part of the table in api-table.ts.

export const GITLAB_TABLE = {
  getGitlabMergeRequests: { kind: 'invoke', channel: 'get-gitlab-merge-requests', args: ['id', 'folderPath', 'opts'] },
  getGitlabMergeRequest: { kind: 'invoke', channel: 'get-gitlab-merge-request', args: ['id', 'folderPath', 'opts'] },
  getGitlabMergeRequestCandidates: { kind: 'invoke', channel: 'get-gitlab-merge-request-candidates', args: ['id', 'folderPath', 'opts'] },
  editGitlabMergeRequest: { kind: 'invoke', channel: 'edit-gitlab-merge-request', args: ['id', 'folderPath', 'opts'] },
  getGitlabStatus: { kind: 'invoke', channel: 'get-gitlab-status', args: ['id', 'folderPath', 'opts'] },
  getGitlabIssues: { kind: 'invoke', channel: 'get-gitlab-issues', args: ['id', 'folderPath', 'opts'] },
  getGitlabIssue: { kind: 'invoke', channel: 'get-gitlab-issue', args: ['id', 'folderPath', 'opts'] },
  getGitlabIssueCandidates: { kind: 'invoke', channel: 'get-gitlab-issue-candidates', args: ['id', 'folderPath', 'opts'] },
  getGitlabIssueTemplates: { kind: 'invoke', channel: 'get-gitlab-issue-templates', args: ['id', 'folderPath', 'opts'] },
  editGitlabIssue: { kind: 'invoke', channel: 'edit-gitlab-issue', args: ['id', 'folderPath', 'params'] },
  getGitlabPipelines: { kind: 'invoke', channel: 'get-gitlab-pipelines', args: ['id', 'folderPath', 'opts'] },
  getGitlabPipeline: { kind: 'invoke', channel: 'get-gitlab-pipeline', args: ['id', 'folderPath', 'opts'] },
  getGitlabJob: { kind: 'invoke', channel: 'get-gitlab-job', args: ['id', 'folderPath', 'opts'] },
  getGitlabJobLog: { kind: 'invoke', channel: 'get-gitlab-job-log', args: ['id', 'folderPath', 'opts'] },
  getGitlabCiFile: { kind: 'invoke', channel: 'get-gitlab-ci-file', args: ['id', 'folderPath', 'opts'] },
  getGitlabRunForm: { kind: 'invoke', channel: 'get-gitlab-run-form', args: ['id', 'folderPath', 'opts'] },
  getGitlabPipelinesManage: { kind: 'invoke', channel: 'get-gitlab-pipelines-manage', args: ['id', 'folderPath', 'opts'] },
  editGitlabPipelines: { kind: 'invoke', channel: 'edit-gitlab-pipelines', args: ['id', 'folderPath', 'params'] },
  saveGitlabJobLog: { kind: 'invoke', channel: 'save-gitlab-job-log', args: ['id', 'folderPath', 'opts'] },
  saveGitlabJobArtifacts: { kind: 'invoke', channel: 'save-gitlab-job-artifacts', args: ['id', 'folderPath', 'opts'] },
} as const;
