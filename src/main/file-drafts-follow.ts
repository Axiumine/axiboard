// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What happens to the drafts (file-drafts.ts) when their files are renamed, moved or trashed.

import path from 'path';
import { isFilePath, type Draft } from './file-drafts-files';

/** What a file action of the explorers (file-management.js) answers. */
interface FileActionResult {
  cancelled?: boolean;
  action?: string;
  filePath?: string;
  newFilePath?: string;
  changes?: Array<{ filePath?: string }>;
}

/** What following a file action needs of the store. */
interface DraftAccess {
  all: () => Draft[];
  set: (filePath: string, draft: Draft) => { ok: boolean };
  remove: (filePath: string) => void;
}

interface DraftFollow {
  move(from: string, to: unknown): void;
  removeUnder(target: unknown): void;
  follow(result: FileActionResult | null | undefined): void;
}

function createDraftFollow({ all, set, remove }: DraftAccess): DraftFollow {
  /** The drafts of `target`, or of the files under it when it is a folder, among `drafts` (all of them when none are given). */
  function under(target: unknown, drafts: Draft[] = all()): Draft[] {
    return isFilePath(target) ? drafts.filter((d) => d.filePath === target || d.filePath.startsWith(target + path.sep)) : [];
  }

  /** A file or folder was renamed or moved: its drafts go with it. */
  function move(from: string, to: unknown): void {
    if (!isFilePath(to)) return;
    for (const draft of under(from)) {
      if (set(to + draft.filePath.slice(from.length), draft).ok) remove(draft.filePath);
    }
  }

  /** A file or folder went to the Trash: its unsaved edits are dropped, as the question said. */
  function removeUnder(target: unknown): void {
    removeAmong(target, all());
  }

  function removeAmong(target: unknown, drafts: Draft[]): void {
    for (const draft of under(target, drafts)) remove(draft.filePath);
  }

  /** The drafts are read once for all the changes, not once for each. */
  function removeChanged(changes: Array<{ filePath?: string }>): void {
    const drafts = changes.length ? all() : [];
    for (const change of changes) removeAmong(change.filePath, drafts);
  }

  /** What a file action of the explorers (file-management.js) means for the drafts. */
  function follow(result: FileActionResult | null | undefined): void {
    if (!result || result.cancelled) return;
    if (result.action === 'rename' || result.action === 'move') {
      if (result.filePath && result.newFilePath) move(result.filePath, result.newFilePath);
    } else if (result.action === 'trash') {
      removeUnder(result.filePath);
    } else if (result.action === 'trash-many') {
      removeChanged(result.changes || []);
    }
  }

  return { move, removeUnder, follow };
}

export { createDraftFollow };
export type { FileActionResult };
