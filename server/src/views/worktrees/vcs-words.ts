// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees view draws Mercurial's shares too: what it calls them there, as the desktop does.
import { splitVcsId } from '@axiboard/shared/vcs-id';

/** Whether the calls of the view carry Mercurial's id of the project. */
export const isHg = (id: string): boolean => splitVcsId(id).vcs === 'hg';

export interface VcsWords {
  readonly tool: string;
  /** A share is on a bookmark, as a worktree is on a branch. */
  readonly branch: string;
  readonly branches: string;
}

export const vcsWords = (hg: boolean): VcsWords => (hg ? { tool: 'Mercurial', branch: 'bookmark', branches: 'bookmarks' } : { tool: 'git', branch: 'branch', branches: 'branches' });
