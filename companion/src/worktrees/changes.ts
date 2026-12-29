// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a worktree holds that is nowhere else (worktree-changes, worktree-file-diff): shared/src/worktree-changes.ts.

import type { UnpushedCommit, UnpushedKind, Unpushed, WorktreeChanges, FileDiff } from '@axiboard/shared/remote/dto-git';
export { canShowChanges, changesMeta, changesVerdict, changeState, commitStat, hasPendingWork, statsText, unpushedBase, unpushedSummary } from '@axiboard/shared/worktree-changes';
export type { UnpushedCommit, UnpushedKind, Unpushed, WorktreeChanges, FileDiff };
