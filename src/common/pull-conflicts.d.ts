// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the conflicts of a pull request (GitLab: merge request) are, as main reads them and the page draws them.

/** What the page asks for: the request, and the branch it goes into. */
export type ConflictsAsk = { forge: 'github' | 'gitlab'; remote: string | null | undefined; number: number; base: string };

/** One conflict of a file: the lines of each side, with the ones around them. */
export interface ConflictBlock {
  /** The line of the merged file where the conflict starts. */
  line: number;
  before: string[];
  /** The lines of the target branch. */
  ours: string[];
  /** The lines both started from, when the user's git writes them (merge.conflictStyle diff3 or zdiff3). */
  base: string[] | null;
  /** The lines of the branch of the request. */
  theirs: string[];
  after: string[];
}

export interface ConflictFile {
  path: string;
  /** What git says of the conflict, one line each. */
  messages: string[];
  blocks: ConflictBlock[];
  /** Why there is no block to show. */
  note?: 'binary' | 'too-large' | 'no-text';
  /** Not every block or line is here. */
  cut?: boolean;
}

export interface Conflicts {
  ok: true;
  files: ConflictFile[];
  /** How many conflicting files are not in `files`. */
  more: number;
}

export type ConflictsAnswer = Conflicts | { error: string; code?: string };
