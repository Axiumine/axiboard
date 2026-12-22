// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The changed files of a branch as the reviewers are told them: one line each, its status and its path, at the head of
// diff.patch and in the prompt of a cut diff; and which of them are listed there without their content.
import { isLockFile, isSecretPath, pathsOf } from '../../common/factory/escalation';
import type { FileChange } from './git-ops';

interface ChangeList {
  /** One line a change. */
  lines: string[];
  /** The paths whose content diff.patch leaves out. */
  without: string[];
  /** What diff.patch starts with. */
  head: string;
}

/** A path as one line holds it: quoted when a control character in it would break the list. */
const shown = (path: string): string => (/\p{Cc}/u.test(path) ? JSON.stringify(path) : path);

/** `M src/a.ts`, or `R old -> new` for a rename or a copy. */
function changeLine({ status, path, from }: FileChange): string {
  return from === undefined ? `${status} ${shown(path)}` : `${status} ${shown(from)} -> ${shown(path)}`;
}

/**
 * Why a change is listed without its content, or undefined: a secret never reaches the reviewers, whichever side of a
 * rename names it; a lock file is long, and its place in the diff is better given to code (a file renamed into or out of
 * a lock file keeps its content).
 */
function withheld(change: FileChange, lockFiles: boolean): string | undefined {
  if (pathsOf(change).some(isSecretPath)) return 'no content: secret file, do not open it';
  return lockFiles && pathsOf(change).every(isLockFile) ? 'no content: lock file' : undefined;
}

/** The changes of a branch listed for the reviewers; `lockFiles` leaves the content of lock files out too. */
function listChanges(changes: readonly FileChange[], lockFiles: boolean): ChangeList {
  const listed = changes.map((change) => ({ change, why: withheld(change, lockFiles) }));
  const out = listed.filter((one) => one.why !== undefined);
  const lines = listed.map(({ change, why }) => (why === undefined ? changeLine(change) : `${changeLine(change)} (${why})`));
  const count = out.length === 0 ? [] : [`${out.length} ${out.length === 1 ? 'file' : 'files'} listed without content`];
  return {
    lines,
    without: out.flatMap((one) => pathsOf(one.change)),
    head: `${['Changed files:', ...lines, ...count].join('\n')}\n\n`,
  };
}

export { listChanges };
