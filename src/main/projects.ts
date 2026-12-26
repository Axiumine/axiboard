// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// projects.js — Projects: a piece of work with a folder on disk.
//
// A project owns a root folder under the projects root (default ~/Axiboard),
// attaches zero or more folders (the cwds sessions run in), and files sessions
// under itself or under one of its tracks. The folder on disk carries the
// context: CLAUDE.md / AGENTS.md is the brief every session below it reads.
// The project's plan (its text, the phases Axiboard shows progress from, and
// the todos) is in the database (plan-store.ts); up to 1.5 it was plan.md,
// plan-tracker.md and todos.md in the folder (plan-migration.ts moves them).
//
// Rows live in their own tables (db.js: projects, project_folders, tracks) and
// the session ↔ project link is session_meta.projectId / trackId. Nothing here
// is keyed on the `project:<path>` settings blob, which is deleted when a folder
// is hidden.
//
// Like session-cache.js this is a singleton initialised with init(ctx) so tests
// can hand it a fake db and a fake session list.

import os from 'os';
import path from 'path';
import { ENV_FILE_NAME } from '../../shared/src/env-files-model';
import { listEnvFiles } from './env-files';
import { isInside, realOrResolved } from './real-path';
import { ADDED_FILES_DIR } from './project-layout';
import {
  createSchedule, deleteSchedule, dueSchedules, importLegacySchedules, initSchedules, listSchedules, missedSchedules,
  recordScheduleRun, resolveScheduleLaunch, updateSchedule,
} from './project-schedules';
import { noClaudeDirs, onlyDefaultAccount, state } from './projects-state';
import { isDirectory } from './projects-fs';
import { projectsRoot, slugify, uniqueSlug } from './projects-root';
import { onFolderChange, onProjectCreated, onProjectDeleted } from './projects-events';
import { addBriefSection, defaultBrief, managedBlock, saveBrief, syncAllProjectBriefs, syncProjectBrief } from './projects-brief';
import { createEnvFile, ensureProjectEnvFile, envFilesFor, envFilesState, excludeEnvFile, migrateLegacyEnvFiles, phoneEnvFilePath } from './projects-env';
import { copyEnvFiles, defaultEnvSelection } from './projects-env-copy';
import { listTemplates, renderTemplateText, templatesRoot } from './projects-templates';
import { addProjectFileBytes, addProjectFiles, createProjectFile, listAddedFiles, listRecentProjectFiles, PROJECT_FILES } from './projects-files';
import { buildProjectTree, projectForCwd } from './projects-tree';
import { createProject } from './projects-create';
import { deleteProject, projectIcon, setProjectIcon, setStarredOrder, updateProject } from './projects-manage';
import { attachFolder, detachFolder, moveFolderPath, registerWorktreeFolder, worktreeParentFor } from './projects-folders';
import { assignSession, claudeAccountOf, launchContext, mergeAddDirs, recordLaunchAssignment, recordSessionLaunch } from './projects-launch';
import { createTrack, deleteTrack, normalizeTrackCli, updateTrack } from './projects-tracks';
import { startPlans } from './projects-plan-state';
import { appendPlanItem, applyPlanOps, editPlanItem, migrateAllPlans, readProjectPlan, retryPlanMigration, setPlanItem } from './projects-plan';
import { changeLine, planFileAt, readPlanFile, savePlanFile } from './projects-plan-phone';
import { adoptPlan, planTools, recordPlanLink } from './projects-plan-sessions';
import { exportPlanFiles, planBackupFolder } from './projects-plan-export';
import { initPlanWatch, refreshPlanWatchers, stopPlanWatchers } from './projects-plan-watch';
import {
  ensureProjectGitignore, folderGitInfo, folderGitStatus, initProjectGit, projectFolderGit, projectGitFolders, projectGitInfo,
  projectRootIsRepo, requireAttachedFolder, requireGitFolder,
} from './projects-git-folders';
import {
  discardProjectGitFiles, ignoreProjectGitPaths, projectGitCommitMessage, projectGitDiff, readProjectGitEditFile,
  saveProjectGitEditFile, stageProjectGitFiles, stageProjectGitLines,
} from './projects-git';
import {
  cancelProjectGitGraphAction, exportProjectGitGraphRepoConfig, projectGitGraph, projectGitGraphAvatarUrl,
  projectGitGraphCommitDetail, projectGitGraphCompareDetail, projectGitGraphFileAtRevision, projectGitGraphFileDiffBetween,
  projectGitGraphRemotes, projectGitGraphRepoConfig, projectGitGraphTagDetails, projectGitGraphUserDetails,
  runProjectGitGraphAction, setProjectGitGraphAvatarsSelfHostedGitLabHost, setProjectGitGraphRepoConfig,
  trustProjectGitGraphRepoConfig,
} from './projects-git-graph';
import {
  downloadProjectActionsArtifact, editProjectActions, editProjectPullRequest, projectActionsCaches, projectActionsDeployments,
  projectActionsDispatchForm, projectActionsJob, projectActionsJobLog, projectActionsRefs, projectActionsRun,
  projectActionsRunners, projectActionsRuns, projectActionsStepLog, projectActionsWorkflowFile, projectActionsWorkflows,
  projectPullRequestBranches, projectPullRequestCandidates, projectPullRequestChecks, projectPullRequestCommitFiles,
  projectPullRequestCommits, projectPullRequestConversation, projectPullRequestFileDiff, projectPullRequestFiles,
  projectPullRequestJobLog, projectPullRequests, projectPullRequestsPage, projectPullRequestTexts, projectPullRequestViewed,
  renderProjectPullRequestMarkdown, runProjectPullRequestAction, saveProjectActionsLog,
} from './projects-github';
import type { ProjectsInitCtx } from './projects-types';

const { uniqueNames } = require('../common/new-project-model') as { uniqueNames: (names: string[]) => string[] };

function init(ctx: ProjectsInitCtx) {
  state.db = ctx.db;
  state.log = ctx.log || console;
  state.buildProjectsFromCache = ctx.buildProjectsFromCache;
  state.notifyRendererProjectsChanged = ctx.notifyRendererProjectsChanged || (() => {});
  // Which CLI ids a track may name. Main passes the harness registry; tests
  // and callers that do not care accept anything.
  state.isHarnessId = ctx.isHarnessId || (() => true);
  // Where Claude Code keeps plan-mode plans (~/.claude/plans), for adopting one.
  state.plansDir = ctx.plansDir || path.join(os.homedir(), '.claude', 'plans');
  state.claudePlanDirs = ctx.claudePlanDirs || noClaudeDirs;
  state.isClaudeAccount = ctx.isClaudeAccount || onlyDefaultAccount;
  // Project templates; tests point this at a temp folder or the bundled one.
  state.templatesDir = ctx.templatesDir || null;
  // The projects' pictures (project-icons.js); tests point this at a temp folder.
  state.iconsDir = ctx.iconsDir || null;
  state.uniqueNames = uniqueNames;
  const { db, log, isHarnessId, notifyRendererProjectsChanged: notify } = state;
  initSchedules({ db, log, isDirectory, isHarnessId, normalizeCli: normalizeTrackCli, notify });
  // The plan in the database (plan-store.ts), with the move of the old files.
  startPlans(ctx.db);
}

/** A phone's change to one line of the plan, with the text it saw there. */
function changePlanLine(projectId: string, kind: string, lineNo: unknown, expected: unknown, change: { done: boolean } | { text: unknown }) {
  return changeLine(projectId, { kind, lineNo, expected }, change);
}

export {
  init,
  projectsRoot, slugify, uniqueSlug, defaultBrief, managedBlock, addBriefSection, onFolderChange, onProjectCreated, onProjectDeleted,
  createProject, updateProject, setStarredOrder, setProjectIcon, projectIcon, deleteProject, attachFolder, detachFolder, requireAttachedFolder,
  projectGitFolders, requireGitFolder, projectRootIsRepo, projectFolderGit, initProjectGit, ensureProjectGitignore,
  folderGitStatus, folderGitInfo, projectGitInfo, projectGitDiff, stageProjectGitFiles, stageProjectGitLines, projectGitCommitMessage, discardProjectGitFiles, ignoreProjectGitPaths, readProjectGitEditFile, saveProjectGitEditFile,
  projectGitGraph, projectGitGraphCommitDetail, projectGitGraphCompareDetail,
  projectGitGraphFileAtRevision, projectGitGraphFileDiffBetween,
  projectGitGraphRepoConfig, setProjectGitGraphRepoConfig, trustProjectGitGraphRepoConfig,
  setProjectGitGraphAvatarsSelfHostedGitLabHost,
  exportProjectGitGraphRepoConfig, projectGitGraphUserDetails,
  projectGitGraphRemotes, projectGitGraphTagDetails, projectGitGraphAvatarUrl,
  runProjectGitGraphAction, cancelProjectGitGraphAction,
  projectPullRequests, projectPullRequestsPage, projectPullRequestFiles, projectPullRequestFileDiff, runProjectPullRequestAction,
  projectActionsWorkflows, projectActionsRuns, projectActionsRun, projectActionsJob, projectActionsStepLog, projectActionsJobLog,
  projectActionsWorkflowFile, projectActionsDispatchForm, projectActionsRefs,
  projectActionsCaches, projectActionsRunners, projectActionsDeployments,
  editProjectActions, downloadProjectActionsArtifact, saveProjectActionsLog,
  projectPullRequestConversation, projectPullRequestCommits, projectPullRequestCommitFiles, projectPullRequestChecks,
  projectPullRequestJobLog, projectPullRequestViewed, projectPullRequestBranches, projectPullRequestCandidates, renderProjectPullRequestMarkdown,
  projectPullRequestTexts,
  editProjectPullRequest,
  syncProjectBrief, syncAllProjectBriefs, saveBrief, createProjectFile, addProjectFiles, addProjectFileBytes, listAddedFiles, listRecentProjectFiles,
  launchContext, mergeAddDirs, worktreeParentFor,
  claudeAccountOf, envFilesFor, envFilesState, createEnvFile, excludeEnvFile, ensureProjectEnvFile, migrateLegacyEnvFiles, phoneEnvFilePath, ENV_FILE_NAME,
  PROJECT_FILES, ADDED_FILES_DIR,
  readProjectPlan, setPlanItem, appendPlanItem, recordPlanLink, adoptPlan,
  applyPlanOps, exportPlanFiles, planBackupFolder, retryPlanMigration,
  changePlanLine, planFileAt, readPlanFile, savePlanFile,
  migrateAllPlans, planTools,
  initPlanWatch, refreshPlanWatchers, stopPlanWatchers,
  listTemplates, templatesRoot, renderTemplateText, editPlanItem,
  listEnvFiles, defaultEnvSelection, copyEnvFiles,
  registerWorktreeFolder, moveFolderPath, realOrResolved, isInside,
  createTrack, updateTrack, deleteTrack,
  listSchedules, createSchedule, updateSchedule, deleteSchedule, resolveScheduleLaunch,
  dueSchedules, missedSchedules, recordScheduleRun, importLegacySchedules,
  assignSession, recordLaunchAssignment, recordSessionLaunch,
  projectForCwd, buildProjectTree,
};
// What callers ask of the scheduled tasks and this module never calls itself.
export * from './project-schedules';
