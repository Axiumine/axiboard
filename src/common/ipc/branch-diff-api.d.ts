// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a branch has more than its base, to read in the Changes (src/main/checks/branch-diff.ts).

import type { ChecksFailure } from '../../../shared/src/remote/dto-agents-checks';
import type { BranchBase, GitChange, GitDiffAnswer } from './git-changes-answers';

/** The files that differ from the base, committed or not. */
export interface BranchChanges {
  base: BranchBase;
  changes: GitChange[];
  /** How many more there are than those listed. */
  left: number;
}

/** A file of that list, and the commit of the base it was listed from. */
export interface BranchFile {
  base: string;
  path: string;
  /** What a renamed file was called. */
  from?: string;
}

export interface BranchDiffApi {
  getBranchChanges(projectId: string, repo: string): Promise<BranchChanges | ChecksFailure>;
  getBranchDiff(projectId: string, repo: string, file: BranchFile): Promise<GitDiffAnswer>;
}
