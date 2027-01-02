// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Changes say of a branch: the choice between what is not committed and all that the branch has more than its
// base, and the line that names the base.
import { useEffect } from 'react';
import type { ReactElement } from 'react';
import { branchNote } from '../../../../shared/src/git-branch-note';
import type { GitRepo } from '../../../common/ipc/git-changes-answers';
import { useGlobalEvent } from '../sidebar/owner-document';
import { takeAskedBranch } from './branch-asked';
import { branchRepo, branchView, chooseBranch, readBranch, type BranchView } from './branch-view';
import { gitStagesLines } from './changes-model';
import type { GitTabStore } from './changes-store';

/** The branch of a repository while it is shown, read again whenever the repository is; null for what is not committed. */
export function useBranch(store: GitTabStore, repo: GitRepo): BranchView | null {
  const view = branchView(store.project.id, repo.path);
  useEffect(() => {
    if (view.isShown) void readBranch(store, repo);
  });
  useGlobalEvent('window', 'storage', () => {
    if (!store.embedded && store.fixedRepo === repo.path && takeAskedBranch(store.project.id, repo.path)) chooseBranch(store, repo.path, true);
  });
  return view.isShown ? view : null;
}

/** Git alone: a Mercurial branch has no main one it is measured from. */
export function ScopeToggle({ store, repo }: Readonly<{ store: GitTabStore; repo: GitRepo }>): ReactElement | null {
  if (!gitStagesLines(store.project.id)) return null;
  const { isShown } = branchView(store.project.id, repo.path);
  const button = (isBranch: boolean, label: string, title: string): ReactElement => (
    <button type="button" id={`git-scope-${label.toLowerCase()}`} className={`git-view-btn git-scope-btn${isShown === isBranch ? ' on' : ''}`} title={title} aria-pressed={isShown === isBranch} onClick={() => chooseBranch(store, repo.path, isBranch)}>
      {label}
    </button>
  );
  return (
    <span className="git-scope" role="group" aria-label="What to compare">
      {button(false, 'Uncommitted', 'What is not committed yet')}
      {button(true, 'Branch', 'All that this branch has more than its main branch, to read and comment')}
    </span>
  );
}

function noteOf(view: BranchView): string {
  const { base, changes } = branchRepo(view) ?? {};
  return branchNote(base && changes ? { base, count: changes.length } : null, view.error, view.left);
}

export const BranchNote = ({ view }: Readonly<{ view: BranchView }>): ReactElement => <div className="git-branch-note">{noteOf(view)}</div>;
