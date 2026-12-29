// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git tab's Pull Requests view: its rules are @axiboard/shared/pulls-list-model and pulls-detail-model, shared with
// the terminal interface. Here is what only the phone has: its theme and its file tree.

import { paint } from '@/app-theme/active';
import { treeRows, type TreeRow } from '@/git/model';
import type { FileView } from '@axiboard/shared/pulls-detail-model';
import { labelHex } from '@axiboard/shared/pulls-detail-model';
import type {
  PullRequestState,
  MergeMethod,
  PullRequestAction,
  PageState,
  PullRequest,
  PullRequestRepo,
  GitHubRemote,
  OpenListing,
  PageListing,
  PullRequestFile,
  FilesAnswer,
  ActionAnswer,
  TimelineCommit,
  TimelineEvent,
  TimelineItem,
  ReviewThread,
  PullRequestHead,
  ConversationAnswer,
  CommitsAnswer,
  CommitFilesAnswer,
  FileDiffAnswer,
  CheckBucket,
  ChecksAnswer,
  LogAnswer,
  ViewedAnswer,
  BranchesAnswer,
  CandidatesAnswer,
  MarkdownAnswer,
  EditAnswer,
  EditParams,
  PullRequestErrorCode as ErrorCode,
  PullRequestReaction as Reaction,
  PullRequestReactionContent as ReactionContent,
  PullRequestHideReason as HideReason,
  PullRequestMessageKind as MessageKind,
  PullRequestMessage as Message,
  PullRequestReviewer as Reviewer,
  PullRequestLabel as Label,
  PullRequestPerson as Person,
  PullRequestCommit as Commit,
  PullRequestCheck as Check,
  PullRequestReviewEvent as ReviewEvent,
} from '@axiboard/shared/remote/dto-review';

export * from '@axiboard/shared/pulls-detail-model';
export * from '@axiboard/shared/pulls-list-model';

// The answers moved to the shared remote contract; kept here under their old names.
export type {
  PullRequestState,
  MergeMethod,
  PullRequestAction,
  PageState,
  PullRequest,
  PullRequestRepo,
  GitHubRemote,
  OpenListing,
  PageListing,
  PullRequestFile,
  FilesAnswer,
  ActionAnswer,
  TimelineCommit,
  TimelineEvent,
  TimelineItem,
  ReviewThread,
  PullRequestHead,
  ConversationAnswer,
  CommitsAnswer,
  CommitFilesAnswer,
  FileDiffAnswer,
  CheckBucket,
  ChecksAnswer,
  LogAnswer,
  ViewedAnswer,
  BranchesAnswer,
  CandidatesAnswer,
  MarkdownAnswer,
  EditAnswer,
  EditParams,
  ErrorCode,
  Reaction,
  ReactionContent,
  HideReason,
  MessageKind,
  Message,
  Reviewer,
  Label,
  Person,
  Commit,
  Check,
  ReviewEvent,
};

/**
 * The files as rows: a tree as the Git tab draws one (folders first, a chain of
 * single folders on one row, a collapsed folder keeping only its own row), or
 * the list in GitHub's order.
 */
export function fileRows(files: readonly PullRequestFile[], view: FileView, collapsed: ReadonlySet<string> = new Set()): TreeRow<PullRequestFile>[] {
  if (view === 'tree') return treeRows([...files], { collapsed, compact: true });
  return files.map((file) => ({ kind: 'file', key: file.path, depth: 0, name: file.path.split('/').pop() || file.path, item: file }));
}

/** A label's colour as GitHub gives it (six hex digits), or a grey. */
export function labelColor(color: string): string {
  const hex = labelHex(color);
  return hex ? paint(hex) : '#8a8aa0';
}
