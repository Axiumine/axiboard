// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's repositories as the desktop's Git tab shows them: what changed, as a list or a tree, and the diff of one
// file. The model is shared/src/git-tree.ts; here are its colours.

import { colors } from '@/theme';
import type { Change, Commit, Repository } from '@axiboard/shared/remote/dto-git';
export { diffLines, isFolderEntry, statusLetter, treeRows, type DiffLine, type TreeRow } from '@axiboard/shared/git-tree';
export type { Change, Commit, Repository };

/** The colour of each kind of change, in every list of changed files. */
export const STATUS_COLORS: Record<Change['status'], string> = {
  modified: colors.attention,
  added: colors.running,
  untracked: colors.running,
  deleted: colors.danger,
  renamed: colors.accent,
  conflicted: colors.danger,
};
