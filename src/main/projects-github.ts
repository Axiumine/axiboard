// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Pull Requests tab: the same attached-folder boundary, then pull-requests.js ---

import { qualityHooks } from './agents/quality/hooks';
import * as pullRequests from './pull-requests';
import * as pullRequestDetail from './pull-request-detail';
import * as pullRequestFileDiff from './pull-request-file-diff';
import * as pullRequestSearch from './pull-request-search';
import * as pullRequestEdits from './pull-request-edits';
import * as actions from './actions';
import * as actionsEdits from './actions-edits';
import { requireGitFolder } from './projects-git-folders';

/** Every open pull request of the folder's GitHub repository, with its merge settings. */
export async function projectPullRequests(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequests.listOpen>[1]) {
  const folder = requireGitFolder(projectId, folderPath);
  return pullRequests.listOpen(folder.path, opts || {});
}

/** One page of its closed and/or merged pull requests. */
export async function projectPullRequestsPage(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequests.listPage>[1]) {
  const folder = requireGitFolder(projectId, folderPath);
  return pullRequests.listPage(folder.path, opts || {});
}

/** The changed files of one pull request, each with its patch. */
export async function projectPullRequestFiles(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequests.files>[1]) {
  const folder = requireGitFolder(projectId, folderPath);
  return pullRequests.files(folder.path, opts || {});
}

/** The diff of one file GitHub gave no patch for (a pull request's or a commit's), when its text can be compared. */
export async function projectPullRequestFileDiff(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestFileDiff.textDiff>[1]) {
  const folder = requireGitFolder(projectId, folderPath);
  return pullRequestFileDiff.textDiff(folder.path, opts || {});
}

/** Why a merge must wait for a review the project asks before landing (agents/quality/landing.ts); null for the other actions. */
function unreviewedMerge(projectId: string, folder: string, params: { action?: unknown; headOid?: unknown } | undefined): Promise<string | null> {
  if (params?.action !== 'merge') return Promise.resolve(null);
  return qualityHooks.landingRefusal({ projectId, folder, commit: typeof params.headOid === 'string' ? params.headOid : '' });
}

/** Merge, convert to draft, mark ready or close: pull-requests.js allows only those. */
export async function runProjectPullRequestAction(projectId: string, folderPath: string, params?: Parameters<typeof pullRequests.runAction>[1]) {
  const folder = requireGitFolder(projectId, folderPath);
  const unreviewed = await unreviewedMerge(projectId, folder.path, params);
  if (unreviewed) return { error: unreviewed, code: 'needs-review' };
  return pullRequests.runAction(folder.path, params || {});
}

// What an open pull request shows, as GitHub's page does (pull-request-detail.js).
export async function projectPullRequestConversation(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.conversation>[1]) {
  return pullRequestDetail.conversation(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectPullRequestCommits(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.commits>[1]) {
  return pullRequestDetail.commits(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectPullRequestCommitFiles(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.commitFiles>[1]) {
  return pullRequestDetail.commitFiles(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectPullRequestChecks(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.checks>[1]) {
  return pullRequestDetail.checks(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectPullRequestJobLog(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.jobLog>[1]) {
  return pullRequestDetail.jobLog(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectPullRequestViewed(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.viewed>[1]) {
  return pullRequestDetail.viewed(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectPullRequestBranches(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.branches>[1]) {
  return pullRequestDetail.branches(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectPullRequestCandidates(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.candidates>[1]) {
  return pullRequestDetail.candidates(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function renderProjectPullRequestMarkdown(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestDetail.renderMarkdown>[1]) {
  return pullRequestDetail.renderMarkdown(requireGitFolder(projectId, folderPath).path, opts || {});
}

/** What the list's search looks through: descriptions, comments, changed files' paths (pull-request-search.js). */
export async function projectPullRequestTexts(projectId: string, folderPath: string, opts?: Parameters<typeof pullRequestSearch.texts>[1]) {
  return pullRequestSearch.texts(requireGitFolder(projectId, folderPath).path, opts || {});
}

/** Title, description, base, comments, reviews, labels…: pull-request-edits.js allows only its own kinds. */
export async function editProjectPullRequest(projectId: string, folderPath: string, params?: Parameters<typeof pullRequestEdits.edit>[1]) {
  return pullRequestEdits.edit(requireGitFolder(projectId, folderPath).path, params || {});
}

// --- Actions tab: the same attached-folder boundary, then actions.js ---

// What GitHub's Actions tab shows (actions.js): the workflows, runs, a run, a job and its logs, workflow files.
export async function projectActionsWorkflows(projectId: string, folderPath: string, opts?: Parameters<typeof actions.workflows>[1]) {
  return actions.workflows(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectActionsRuns(projectId: string, folderPath: string, opts?: Parameters<typeof actions.runs>[1]) {
  return actions.runs(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectActionsRun(projectId: string, folderPath: string, opts?: Parameters<typeof actions.run>[1]) {
  return actions.run(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectActionsJob(projectId: string, folderPath: string, opts?: Parameters<typeof actions.job>[1]) {
  return actions.job(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectActionsStepLog(projectId: string, folderPath: string, opts?: Parameters<typeof actions.stepLog>[1]) {
  return actions.stepLog(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectActionsJobLog(projectId: string, folderPath: string, opts?: Parameters<typeof actions.jobLog>[1]) {
  return actions.jobLog(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectActionsWorkflowFile(projectId: string, folderPath: string, opts?: Parameters<typeof actions.workflowFile>[1]) {
  return actions.workflowFile(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectActionsDispatchForm(projectId: string, folderPath: string, opts?: Parameters<typeof actions.dispatchForm>[1]) {
  return actions.dispatchForm(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectActionsRefs(projectId: string, folderPath: string, opts?: Parameters<typeof actions.refs>[1]) {
  return actions.refs(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectActionsCaches(projectId: string, folderPath: string, opts?: Parameters<typeof actions.caches>[1]) {
  return actions.caches(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectActionsRunners(projectId: string, folderPath: string, opts?: Parameters<typeof actions.runners>[1]) {
  return actions.runners(requireGitFolder(projectId, folderPath).path, opts || {});
}
export async function projectActionsDeployments(projectId: string, folderPath: string, opts?: Parameters<typeof actions.deployments>[1]) {
  return actions.deployments(requireGitFolder(projectId, folderPath).path, opts || {});
}

/** Run, re-run, cancel, delete, enable…: actions-edits.js allows only its own kinds. */
export async function editProjectActions(projectId: string, folderPath: string, params?: Parameters<typeof actionsEdits.edit>[1]) {
  return actionsEdits.edit(requireGitFolder(projectId, folderPath).path, params || {});
}
/** An artifact into a folder main.js asked the user for. */
export async function downloadProjectActionsArtifact(projectId: string, folderPath: string, opts?: Parameters<typeof actionsEdits.downloadArtifact>[1]) {
  return actionsEdits.downloadArtifact(requireGitFolder(projectId, folderPath).path, opts || {});
}
/** A job's log or a run's log archive into a file main.js asked the user for. */
export async function saveProjectActionsLog(projectId: string, folderPath: string, opts?: Parameters<typeof actionsEdits.saveLog>[1]) {
  return actionsEdits.saveLog(requireGitFolder(projectId, folderPath).path, opts || {});
}
