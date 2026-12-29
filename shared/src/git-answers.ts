// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the computer answers to the calls that change a working tree, read the same way by every client: the batches a
// long list of paths goes in, and what each answer means.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import type { DiscardFailure, DiscardResult, IgnoreResult, ReadEditFileResult, SaveEditFileResult } from './remote/dto-git';

/** The most paths one stage-project-git-files or discard-project-git-files takes. */
const MAX_PATHS = 5000;
/** A commit runs the repository's hooks, which can take long. */
const COMMIT_TIMEOUT_MS = 10 * 60_000;
/** A pull goes over the network: the computer gives up at 120 s, so a client waits a little longer. */
const PULL_TIMEOUT_MS = 130_000;
/** The id of the pull in the computer's git graph actions: its progress events and its cancel are named by it. */
const PULL_ACTION_ID = 'pullCurrentBranch';

/** The paths in as many calls as they need; `null` (every change) is one. */
function pathBatches(paths: readonly string[] | null): (string[] | null)[] {
  if (paths === null) return [null];
  const batches: string[][] = [];
  for (let i = 0; i < paths.length; i += MAX_PATHS) batches.push(paths.slice(i, i + MAX_PATHS));
  return batches;
}

/** What one discard could not move to the Trash; throws with the computer's message when it says no. */
function discardFailures(result: DiscardResult | null | undefined): DiscardFailure[] {
  if (!result || result.error || result.ok === false) throw new Error(result?.error || 'Git could not discard these changes');
  return result.failed ?? [];
}

/** A folder the computer would ignore whole though it was shown as one row, and how many files it holds. */
type IgnoredFolder = NonNullable<IgnoreResult['folders']>[number];

/**
 * The folders an ignore would take whole, to ask about before calling again with them; none when it is done. Throws
 * with the computer's message when it says no.
 */
function ignoredFolders(result: IgnoreResult | null | undefined): IgnoredFolder[] {
  if (result?.code === 'FOLDER' && result.folders?.length) return result.folders;
  if (!result || result.error || result.ok === false) throw new Error(result?.error || 'Git could not add this to .gitignore');
  return [];
}

/** A changed file to edit: its text, the version to save against, and the staged copy it is compared with. */
type EditFile = { content: string; base: string; version: string };

function editFile(result: ReadEditFileResult | null | undefined): EditFile {
  if (!result || result.error || !result.ok || typeof result.content !== 'string' || typeof result.version !== 'string') {
    throw new Error(result?.error || 'The computer could not open this file');
  }
  return { content: result.content, base: typeof result.base === 'string' ? result.base : result.content, version: result.version };
}

/** How a save went: the new version, or `changed` when the file changed on the computer since it was read. */
type EditSave = { ok: true; version: string } | { ok: false; changed: boolean; error: string };

function editSave(result: SaveEditFileResult | null | undefined): EditSave {
  if (result?.ok && typeof result.version === 'string') return { ok: true, version: result.version };
  return { ok: false, changed: result?.code === 'CHANGED', error: result?.error || 'The computer could not save this file' };
}

export type { IgnoredFolder, EditFile, EditSave };

export { MAX_PATHS, COMMIT_TIMEOUT_MS, PULL_TIMEOUT_MS, PULL_ACTION_ID, pathBatches, discardFailures, ignoredFolders, editFile, editSave };
