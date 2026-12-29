// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's history (get-project-git-graph), and the diff of a file between two revisions, which the computer
// sends as the two versions of the file: shared/src/git-history.ts and git-line-diff.ts.

import type { Refs, GraphCommit, Stash, Uncommitted } from '@axiboard/shared/remote/dto-git';
export { buildLayoutInput, type HistoryRow } from '@axiboard/shared/git-history';
export { lineDiff } from '@axiboard/shared/git-line-diff';
export type { Refs, GraphCommit, Stash, Uncommitted };
