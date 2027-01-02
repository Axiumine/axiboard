// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diffs the comments are looked for in (views/diff-comments): both sides of a file, the one that is not on screen
// too, and where a comment is shown from the list of them.
import type { CommentSide, SideDiffs } from '../diff-comments/anchor';
import type { DiffSource } from '../diff-comments/diff-source';
import { gitDiffKey, gitSelectionKey, gitSideItems } from './changes-model';
import type { GitTabState, Item } from './changes-model';
import { drawnTimes, followViews, type GitTabStore, requestDiff, shownStore, tabState } from './changes-store';
import { isFolderEntry } from './folder-entry';

/** A side of a file with a change, in the repository as it was last read: the list of comments stays open meanwhile. */
function itemOf(state: GitTabState, repoPath: string, path: string, side: CommentSide): Item | undefined {
  const changes = state.repositories?.find((one) => one.path === repoPath)?.changes ?? [];
  return gitSideItems(changes).find((item) => item.side === side && item.change.path === path);
}

function sideOf(state: GitTabState, repoPath: string, path: string, side: CommentSide): SideDiffs[CommentSide] {
  if (isFolderEntry(path) || !itemOf(state, repoPath, path, side)) return null;
  const entry = state.diffs.get(gitDiffKey({ path: repoPath }, side, path));
  // One Git could not give has no lines to look in.
  return entry && (entry.parsed ?? null);
}

export const sideDiffs = (state: GitTabState, repoPath: string, path: string): SideDiffs => ({ unstaged: sideOf(state, repoPath, path, 'unstaged'), staged: sideOf(state, repoPath, path, 'staged') });

/** Reads those of a file that are not read yet, or not since the repository was: the view is drawn again with them. */
export function requestSides(store: GitTabStore, repoPath: string, path: string): void {
  const state = tabState(store.project.id);
  const repo = state.repositories?.find((one) => one.path === repoPath);
  for (const side of ['unstaged', 'staged'] as const) {
    const item = itemOf(state, repoPath, path, side);
    if (!repo || !item) continue;
    store.awaited.add(gitDiffKey(repo, side, path));
    requestDiff(store, state, repo, item);
  }
}

export function diffSource(store: GitTabStore, repoPath: string): DiffSource {
  const state = tabState(store.project.id);
  return {
    subscribe: followViews,
    version: drawnTimes,
    request: (path) => requestSides(shownStore(store), repoPath, path),
    sides: (path) => sideDiffs(state, repoPath, path),
    show: (path, side) => {
      state.selectedFiles.set(repoPath, gitSelectionKey(side, path));
      const shown = shownStore(store);
      shown.staleNote = '';
      shown.emit();
      return shown.body;
    },
  };
}
