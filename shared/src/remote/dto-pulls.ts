// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the search of a list of pull requests looks through, and which other open ones (GitLab: merge requests) change
// the same files as one of them.

/** A pull request's texts: its description, its comments and the paths of its files, never its code. */
export interface PullRequestTexts {
  number: number;
  updatedAt: string | null;
  body: string;
  comments: string[];
  files: string[];
  /** Some comments or files were beyond what was read. */
  truncated: boolean;
}

export type PullRequestTextsAnswer = { ok: true; items: PullRequestTexts[] } | { ok?: false; error: string; code?: string };

/** What the page of an open one asks for. */
export type OverlapAsk = { forge: 'github' | 'gitlab'; remote: string | null | undefined; number: number };

/** Another open one that shares files: `files` are only the shared ones. */
export interface Overlap {
  number: number;
  title: string;
  url: string;
  files: string[];
}

export interface Overlaps {
  ok: true;
  items: Overlap[];
  /** Some open pull requests or some files were not compared. */
  incomplete: boolean;
}

export type OverlapsAnswer = Overlaps | { ok?: false; error: string; code?: string };
