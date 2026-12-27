// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees view draws Mercurial's shares too (the project's id scoped to Mercurial, shared/src/vcs-id.ts):
// what it calls the version control and its branches, and what it does not offer there.
import { splitVcsId } from '../../../../shared/src/vcs-id';
import { WT_FILTERS, WT_SORT_ORDERS } from './worktrees-list';

export const wtIsHg = (projectId: string | null | undefined): boolean => splitVcsId(projectId).vcs === 'hg';
export const wtToolName = (projectId: string | null | undefined): string => (wtIsHg(projectId) ? 'Mercurial' : 'Git');
/** A share is on a bookmark, as a worktree is on a branch. */
export const wtBranchWord = (projectId: string | null | undefined): string => (wtIsHg(projectId) ? 'bookmark' : 'branch');

// Mercurial has no locks, and knows no upstream to count unpushed commits against.
const NOT_FOR_HG = new Set(['unpushed', 'locked']);

export const wtFiltersFor = (projectId: string): typeof WT_FILTERS => (wtIsHg(projectId) ? WT_FILTERS.filter(([key]) => !NOT_FOR_HG.has(key)) : WT_FILTERS);

export const wtSortsFor = (projectId: string): typeof WT_SORT_ORDERS => (wtIsHg(projectId) ? WT_SORT_ORDERS.map(([key, label]) => [key, key === 'default' ? 'Repository order' : label] as const) : WT_SORT_ORDERS);

/** The words of the New worktree dialog. Mercurial has no remote branches to check out. */
export function wtCreateWords(hg: boolean): { modes: [string, string][]; name: string; pick: string; tab: string } {
  if (hg) {
    return {
      modes: [
        ['new', 'New bookmark'],
        ['existing', 'Existing bookmark'],
        ['detached', 'Detached'],
      ],
      name: 'Bookmark name',
      pick: 'Bookmark',
      tab: 'Mercurial',
    };
  }
  const modes: [string, string][] = [
    ['new', 'New branch'],
    ['existing', 'Existing branch'],
    ['remote', 'Remote branch'],
    ['detached', 'Detached'],
  ];
  return { modes, name: 'Branch name', pick: 'Branch', tab: 'Git' };
}
