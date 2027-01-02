// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// All that the branch of a repository has more than its base, beside what is not committed: whether the Changes show it,
// and what was read of it. It is kept as a repository of its own (GitRepo with a `base`), with a state of its own, so
// that the list, the diff and the comments are the same ones, and nothing of it is taken for what can be staged.
import type { GitRepo } from '../../../common/ipc/git-changes-answers';
import { textIn } from '../../../common/unknown-values';
import { newTabState, type GitTabState } from './changes-model';
import { drawViews, prepareChanges, shownStore, tabState, type GitTabStore } from './changes-store';
import { outdateDiffs } from './diff-reads';

export interface BranchView {
  /** Shown in place of what is not committed. */
  isShown: boolean;
  /** Its one repository is the branch, null until it was read. */
  state: GitTabState;
  /** The reading of the repository it was last read with. */
  readWith: GitRepo | null;
  /** Why there is none. */
  error: string;
  /** How many files are not in the list. */
  left: number;
}

const views = new Map<string, BranchView>();

/** That of a repository: it outlives the view, which the page draws again. */
export function branchView(projectId: string, repoPath: string): BranchView {
  const key = `${projectId}\0${repoPath}`;
  const view = views.get(key) ?? { isShown: false, state: newTabState(), readWith: null, error: '', left: 0 };
  views.set(key, view);
  return view;
}

export const branchRepo = ({ state }: BranchView): GitRepo | null => state.repositories?.[0] ?? null;

/** The state that holds the diffs of a repository, which for a branch is its own. */
export const stateOf = (projectId: string, repo: GitRepo): GitTabState => (repo.base ? branchView(projectId, repo.path).state : tabState(projectId));

export function chooseBranch(store: GitTabStore, repoPath: string, isShown: boolean): void {
  branchView(store.project.id, repoPath).isShown = isShown;
  store.emit();
}

/** What is not committed was asked for by name, in a view that may be there already. */
export function leaveBranch(projectId: string, repoPath: string): void {
  const view = branchView(projectId, repoPath);
  if (!view.isShown) return;
  view.isShown = false;
  drawViews(projectId);
}

/** Reads the branch again, once for each reading of its repository, and draws it. */
export async function readBranch(asker: GitTabStore, repo: GitRepo): Promise<void> {
  const { id } = asker.project;
  const view = branchView(id, repo.path);
  if (view.readWith === repo) return;
  view.readWith = repo;
  const answer = await window.api.getBranchChanges(id, repo.path).catch((error: unknown) => ({ error: textIn(error) }));
  if (view.readWith !== repo) return;
  const { state } = view;
  // The page may have been drawn again since.
  const store = shownStore(asker);
  outdateDiffs(state);
  if ('error' in answer) {
    Object.assign(view, { error: answer.error, left: 0 });
    state.repositories = null;
  } else {
    const branch = { ...repo, changes: answer.changes, base: answer.base };
    Object.assign(view, { error: '', left: answer.left });
    Object.assign(state, { repositories: [branch], selectedRepo: repo.path });
    prepareChanges(store, state, branch);
  }
  const scroll = store.body.scrollTop;
  store.emit();
  store.body.scrollTop = scroll;
}
