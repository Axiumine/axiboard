// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The changes of a project's repositories (projects.ts): their diffs, staging, commit message, discarding, ignoring and
// editing. Every call re-checks its folder first (requireGitFolder).

import { readStagedChanges } from './git-actions';
import { generateCommitMessage } from './commit-message';
import { codeOf, messageOf as errMessage } from '../common/unknown-values';
import { git } from './projects-state';
import { requireGitFolder } from './projects-git-folders';

/** Diff one changed file: against HEAD, or one side ('unstaged' / 'staged') to stage from. */
export async function projectGitDiff(projectId: string, folderPath: string, filePath: string, side: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  if (side === 'unstaged' || side === 'staged') {
    const diff = { ...(await git.sideDiff(folder.path, filePath, side)) };
    delete diff.change;
    return { ok: true, ...diff };
  }
  return { ok: true, ...(await git.fileDiff(folder.path, filePath)) };
}

/** Stage or unstage whole files of an attached repository (`paths` null: every change). */
export async function stageProjectGitFiles(projectId: string, folderPath: string, paths: unknown, stage: unknown) {
  const folder = requireGitFolder(projectId, folderPath);
  await git.stageFiles(folder.path, paths, !!stage);
  return { ok: true };
}

/** A commit message for what is staged in an attached repository (commit-message.js: rules, no AI). */
export async function projectGitCommitMessage(projectId: string, folderPath: string) {
  const folder = requireGitFolder(projectId, folderPath);
  const result = generateCommitMessage(await readStagedChanges(folder.path));
  return result ? { ok: true, empty: false, ...result } : { ok: true, empty: true };
}

/** The picked lines of a file's diff, and the side they are picked on. */
export interface PickedLines {
  filePath: unknown;
  side: unknown;
  diffId: unknown;
  lines: unknown;
}

/** Stage (side 'unstaged'), unstage ('staged') or discard ('discard', this computer's interfaces alone) the picked lines of a file's diff. */
export async function stageProjectGitLines(projectId: string, folderPath: string, { filePath, side, diffId, lines }: PickedLines) {
  const folder = requireGitFolder(projectId, folderPath);
  try {
    return { ok: true, ...(await git.stageLines(folder.path, filePath, side, diffId, lines)) };
  } catch (err) {
    if (codeOf(err) === 'STALE') return { ok: false, code: 'STALE', error: errMessage(err) };
    throw err;
  }
}

/** Discard the working-tree changes of files and folders (paths null: all); untracked files go to `trash`. */
export async function discardProjectGitFiles(projectId: string, folderPath: string, paths: unknown, { trash }: { trash?: unknown } = {}) {
  const folder = requireGitFolder(projectId, folderPath);
  return { ok: true, ...(await git.discardFiles(folder.path, paths, { trash })) };
}

/** Add files and folders to the repository's .gitignore; with `untrack`, take what is tracked out of Git too. */
export async function ignoreProjectGitPaths(projectId: string, folderPath: string, paths: unknown, how: { untrack?: unknown; folders?: unknown }) {
  const folder = requireGitFolder(projectId, folderPath);
  return { ok: true, ...(await git.ignorePaths(folder.path, paths, { untrack: !!how.untrack, folders: how.folders })) };
}

/** A changed file's text to edit from the Git tab, with its version and the staged copy it is compared with. */
export async function readProjectGitEditFile(projectId: string, folderPath: string, filePath: string) {
  const folder = requireGitFolder(projectId, folderPath);
  return { ok: true, ...(await git.readEditableFile(folder.path, filePath)) };
}

/** A file edited from the Git tab: its new text, and the version that was read. */
export interface EditedFile {
  filePath: string;
  content: unknown;
  version?: unknown;
}

/** Save a file edited from the Git tab to the working tree; CHANGED when it changed on disk since `version`. */
export async function saveProjectGitEditFile(projectId: string, folderPath: string, { filePath, content, version }: EditedFile) {
  const folder = requireGitFolder(projectId, folderPath);
  return git.saveEditedFile(folder.path, filePath, content, version || null);
}
