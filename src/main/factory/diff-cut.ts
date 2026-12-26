// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A diff that git-ops.ts cut ends with a line that says so. The approver is told: the reviewers did
// not read all of it in the diff, so it reads the rest in the worktree.

const CUT_LINE = /\n\[diff cut at \d+ bytes]\n$/;

/** Whether the text of diff.patch (null when there is none) is a diff that was cut. */
export function diffWasCut(diff: string | null): boolean {
  return diff !== null && CUT_LINE.test(diff);
}
