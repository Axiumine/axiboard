// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comments on the lines of a diff, on their way to a session (src/main/checks/comments-draft.ts).

import type { DiffCommentSession, DiffCommentsRequest } from '../../../shared/src/diff-comments';
import type { ChecksFailure } from '../../../shared/src/remote/dto-agents-checks';

/** A running session the comments can go to. */
export type { DiffCommentSession };

/** The message; `isAdded` when it went after text that was in the prompt already. */
export interface DiffCommentsDraft {
  ok: true;
  text: string;
  isAdded: boolean;
}

/** What Axiboard put in the prompt of a session and nobody sent; `canDrop`: the prompt holds nothing else. */
export interface PromptWaiting {
  text: string;
  canDrop: boolean;
}

export interface DiffCommentsApi {
  /** The running sessions of a project, the best for a repository first. */
  getDiffCommentSessions(projectId: string, repo: string): Promise<DiffCommentSession[] | ChecksFailure>;
  /** As a draft: typed in the session's terminal with no Enter, or given back for its Chat, the clipboard or to be read. */
  draftDiffComments(sessionId: string | null, how: 'type' | 'draft' | 'copy', request: DiffCommentsRequest): Promise<DiffCommentsDraft | ChecksFailure>;
  /**
   * Before a Chat types a message. `waiting`: text in the prompt that `seen` is not, and nothing else changes; null once
   * the message has its turn, `drop` having taken that text out first (src/main/app/prompt-claim.ts).
   */
  claimPrompt(sessionId: string, seen: string | null, drop: boolean): Promise<{ waiting: PromptWaiting | null }>;
}
