// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The requests that stage and unstage, and the refresh after them.

import type { QueryClient } from '@tanstack/react-query';

import { request, useCapability } from '@/store/connection';

import { commitOutcome, pullError, type CommitOutcome } from './commit';
import { stageOutcome, type Side, type StageOutcome } from './staging';
import type { DiscardFailure, IgnoreResult } from '@axiboard/shared/remote/dto-git';
export type { DiscardFailure };

/** Whether the computer can stage files and lines; an older one keeps the read-only list and diff. */
export function useCanStage(): boolean {
  const files = useCapability('stage-project-git-files');
  const lines = useCapability('stage-project-git-lines');
  return files && lines;
}

/** The most paths one stage-project-git-files takes. */
export const MAX_PATHS = 5000;

/**
 * Stage (or unstage) files: `paths` null is every change of the folder.
 * Throws with the computer's message when it says no.
 */
export async function stageFiles(projectId: string, folder: string, paths: string[] | null, stage: boolean): Promise<void> {
  const batches: (string[] | null)[] = paths === null ? [null] : [];
  if (paths) for (let i = 0; i < paths.length; i += MAX_PATHS) batches.push(paths.slice(i, i + MAX_PATHS));
  for (const batch of batches) {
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
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ['git-info', projectId] }),
    queryClient.invalidateQueries({ queryKey: ['diff'] }),
  ]);
}

/** `refreshGit`, and the Git Graph of this folder too: a commit, a pull or a refresh asked for changed what it shows. */
export function refreshRepo(queryClient: QueryClient, projectId: string, folder: string): Promise<unknown> {
  return Promise.all([
    refreshGit(queryClient, projectId),
    queryClient.invalidateQueries({ queryKey: ['git-graph', projectId, folder] }),
  ]);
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
  const batches: (string[] | null)[] = paths === null ? [null] : [];
  if (paths) for (let i = 0; i < paths.length; i += MAX_PATHS) batches.push(paths.slice(i, i + MAX_PATHS));
  const failed: DiscardFailure[] = [];
  for (const batch of batches) {
    const result = await request<{ ok?: boolean; error?: string; failed?: DiscardFailure[] } | null>('discard-project-git-files', [projectId, folder, batch]);
    if (!result || result.error || result.ok === false) throw new Error(result?.error || 'Git could not discard these changes');
    failed.push(...(result.failed ?? []));
  }
  return failed;
}

/** A folder the computer would ignore whole though it was shown as one row, and how many files it holds. */
export type IgnoredFolder = NonNullable<IgnoreResult['folders']>[number];

/**
 * Add files or folders to the repository's .gitignore; with `untrack`, take them out of Git too. When that would take a
 * whole folder shown as one row, a newer computer writes nothing and the folders come back to be asked about; call
 * again with their paths as `folders`. Throws with the computer's message when it says no.
 */
export async function ignorePaths(projectId: string, folder: string, paths: string[], untrack: boolean, folders?: string[]): Promise<IgnoredFolder[]> {
  const result = await request<IgnoreResult | null>('ignore-project-git-paths', [projectId, folder, paths, untrack, ...(folders ? [folders] : [])]);
  if (result?.code === 'FOLDER' && result.folders?.length) return result.folders;
  if (!result || result.error || result.ok === false) throw new Error(result?.error || 'Git could not add this to .gitignore');
  return [];
}

/** Whether the computer can open a changed file for editing from its diff, and save it. */
export function useCanEdit(): boolean {
  const read = useCapability('read-project-git-edit-file');
  const save = useCapability('save-project-git-edit-file');
  return read && save;
}

/** A changed file to edit: its text on the computer, the version to save against, and the staged copy it is compared with. */
export type EditFile = { content: string; base: string; version: string };

export async function readEditFile(projectId: string, folder: string, path: string): Promise<EditFile> {
  const result = await request<{ ok?: boolean; error?: string; content?: string; base?: string; version?: string } | null>('read-project-git-edit-file', [projectId, folder, path]);
  if (!result || result.error || !result.ok || typeof result.content !== 'string' || typeof result.version !== 'string') {
    throw new Error(result?.error || 'The computer could not open this file');
  }
  return { content: result.content, base: typeof result.base === 'string' ? result.base : result.content, version: result.version };
}

/** How a save went: the new version, or `changed` when the file changed on the computer since it was read. */
export type EditSave = { ok: true; version: string } | { ok: false; changed: boolean; error: string };

/** Save an edited file to the computer's working tree; `version` null overwrites whatever is there. */
export async function saveEditFile(projectId: string, folder: string, path: string, text: string, version: string | null): Promise<EditSave> {
  const result = await request<{ ok?: boolean; code?: string; error?: string; version?: string } | null>(
    'save-project-git-edit-file', [projectId, folder, path, text, ...(version ? [version] : [])]);
  if (result?.ok && typeof result.version === 'string') return { ok: true, version: result.version };
  return { ok: false, changed: result?.code === 'CHANGED', error: result?.error || 'The computer could not save this file' };
}

// --- Commit and pull ---

/** A commit runs the repository's hooks, which can take long. */
export const COMMIT_TIMEOUT_MS = 10 * 60_000;
/** A pull goes over the network: the computer gives up at 120 s, so the phone waits a little longer. */
export const PULL_TIMEOUT_MS = 130_000;
/** The id of the pull in the computer's git graph actions: its progress events and its cancel are named by it. */
export const PULL_ACTION_ID = 'pullCurrentBranch';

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
