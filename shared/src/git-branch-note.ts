// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line over all that a branch has more than its main branch: what it is compared with.
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.
import { branchBaseText } from './agents-quality-checks';

interface BranchRead {
  /** The commit the branch started from, and the main branch that says so. */
  readonly base: { readonly ref: string; readonly commit: string };
  /** How many files are listed. */
  readonly count: number;
}

/** `read`: null while there is none, with why in `error`; `left`: how many more files there are than those listed. */
function branchNote(read: BranchRead | null, error: string, left: number): string {
  if (!read) return error || 'Reading the branch…';
  const { ref } = read.base;
  const commit = read.base.commit.slice(0, 8);
  if (!read.count) return `This branch has nothing more than ${ref} (${commit}).`;
  const more = left ? ` ${left.toLocaleString('en-US')} more files are not listed.` : '';
  return branchBaseText({ ref, commit }) + more;
}

export { branchNote };
