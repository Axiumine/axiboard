// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What another place asks the History to open once it is loaded: a commit (a row of the Overview, a file's Timeline) or the
// Uncommitted Changes of a repository (a worktree). As in the other views (wanted.ts), one that was not opened in a while
// is dropped: the user has moved on, and must not be taken there at the next visit.
import { WANTED_MS } from '../git-workspace/wanted';
import type { GgState } from './types';

type Asked = Pick<GgState, 'pendingFocusHash' | 'pendingFocusRepo' | 'focusTries' | 'onFocusMissed' | 'pendingUncommittedRepo'>;

const askedAt = new WeakMap<GgState, number>();

/** Ask the History of a project, by its state, to open it when it shows, in place of what was asked for before. */
export function gitGraphAsk(state: GgState, asked: Asked): void {
  delete state.pendingFocusHash;
  delete state.pendingUncommittedRepo;
  delete state.onFocusMissed;
  Object.assign(state, asked);
  askedAt.set(state, Date.now());
}

/** The History comes on screen: what was asked of it long ago is not wanted any more. */
export function gitGraphDropOldAsk(state: GgState): void {
  const at = askedAt.get(state);
  if (at === undefined || Date.now() - at < WANTED_MS) return;
  askedAt.delete(state);
  state.pendingFocusHash = null;
  state.pendingUncommittedRepo = null;
}
