// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Git Graph tab: mutating + extended read operations ---
// Every function below re-checks the exact same boundary as projectGitDiff
// (requireGitFolder) before doing anything with folderPath. Business logic
// (payload assembly, action dispatch, config persistence) all lives one
// layer down in git-graph-service.js; this section stays a thin boundary.

import * as graphService from './git-graph-service';
import { requireGitFolder } from './projects-git-folders';

/** The calls of git-graph-service.ts, which checks what it is given itself: methods, so that it may name its params. */
interface GitGraphServiceApi {
  ensureRepoWatch(...args: unknown[]): Promise<unknown>;
  getProjectGitGraph(...args: unknown[]): Promise<unknown>;
  getGitGraphCommitDetail(...args: unknown[]): Promise<unknown>;
  getGitGraphCompareDetail(...args: unknown[]): Promise<unknown>;
  getGitGraphFileAtRevision(...args: unknown[]): Promise<unknown>;
  getGitGraphFileDiffBetween(...args: unknown[]): Promise<unknown>;
  getGitGraphRepoConfig(...args: unknown[]): Promise<unknown>;
  setGitGraphRepoConfig(...args: unknown[]): Promise<unknown>;
  trustGitGraphRepoConfig(...args: unknown[]): Promise<unknown>;
  setGitGraphAvatarsSelfHostedGitLabHost(...args: unknown[]): Promise<unknown>;
  exportGitGraphRepoConfig(...args: unknown[]): Promise<unknown>;
  getGitGraphUserDetails(...args: unknown[]): Promise<unknown>;
  getGitGraphRemotes(...args: unknown[]): Promise<unknown>;
  getGitGraphTagDetails(...args: unknown[]): Promise<unknown>;
  getGitGraphAvatarUrl(...args: unknown[]): Promise<unknown>;
  runGitGraphAction(...args: unknown[]): Promise<unknown>;
  cancelGitGraphAction(...args: unknown[]): unknown;
}

const gitGraphService: GitGraphServiceApi = graphService;

/** Commits+refs+stashes+uncommitted for the Git Graph tab, paged. */
export async function projectGitGraph(projectId: string, folderPath: string, opts?: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  gitGraphService.ensureRepoWatch(folder.path).catch(() => {});
  return gitGraphService.getProjectGitGraph(folder.path, opts || {});
}

/** Lazily-loaded full detail (body, signature, file list) for one commit. */
export async function projectGitGraphCommitDetail(projectId: string, folderPath: string, hash: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphCommitDetail(folder.path, hash);
}

/** File list for the Comparison View between two revisions (or the working tree). */
export async function projectGitGraphCompareDetail(projectId: string, folderPath: string, fromHash: unknown, toHash: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphCompareDetail(folder.path, fromHash, toHash);
}

export async function projectGitGraphFileAtRevision(projectId: string, folderPath: string, rev: unknown, filePath: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphFileAtRevision(folder.path, rev, filePath);
}

/** A file's diff between two revisions; `toRevOrNull` null for the working tree. */
export async function projectGitGraphFileDiffBetween(projectId: string, folderPath: string, { fromRev, toRevOrNull, filePath }: { fromRev: unknown; toRevOrNull: unknown; filePath: unknown }) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphFileDiffBetween(folder.path, fromRev, toRevOrNull, filePath);
}

export async function projectGitGraphRepoConfig(projectId: string, folderPath: string) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphRepoConfig(folder.path);
}

export async function setProjectGitGraphRepoConfig(projectId: string, folderPath: string, patch?: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.setGitGraphRepoConfig(folder.path, patch || {});
}

export async function trustProjectGitGraphRepoConfig(projectId: string, folderPath: string, trusted: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.trustGitGraphRepoConfig(folder.path, !!trusted);
}

/** Only ever called after main.js's own confirmation dialog for this exact host. */
export async function setProjectGitGraphAvatarsSelfHostedGitLabHost(projectId: string, folderPath: string, host: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.setGitGraphAvatarsSelfHostedGitLabHost(folder.path, host);
}

/** Writes the repo's shareable Git Graph settings to .axiboard-git-graph.json at its root. */
export async function exportProjectGitGraphRepoConfig(projectId: string, folderPath: string) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.exportGitGraphRepoConfig(folder.path);
}

/** Local vs global git user.name/user.email for the User Details dialog. */
export async function projectGitGraphUserDetails(projectId: string, folderPath: string) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphUserDetails(folder.path);
}

export async function projectGitGraphRemotes(projectId: string, folderPath: string) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphRemotes(folder.path);
}

export async function projectGitGraphTagDetails(projectId: string, folderPath: string, tagName: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphTagDetails(folder.path, tagName);
}

export async function projectGitGraphAvatarUrl(projectId: string, folderPath: string, email: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.getGitGraphAvatarUrl(folder.path, email);
}

/** The generic whitelisted-action dispatcher — actionId is looked up in git-actions.js's ACTIONS table. */
export async function runProjectGitGraphAction(projectId: string, folderPath: string, actionId: unknown, params?: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.runGitGraphAction(folder.path, actionId, params || {});
}

export function cancelProjectGitGraphAction(projectId: string, folderPath: string, actionId: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  return gitGraphService.cancelGitGraphAction(folder.path, actionId);
}
