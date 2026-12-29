// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Committing what is staged, and pulling the checked-out branch: the pure part is shared/src/git-commit.ts. The
// requests are in stage-requests.ts.

export { canCommitWith, clearCommitDraft, commitDraft, commitOutcome, expectedBranch, MAX_MESSAGE, pullError, setCommitDraft, type CommitOutcome } from '@axiboard/shared/git-commit';
