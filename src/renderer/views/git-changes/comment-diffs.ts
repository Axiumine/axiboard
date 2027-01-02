// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diffs the comments are looked for in (views/diff-comments): both sides of a file, the one that is not on screen
// too, and that of its branch, and where a comment is shown from the list of them.
import { renamed } from '../../../../shared/src/diff-comment-list';
import type { CommentSide, SideDiffs } from '../diff-comments/anchor';
import type { DiffSource } from '../diff-comments/diff-source';
import { branchRepo, branchView, readBranch } from './branch-view';
import { gitDiffKey, gitSelectionKey, gitSideItems } from './changes-model';
import type { GitRepo, GitTabState, Item } from './changes-model';
import { drawnTimes, followViews, type GitTabStore, requestDiff, shownStore, tabState } from './changes-store';
import { isFolderEntry } from './folder-entry';

type OwnSide = Exclude<CommentSide, 'branch'>;

/** A side of a file with a change, in the repository as it was last read: the list of comments stays open meanwhile. */
function itemOf(state: GitTabState, repoPath: string, path: string, side: OwnSide): Item | undefined {
  const changes = state.repositories?.find((one) => one.path === repoPath)?.changes ?? [];
  return gitSideItems(changes).find((item) => item.side === side && item.change.path === path);
}

function sideOf(state: GitTabState, repoPath: string, path: string, side: OwnSide): SideDiffs[OwnSide] {
  if (isFolderEntry(path) || !itemOf(state, repoPath, path, side)) return null;
  const entry = state.diffs.get(gitDiffKey({ path: repoPath }, side, path));
  // One Git could not give has no lines to look in.
  return entry && (entry.parsed ?? null);
}

function branchDiff(projectId: string, repoPath: string, path: string): SideDiffs['branch'] {
  const { state, error } = branchView(projectId, repoPath);
  if (!state.repositories) return error ? null : undefined;
  return sideOf(state, repoPath, path, 'unstaged');
}

export function sideDiffs(projectId: string, repoPath: string, path: string): SideDiffs {
  const state = tabState(projectId);
  return { unstaged: sideOf(state, repoPath, path, 'unstaged'), staged: sideOf(state, repoPath, path, 'staged'), branch: branchDiff(projectId, repoPath, path) };
}

/** What has a change where a comment of this side is: in the repository, or on its branch. */
function changesOf(projectId: string, repoPath: string, side: CommentSide) {
  const state = side === 'branch' ? branchView(projectId, repoPath).state : tabState(projectId);
  return state.repositories?.find((one) => one.path === repoPath)?.changes ?? [];
}

/** Reads the diff of a file, on screen or not: the view is drawn again with it. */
function requestSide(store: GitTabStore, state: GitTabState, repo: GitRepo, { path, side }: { path: string; side: OwnSide }): void {
  const item = itemOf(state, repo.path, path, side);
  if (!item) return;
  store.awaited.add(gitDiffKey(repo, side, path));
  requestDiff(store, state, repo, item);
}

/** Reads those of a file that are not read yet, or not since the repository was: the view is drawn again with them. */
export function requestSides(store: GitTabStore, repo: GitRepo, path: string): void {
  for (const side of ['unstaged', 'staged'] as const) requestSide(store, tabState(store.project.id), repo, { path, side });
}

/** The branch is read first, when it was not: its files tell whether the one asked for is among them. */
function requestBranch(store: GitTabStore, repo: GitRepo, path: string): void {
  void readBranch(store, repo);
  const view = branchView(store.project.id, repo.path);
  const branch = branchRepo(view);
  if (branch) requestSide(store, view.state, branch, { path, side: 'unstaged' });
}

export function diffSource(store: GitTabStore, repoPath: string): DiffSource {
  const { id } = store.project;
  return {
    subscribe: followViews,
    version: drawnTimes,
    request: (path, side) => {
      const repo = tabState(id).repositories?.find((one) => one.path === repoPath);
      if (repo) (side === 'branch' ? requestBranch : requestSides)(shownStore(store), repo, path);
    },
    sides: (path) => sideDiffs(id, repoPath, path),
    renamed: (comment) => renamed(comment, changesOf(id, repoPath, comment.where)),
    show: (path, side) => {
      const branch = branchView(id, repoPath);
      branch.isShown = side === 'branch';
      const [state, list] = side === 'branch' ? [branch.state, 'unstaged'] : [tabState(id), side];
      state.selectedFiles.set(repoPath, gitSelectionKey(list, path));
      const shown = shownStore(store);
      shown.staleNote = '';
      shown.emit();
      return shown.body;
    },
  };
}
