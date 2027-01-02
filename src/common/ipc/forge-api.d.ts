// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The part of window.api for a project's repositories and their forge: Git, the Git graph, GitHub and GitLab
// (types.d.ts has the rest, and re-exports what is declared here).
import type { Overlaps } from '../pr-overlap';
import type { ConflictsAnswer, ResolveAnswer } from '../pull-conflicts';
import type { Unsubscribe } from './types';
import type { GitlabAnswer } from './gitlab-answers';
import type { GitActionAnswer, GitCommitMessageAnswer, GitDiffAnswer, GitEditFileAnswer, GitInfoAnswer } from './git-changes-answers';

/** What a Git Graph action answers: `error` is git's own message; `cancelled` when the save dialog was closed. */
export interface GitGraphActionAnswer {
  ok?: boolean;
  error?: string;
  cancelled?: boolean;
  [key: string]: unknown;
}

/** A tag's own record, what its View Details shows beside what the graph already has. */
export interface GitGraphTagAnswer {
  ok?: boolean;
  tag?: { name?: string; hash?: string; annotated?: boolean; [key: string]: unknown };
}

/** A repository found inside a folder (find-folder-repositories). */
export interface FoundRepoAnswer {
  path: string;
  rel: string;
  kind?: string;
}
export interface FoundReposAnswer {
  repos?: FoundRepoAnswer[];
  limited?: boolean;
}

export interface ForgeApi {
  getGitlabMergeRequests(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitlabAnswer | null | undefined>;
  getGitlabMergeRequest(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitlabAnswer | null | undefined>;
  getGitlabMergeRequestCandidates(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitlabAnswer | null | undefined>;
  editGitlabMergeRequest(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitlabAnswer | null | undefined>;
  getGitlabStatus(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getGitlabIssues(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitlabAnswer | null | undefined>;
  getGitlabIssue(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitlabAnswer | null | undefined>;
  getGitlabIssueCandidates(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitlabAnswer | null | undefined>;
  getGitlabIssueTemplates(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitlabAnswer | null | undefined>;
  editGitlabIssue(id?: unknown, folderPath?: unknown, params?: unknown): Promise<GitlabAnswer | null | undefined>;
  getGitlabPipelines(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitlabAnswer | null | undefined>;
  getGitlabPipeline(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitlabAnswer | null | undefined>;
  getGitlabJob(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitlabAnswer | null | undefined>;
  getGitlabJobLog(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitlabAnswer | null | undefined>;
  getGitlabCiFile(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitlabAnswer | null | undefined>;
  getGitlabRunForm(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitlabAnswer | null | undefined>;
  getGitlabPipelinesManage(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitlabAnswer | null | undefined>;
  editGitlabPipelines(id?: unknown, folderPath?: unknown, params?: unknown): Promise<GitlabAnswer | null | undefined>;
  saveGitlabJobLog(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitlabAnswer | null | undefined>;
  saveGitlabJobArtifacts(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitlabAnswer | null | undefined>;
  getProjectGitStatus(id?: unknown, opts?: unknown): Promise<{ ok?: boolean; byPath?: Record<string, { git?: boolean; branch?: string; dirty?: boolean }> } | null>;
  /** Which version controls the project has: { ok, git, hg }. */
  getProjectVcs(id?: unknown): Promise<{ ok?: boolean; git?: boolean; hg?: boolean } | null | undefined>;
  getProjectForges(id?: unknown, opts?: unknown): Promise<unknown>;
  getProjectGitInfo(id?: unknown): Promise<GitInfoAnswer | null | undefined>;
  /** git init in the project folder, with its .gitignore block: { ok, path } or { ok: false, error }. */
  initProjectFolderGit(id?: unknown): Promise<unknown>;
  getProjectGitDiff(id?: unknown, folderPath?: unknown, filePath?: unknown, side?: unknown): Promise<GitDiffAnswer | null | undefined>;
  stageProjectGitFiles(id?: unknown, folderPath?: unknown, paths?: unknown, stage?: unknown): Promise<GitActionAnswer | null | undefined>;
  getProjectGitCommitMessage(id?: unknown, folderPath?: unknown): Promise<GitCommitMessageAnswer | null | undefined>;
  stageProjectGitLines(id?: unknown, folderPath?: unknown, filePath?: unknown, side?: unknown, diffId?: unknown, lines?: unknown): Promise<GitActionAnswer | null | undefined>;
  discardProjectGitFiles(id?: unknown, folderPath?: unknown, paths?: unknown): Promise<GitActionAnswer | null | undefined>;
  ignoreProjectGitPaths(id?: unknown, folderPath?: unknown, paths?: unknown, untrack?: unknown, folders?: unknown): Promise<GitActionAnswer | null | undefined>;
  readProjectGitEditFile(id?: unknown, folderPath?: unknown, filePath?: unknown): Promise<GitEditFileAnswer | null | undefined>;
  saveProjectGitEditFile(id?: unknown, folderPath?: unknown, filePath?: unknown, content?: unknown, version?: unknown, eolChosen?: unknown): Promise<GitEditFileAnswer | null | undefined>;
  getFolderGitStatus(folderPath?: unknown): Promise<{ git?: boolean; branch?: string } | null | undefined>;
  getFolderRepoUrl(folderPath?: unknown): Promise<{ ok?: boolean; url?: string | null } | null>;
  findFolderRepositories(folderPath?: unknown): Promise<FoundReposAnswer | null | undefined>;
  getProjectGitGraph(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getGitGraphCommitDetail(id?: unknown, folderPath?: unknown, hash?: unknown): Promise<unknown>;
  getGitGraphCompareDetail(id?: unknown, folderPath?: unknown, fromHash?: unknown, toHash?: unknown): Promise<unknown>;
  getGitGraphFileAtRevision(id?: unknown, folderPath?: unknown, rev?: unknown, filePath?: unknown): Promise<unknown>;
  getGitGraphFileDiffBetween(id?: unknown, folderPath?: unknown, fromRev?: unknown, toRevOrNull?: unknown, filePath?: unknown): Promise<unknown>;
  getGitGraphRepoConfig(id?: unknown, folderPath?: unknown): Promise<unknown>;
  setGitGraphRepoConfig(id?: unknown, folderPath?: unknown, patch?: unknown): Promise<unknown>;
  trustGitGraphRepoConfig(id?: unknown, folderPath?: unknown, trusted?: unknown): Promise<unknown>;
  exportGitGraphRepoConfig(id?: unknown, folderPath?: unknown): Promise<unknown>;
  getGitGraphUserDetails(id?: unknown, folderPath?: unknown): Promise<unknown>;
  getGitGraphGlobalPreferences(): Promise<unknown>;
  setGitGraphGlobalPreferences(patch?: unknown): Promise<unknown>;
  getGitGraphRemotes(id?: unknown, folderPath?: unknown): Promise<unknown>;
  getGitGraphTagDetails(id?: unknown, folderPath?: unknown, tagName?: unknown): Promise<GitGraphTagAnswer | null>;
  getGitGraphAvatarUrl(id?: unknown, folderPath?: unknown, email?: unknown): Promise<unknown>;
  clearGitGraphAvatarCache(): Promise<unknown>;
  runGitGraphAction(id?: unknown, folderPath?: unknown, actionId?: unknown, params?: unknown): Promise<GitGraphActionAnswer | null | undefined>;
  cancelGitGraphAction(id?: unknown, folderPath?: unknown, actionId?: unknown): Promise<unknown>;
  saveGitGraphArchive(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitGraphActionAnswer | null>;
  confirmGitGraphAvatarsGitLabHost(id?: unknown, folderPath?: unknown, host?: unknown): Promise<unknown>;
  onGitGraphRepoChanged(callback: (folderPath: string, info?: { workingTree?: boolean } | null) => void): Unsubscribe;
  onGitGraphActionProgress(callback: (payload?: { folderPath?: string; actionId?: unknown; text?: string }) => void): Unsubscribe;
  getIssues(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getIssue(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getIssueCandidates(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getIssueTemplates(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  editIssue(id?: unknown, folderPath?: unknown, params?: unknown): Promise<unknown>;
  getPullRequests(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestsPage(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestFiles(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestFileDiff(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  runPullRequestAction(id?: unknown, folderPath?: unknown, params?: unknown): Promise<unknown>;
  getPullRequestConversation(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestCommits(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestCommitFiles(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestChecks(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestJobLog(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestViewed(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestBranches(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestCandidates(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  renderPullRequestMarkdown(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestTexts(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getOverlappingPulls(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<Overlaps | { error: string } | null | undefined>;
  getPullConflicts(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<ConflictsAnswer | null | undefined>;
  resolvePullConflicts(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<ResolveAnswer | null | undefined>;
  editPullRequest(id?: unknown, folderPath?: unknown, params?: unknown): Promise<unknown>;
  getActionsWorkflows(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsRuns(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsRun(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsJob(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsStepLog(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsJobLog(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsWorkflowFile(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsDispatchForm(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsRefs(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsCaches(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsRunners(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsPending(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsDeployments(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  editActions(id?: unknown, folderPath?: unknown, params?: unknown): Promise<unknown>;
  saveActionsArtifact(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  saveActionsLog(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
}
