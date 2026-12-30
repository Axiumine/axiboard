// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the conflicts of a pull request (GitLab: merge request) are, as main reads them and the page draws them, and
// what the page sends back to resolve them.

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
  /** How it can be resolved by hand: conflict by conflict, or by taking one side's file. Absent when it cannot. */
  resolve?: 'blocks' | 'sides';
  /** The side that no longer has the file. */
  gone?: 'ours' | 'theirs';
  /** False when the file is not UTF-8: no text can be typed over its lines. */
  editable?: boolean;
}

/** The two commits that were merged. */
export interface ConflictCommits {
  base: string;
  head: string;
}

export interface Conflicts {
  ok: true;
  files: ConflictFile[];
  /** How many conflicting files are not in `files`. */
  more: number;
  commits: ConflictCommits;
}

export type ConflictsAnswer = Conflicts | { error: string; code?: string };

/** What one conflict becomes: the target's lines, the request's, both in that order, or a text typed by the user. */
export type BlockChoice = 'ours' | 'theirs' | 'both' | { text: string };

/** How one conflicting file is resolved. */
export type FileChoice = { path: string; side: 'ours' | 'theirs' } | { path: string; blocks: BlockChoice[] };

/** A resolution: the request, the commits whose conflicts were read, and a choice for every conflicting file. */
export type ResolveAsk = ConflictsAsk & { commits: ConflictCommits; files: FileChoice[] };

/** The commit that was pushed and the branch it went to, or why nothing was. */
export type ResolveAnswer = { ok: true; branch: string; commit: string } | { error: string; code?: string };
