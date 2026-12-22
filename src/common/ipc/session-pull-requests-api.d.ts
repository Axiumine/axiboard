// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { SessionPullRequest } from '../../../shared/src/session-next-step';

/** What the windows ask of the main process about the pull requests of the sessions (src/main/app/session-pull-requests-wiring.ts). */
export interface SessionPullRequestsApi {
  /** Those of every session that has some, by its id. */
  getSessionPullRequests(): Promise<{ bySession: Record<string, SessionPullRequest[]> } | { error: string }>;
  /** Links a session to the pull request at an address, once GitHub knows it. */
  linkPullRequest(sessionId: string, address: string): Promise<{ ok: true } | { error: string }>;
  unlinkPullRequest(sessionId: string, url: string): Promise<{ ok: true } | { error: string }>;
  onSessionPullRequestsChanged(callback: () => void): () => void;
}
