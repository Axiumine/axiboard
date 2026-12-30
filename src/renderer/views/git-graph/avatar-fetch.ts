// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The read of an author's avatar, asked by the rows of the Git Graph and by its record panel.
import { gitGraphAvatarArrived } from './avatar';
import { pageDeps } from './page-deps';
import { gitGraphApi } from './state';
import type { GgApiResult, GgCtx, GgState } from './types';

/** Fetches an avatar URL at most once per email per tab session, then every
 * avatar of that email on screen redraws itself (GitGraphAvatar) — cheaper and
 * less disruptive than a full gitGraphPaint() for what's normally a handful
 * of small image loads trickling in after the row/detail markup is already
 * on screen. */
export function gitGraphQueueAvatarFetch({ project, state, body }: GgCtx, email: string, repoPath?: string | null): void {
  if (!email) return;
  const key = email.trim().toLowerCase();
  // A state made by hand may not have them yet.
  const held: Partial<Pick<GgState, 'avatarCache' | 'avatarPending'>> = state;
  held.avatarCache ??= new Map();
  held.avatarPending ??= new Set();
  if (state.avatarCache.has(key) || state.avatarPending.has(key)) return;
  const repo = (state.repositories || []).find((r) => r.path === (repoPath || state.selectedRepo));
  if (!repo) return;
  state.avatarPending.add(key);
  void gitGraphApi('getGitGraphAvatarUrl', project.id, repo.path, email).then((answer: GgApiResult | undefined) => {
    state.avatarPending.delete(key);
    const url = (answer?.ok && answer.url) || null;
    state.avatarCache.set(key, url);
    if (!body.isConnected || !pageDeps.gitGraphStillActive(project)) return;
    gitGraphAvatarArrived(email);
  });
}
