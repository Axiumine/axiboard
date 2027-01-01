// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees view draws Mercurial's shares too (the project's id scoped to Mercurial, shared/src/vcs-id.ts):
// what it calls the version control and its branches, and what it does not offer there.
import { splitVcsId } from '../../../../shared/src/vcs-id';
import { WT_FILTERS, WT_SORT_ORDERS } from './worktrees-list';
import { HG_NO_FILTERS as NOT_FOR_HG } from '../../../../shared/src/worktree-vcs';

export const wtIsHg = (projectId: string | null | undefined): boolean => splitVcsId(projectId).vcs === 'hg';
export const wtToolName = (projectId: string | null | undefined): string => (wtIsHg(projectId) ? 'Mercurial' : 'Git');
/** A share is on a bookmark, as a worktree is on a branch. */
export const wtBranchWord = (projectId: string | null | undefined): string => (wtIsHg(projectId) ? 'bookmark' : 'branch');

export const wtFiltersFor = (projectId: string): typeof WT_FILTERS => (wtIsHg(projectId) ? WT_FILTERS.filter(([key]) => !NOT_FOR_HG.has(key)) : WT_FILTERS);

export const wtSortsFor = (projectId: string): typeof WT_SORT_ORDERS => (wtIsHg(projectId) ? WT_SORT_ORDERS.map(([key, label]) => [key, key === 'default' ? 'Repository order' : label] as const) : WT_SORT_ORDERS);

export { wtCreateWords } from '../../../../shared/src/worktree-vcs';
