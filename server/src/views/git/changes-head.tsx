// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over the Changes, for the repository under the cursor: "Uncommitted | Branch" in Git, and how many comments it has.
import type { Repository } from '@axiboard/shared/remote/dto-git';
import type { Vcs } from '@axiboard/shared/vcs-id';
import type { ReactNode } from 'react';
import { repoName, type ChangeRow } from './changes-rows';
import { useComments, useReread, useTidyComments } from './comments-data';
import { ScopeBar } from './scope-bar';

export interface ChangesHeadProps {
  /** The project's id, scoped to Mercurial when its views are on it. */
  readonly id: string;
  readonly vcs: Vcs;
  readonly repos: readonly Repository[];
  readonly row: ChangeRow | undefined;
  readonly onBranch: (folder: string) => void;
  readonly onComments: (folder: string) => void;
}

export function ChangesHead({ id, vcs, repos, row, onBranch, onComments }: ChangesHeadProps): ReactNode {
  const { kept, store } = useComments(id);
  useReread(store);
  useTidyComments(id);
  const repo = row?.repo;
  if (!repo?.git) return null;
  const count = kept.filter((one) => one.repo === repo.path).length;
  // A Mercurial branch has no main one it is measured from.
  if (vcs !== 'git' && !count) return null;
  const scope = (isBranch: boolean): void => {
    if (isBranch) onBranch(repo.path);
  };
  const name = repos.filter((one) => one.git).length > 1 ? repoName(repo) : undefined;
  return <ScopeBar isBranch={vcs === 'git' ? false : undefined} repo={name} comments={count} onScope={scope} onComments={() => onComments(repo.path)} />;
}
