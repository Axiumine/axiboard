// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a search and a replace of project-search.ts take and give.

import type { ReplaceGate } from './replace-gate';

/** What this module uses of the search helpers the window shares (shared/src/text-search.ts). */
export interface TextSearchApi {
  buildSearchRegExp(options: SearchOptions): RegExp;
  matchesInLine(regex: RegExp, line: string, limit?: number): Array<{ column: number; length: number; text: string }>;
  replacementFor(options: SearchOptions, matchText: string, replace: string, context?: { line: string; column: number } | null): string;
  expandReplacement(replace: string, m: RegExpExecArray): string;
  preserveCase(matched: string, replacement: string): string;
  globListMatcher(list: string): ((relPath: string) => boolean) | null;
}

/** The options of a search or a replace, as the window or a phone sends them. */
export interface SearchOptions {
  query: string;
  isRegex: boolean;
  matchCase: boolean;
  wholeWord: boolean;
  preserveCase: boolean;
  include: string;
  exclude: string;
  /** Also the files .gitignore ignores, outside the folders tools fill (search-ignored.ts). */
  includeIgnored: boolean;
  maxResults: number;
}

export interface SearchMatch {
  line: number;
  column: number;
  length: number;
  text: string;
  before: string;
  after: string;
}

export interface SearchFileResult {
  path: string;
  matches: SearchMatch[];
}

export interface SearchFailure {
  ok: false;
  error: string;
  cancelled?: true;
}

export interface SearchSuccess {
  ok: true;
  files: SearchFileResult[];
  matchCount: number;
  fileCount: number;
  limitHit: boolean;
  timedOut: boolean;
}

export interface ReplaceSuccess {
  ok: true;
  replaced: number;
  files: number;
  skipped: Array<{ path: string; reason: string }>;
  /** It stopped before the end, out of time: the files and matches above are what it changed. */
  timedOut?: true;
  /** It was ended while a write did not end, as one to a mount that does not answer: the last file may not have been written. */
  lastFileUnsure?: true;
}

export type SearchResult = SearchSuccess | SearchFailure;

export type ReplaceResult = ReplaceSuccess | SearchFailure;

/** What the window or a phone sends: the search options, and for a replace the replacement and the files (with the matches to change). */
export interface RawSearchOptions {
  query?: unknown;
  isRegex?: unknown;
  matchCase?: unknown;
  wholeWord?: unknown;
  preserveCase?: unknown;
  include?: unknown;
  exclude?: unknown;
  includeIgnored?: unknown;
  maxResults?: unknown;
  replace?: unknown;
  files?: unknown;
}

export interface ReplaceTarget {
  path?: unknown;
  matches?: unknown;
}

export interface ReplaceMatch {
  line?: unknown;
  column?: unknown;
  text?: unknown;
}

export interface ReplaceEdit {
  column: number;
  length: number;
  value: string;
}

/** What a search runs against a folder: the options, and when it must stop. */
export interface WorkerJob {
  type: 'search' | 'replace';
  root: string;
  options: RawSearchOptions;
  deadline?: number;
  /** For a replace: the memory it shares with this thread, so that it is not ended in the middle of a write. */
  gate?: ReplaceGate;
}
