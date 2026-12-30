// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the modules above the Changes view do for it, given to its page seam (views/git-changes/page-deps.ts).
import { gitGraphRefreshAfterCommit } from '../../views/git-graph/data';
import { gitChangesRefreshAfterCommit } from '../../views/git-changes/changes-store';
import { gitCommitToast, openCommitDialog } from '../../views/git-changes/commit-dialog';
import { setGitChangesCalls } from '../../views/git-changes/page-deps';

export function wireGitChanges(): void {
  setGitChangesCalls({ gitGraphRefreshAfterCommit, gitChangesRefreshAfterCommit, gitCommitToast, openCommitDialog });
}
