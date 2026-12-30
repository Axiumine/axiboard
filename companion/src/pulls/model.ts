// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git tab's Pull Requests view: its rules are @axiboard/shared/pulls-list-model and pulls-detail-model, shared with
// the terminal interface. Here is what only the phone has: its theme.

import { paint } from '@/app-theme/active';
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

/** A label's colour as GitHub gives it (six hex digits), or a grey. */
export function labelColor(color: string): string {
  const hex = labelHex(color);
  return hex ? paint(hex) : '#8a8aa0';
}
