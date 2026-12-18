// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A diff that git-ops.ts cut ends with a line that says so. The approver is told, and a job whose diff was cut never merges alone:
// the reviewers did not read all of it.

const CUT_LINE = /\n\[diff cut at \d+ bytes\]\n$/;

/** Whether the text of diff.patch (null when there is none) is a diff that was cut. */
export function diffWasCut(diff: string | null): boolean {
  return diff !== null && CUT_LINE.test(diff);
}
