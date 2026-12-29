// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The requests that stage and unstage, and the refresh after them.

import type { QueryClient } from '@tanstack/react-query';

import { request, useCapability } from '@/store/connection';

import { commitOutcome, pullError, type CommitOutcome } from './commit';
import { stageOutcome, type Side, type StageOutcome } from './staging';
import { COMMIT_TIMEOUT_MS, discardFailures, editFile, editSave, ignoredFolders, MAX_PATHS, pathBatches, PULL_ACTION_ID, PULL_TIMEOUT_MS, type EditFile, type EditSave, type IgnoredFolder } from '@axiboard/shared/git-answers';
import type { DiscardFailure, DiscardResult, IgnoreResult, ReadEditFileResult, SaveEditFileResult } from '@axiboard/shared/remote/dto-git';
export type { DiscardFailure, EditFile, EditSave, IgnoredFolder };
export { COMMIT_TIMEOUT_MS, MAX_PATHS, PULL_ACTION_ID, PULL_TIMEOUT_MS };

/** Whether the computer can stage files and lines; an older one keeps the read-only list and diff. */
export function useCanStage(): boolean {
  const files = useCapability('stage-project-git-files');
  const lines = useCapability('stage-project-git-lines');
  return files && lines;
}

/**
 * Stage (or unstage) files: `paths` null is every change of the folder.
 * Throws with the computer's message when it says no.
 */
export async function stageFiles(projectId: string, folder: string, paths: string[] | null, stage: boolean): Promise<void> {
  for (const batch of pathBatches(paths)) {
    const outcome = stageOutcome(await request('stage-project-git-files', [projectId, folder, batch, stage]));
    if (!outcome.ok) throw new Error(outcome.error);
  }
}

/**
 * Stage the picked lines of a file's diff (side 'unstaged'), or unstage them
 * (side 'staged'). `diffId` names the diff the line numbers come from; when the
 * file has changed since, the outcome is `stale`.
 */
export async function stageLines(projectId: string, folder: string, path: string, side: Side, diffId: string, lines: number[]): Promise<StageOutcome> {
  try {
    return stageOutcome(await request('stage-project-git-lines', [projectId, folder, path, side, diffId, lines]));
  } catch (err: any) {
    return { ok: false, error: err?.message || String(err), stale: false };
  }
}

/** Read the changes and the open diffs again, after something was staged. */
export function refreshGit(queryClient: QueryClient, projectId: string): Promise<unknown> {
  return Promise.all([queryClient.invalidateQueries({ queryKey: ['git-info', projectId] }), queryClient.invalidateQueries({ queryKey: ['diff'] })]);
}

/** `refreshGit`, and the Git Graph of this folder too: a commit, a pull or a refresh asked for changed what it shows. */
export function refreshRepo(queryClient: QueryClient, projectId: string, folder: string): Promise<unknown> {
  return Promise.all([refreshGit(queryClient, projectId), queryClient.invalidateQueries({ queryKey: ['git-graph', projectId, folder] })]);
}

// --- Discard and .gitignore (the row menu of the Changes list) ---

/** Whether the computer can discard changes; an older one only stages. */
export function useCanDiscard(): boolean {
  return useCapability('discard-project-git-files');
}

/** Whether the computer can add paths to .gitignore (and take them out of Git). */
export function useCanIgnore(): boolean {
  return useCapability('ignore-project-git-paths');
}

/**
 * Discard the working-tree changes of these files (null: all of them); the
 * untracked ones go to the Trash on the computer. Resolves what could not go
 * there; throws with the computer's message when it says no.
 */
export async function discardFiles(projectId: string, folder: string, paths: string[] | null): Promise<DiscardFailure[]> {
  const failed: DiscardFailure[] = [];
  for (const batch of pathBatches(paths)) {
    failed.push(...discardFailures(await request<DiscardResult | null>('discard-project-git-files', [projectId, folder, batch])));
  }
  return failed;
}

/**
 * Add files or folders to the repository's .gitignore; with `untrack`, take them out of Git too. When that would take a
 * whole folder shown as one row, a newer computer writes nothing and the folders come back to be asked about; call
 * again with their paths as `folders`. Throws with the computer's message when it says no.
 */
export async function ignorePaths(projectId: string, folder: string, paths: string[], untrack: boolean, folders?: string[]): Promise<IgnoredFolder[]> {
  return ignoredFolders(await request<IgnoreResult | null>('ignore-project-git-paths', [projectId, folder, paths, untrack, ...(folders ? [folders] : [])]));
}

/** Whether the computer can open a changed file for editing from its diff, and save it. */
export function useCanEdit(): boolean {
  const read = useCapability('read-project-git-edit-file');
  const save = useCapability('save-project-git-edit-file');
  return read && save;
}

export async function readEditFile(projectId: string, folder: string, path: string): Promise<EditFile> {
  return editFile(await request<ReadEditFileResult | null>('read-project-git-edit-file', [projectId, folder, path]));
}

/** Save an edited file to the computer's working tree; `version` null overwrites whatever is there. */
export async function saveEditFile(projectId: string, folder: string, path: string, text: string, version: string | null): Promise<EditSave> {
  return editSave(await request<SaveEditFileResult | null>('save-project-git-edit-file', [projectId, folder, path, text, ...(version ? [version] : [])]));
}

// --- Commit and pull ---

/** Whether the computer can commit what is staged; an older one has no Commit button. */
export function useCanCommit(): boolean {
  return useCapability('commit-project-git-staged');
}

/** Whether the computer can pull the checked-out branch; an older one has no Pull button. */
export function useCanPull(): boolean {
  return useCapability('pull-project-git-branch');
}

/**
 * Commit what is staged in `folder` with `message`. `branch` is the one the
 * phone shows ('HEAD' when detached): the computer refuses when the checkout
 * changed. Never throws: a refusal and a lost connection are both `ok: false`.
 */
export async function commitStaged(projectId: string, folder: string, message: string, branch: string): Promise<CommitOutcome> {
  try {
    return commitOutcome(await request('commit-project-git-staged', [projectId, folder, message, branch], { timeoutMs: COMMIT_TIMEOUT_MS }));
  } catch (err: any) {
    return { ok: false, error: err?.message || String(err) };
  }
}

/**
 * Pull the checked-out branch of `folder` from its upstream. `branch` is the
 * one the phone shows. Resolves the error to show, or null when it went
 * through; a lost connection rejects.
 */
export async function pullBranch(projectId: string, folder: string, branch: string): Promise<string | null> {
  return pullError(await request('pull-project-git-branch', [projectId, folder, branch], { timeoutMs: PULL_TIMEOUT_MS }));
}
