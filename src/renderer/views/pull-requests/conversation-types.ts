// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Conversation tab of an open pull request is given: the pull request,
// its timeline and threads, the view's state, and what the page and the view give.
import type { PrEditorProps } from './pr-editor';

export type IconFn = (size?: number) => string;

export type PrDeps = {
  /** PICONS: SVG strings by name. */
  icons: Record<string, IconFn | undefined>;
  /** prSafeHtml: GitHub's HTML through DOMPurify (or the plain fallback). */
  safeHtml: (html: string | null | undefined, fallbackText: string | null | undefined) => string;
  /** gitDiffLines: the HTML of a hunk's lines; without it the hunk shows as text. */
  diffLinesHtml?: ((text: string, filename: string) => string) | undefined;
  /** prRelative: "3 days ago"; '' when the date is not one. */
  relative: (iso: string | null | undefined, now: Date) => string;
};

// --- What the view does on a click, when it is live ---

/** The handlers of the live view; none of them when the components are only rendered to markup. */
export type PrdLive = {
  /** A tab was clicked. */
  tab?(key: string): void;
  /** Review changes. */
  review?(): void;
  /** Retry, in the Conversation tab's error line. */
  retry?(): void;
  /** The "…" of a message. */
  more?(message: PrMessage, anchor: HTMLElement): void;
  /** "Show it", on a hidden comment. */
  showHidden?(id: string): void;
  /** The ☺︎ of a message. */
  reactAdd?(message: PrMessage, anchor: HTMLElement): void;
  /** A reaction chip. */
  react?(message: PrMessage, content: string): void;
  /** A resolved thread's head. */
  threadToggle?(thread: PrThread): void;
  /** Reply… */
  threadReply?(thread: PrThread): void;
  /** Resolve, Unresolve, Update with…: true once GitHub did it. */
  change?(params: Record<string, unknown>, opts?: { tabs?: PrdTab[] }): Promise<boolean>;
  /** Load more. */
  timelineMore?(): void;
  /** The gear of a sidebar section. */
  sideEdit?(side: string, anchor: HTMLElement): void;
  /** What the editor of `key` (of `message`, for an edit) is given besides its markup: drafts, preview, actions. */
  editor?(opts: { key: string; message?: PrMessage }): Partial<PrEditorProps>;
};

export type PrLabel = { id?: string; name: string; color?: string | null; description?: string | null };

export type PrReaction = { content: string; count: number; mine?: boolean };

export type PrMessage = {
  kind?: string;
  id?: string | null | undefined;
  url?: string;
  author?: string | null;
  avatar?: string | null;
  association?: string | null;
  body?: string | null | undefined;
  bodyHtml?: string | null;
  state?: string | null | undefined;
  createdAt?: string | null;
  submittedAt?: string | null;
  editedAt?: string | null;
  minimized?: string | null;
  can?: { update?: boolean; delete?: boolean; minimize?: boolean; react?: boolean } | undefined;
  reactions?: PrReaction[] | null;
};

export type PrThread = {
  id: string;
  path: string;
  line?: number | null;
  resolved?: boolean;
  outdated?: boolean;
  resolvedBy?: string | null;
  reviewId?: string | null;
  diffHunk?: string | null;
  can: { resolve?: boolean; unresolve?: boolean; reply?: boolean };
  comments: PrMessage[];
};

export type PrEvent = {
  type: string;
  actor?: string | null;
  from?: string | null;
  to?: string | null;
  commit?: string | null;
  subject?: string | null;
  message?: string | null;
  label?: PrLabel | null;
  createdAt?: string | null;
};

export type PrCommit = { kind?: string; author: string; headline: string; short: string; createdAt?: string | null; checks?: string | null };

export type PrListItem = {
  number: number;
  state?: string | undefined;
  isDraft?: boolean;
  author?: string;
  base?: string;
  comments?: number | null;
  commitCount?: number | null;
  changedFiles?: number | null;
  checks?: string | null;
  reviewDecision?: string | null;
  mergeable?: string | null;
  mergeStateStatus?: string | null;
  viewerCanUpdateBranch?: boolean;
  viewerCanClose?: boolean;
  viewerCanReopen?: boolean;
};

export type PrReviewer = { kind?: string; login: string; name?: string; avatar?: string | null; state?: string };
export type PrPerson = { login: string; avatar?: string | null };

export type PrHead = {
  id?: string;
  headOid?: string;
  author?: string;
  state?: string | undefined;
  comments?: number;
  commitCount?: number;
  checks?: string | null;
  reviewDecision?: string | null;
  mergeable?: string | null;
  mergeStateStatus?: string | null;
  can?: { update?: boolean; assign?: boolean; label?: boolean; updateBranch?: boolean; close?: boolean; reopen?: boolean };
  reviewers?: PrReviewer[];
  assignees?: PrPerson[];
  labels?: PrLabel[];
} & PrMessage;

/** A message, a review, an event or a commit: told apart by `kind`. */
export type PrTimelineItem = PrMessage & Partial<Omit<PrEvent, 'createdAt'>> & { headline?: string; short?: string; checks?: string | null };

/** A tab of an open pull request that reads data of its own. */
export type PrdTab = 'conversation' | 'commits' | 'checks' | 'viewed';

export type PrConversation = {
  loading?: boolean;
  loadingMore?: boolean;
  error?: string;
  pr?: PrHead;
  items?: PrTimelineItem[];
  threads?: PrThread[];
  hasNextPage?: boolean;
};

/** The parts of a pull request's view state (prdState) the builders read. */
export type PrDetailState = {
  tab?: string;
  conversation?: { pr?: { comments?: number; commitCount?: number } } | null;
  commits?: { list?: unknown; totalCount?: number } | null;
  checks?: { list?: unknown[]; rollup?: string | null } | null;
  openThreads: Set<string>;
  shownHidden: Set<string>;
  editors: Set<string>;
};

export type PrDrafts = Map<string, string>;

export type PrdMessageProps = {
  message: PrMessage;
  prAuthor?: string | undefined;
  now?: Date;
  editing?: boolean;
  draft?: string | null | undefined;
  shownHidden?: boolean;
  compact?: boolean;
};

export type PrdThreadProps = {
  thread: PrThread;
  prAuthor?: string | undefined;
  now?: Date;
  d: Pick<PrDetailState, 'openThreads' | 'shownHidden' | 'editors'>;
  drafts: PrDrafts;
};
