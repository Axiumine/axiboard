// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the Worktrees list: each repository, then its worktrees, filtered and sorted.
import type { Worktree, WorktreeListing, WorktreeRepository } from '@axiboard/shared/remote/dto-git';
import { relativeTime } from '@axiboard/shared/session-rows';
import { plural, rowPath, shortPath, visibleRepositories, worktreeBadges, worktreeLabel, worktreesOf, worktreeTime, type Running, type WorktreeFilter } from '@axiboard/shared/worktree-list';
import type { ListRow } from '../../ui/list';

export type Row = { readonly kind: 'repo'; readonly key: string; readonly repo: WorktreeRepository; readonly count: number; readonly collapsed: boolean } | { readonly kind: 'worktree'; readonly key: string; readonly repo: WorktreeRepository; readonly wt: Worktree };

export interface View {
  readonly query: string;
  readonly filter: WorktreeFilter;
  readonly running: Running;
}

export function worktreeRows(listing: WorktreeListing, { query, filter, running }: View): Row[] {
  const { sortOrder, collapsedGroups } = listing.settings;
  const groups = visibleRepositories(listing.repositories, { query, order: sortOrder, filter, running });
  return groups.flatMap(({ repo, worktrees }): Row[] => {
    const collapsed = collapsedGroups.includes(repo.id) && !query && filter === 'all';
    const head: Row = { kind: 'repo', key: repo.id, repo, count: worktreesOf(repo).length, collapsed };
    return collapsed ? [head] : [head, ...worktrees.map((wt): Row => ({ kind: 'worktree', key: `${repo.id}\n${wt.path}`, repo, wt }))];
  });
}

function whenText(time: ReturnType<typeof worktreeTime>): string {
  if (!time) return '';
  return `${time.created ? 'created ' : ''}${relativeTime(new Date(time.time).toISOString())}`;
}

/** "↑1 ↓2 · changes · 2 running · 3 days ago". */
export function stateText(wt: Worktree, running: number, order: WorktreeListing['settings']['sortOrder']): string {
  const sync = [wt.ahead ? `↑${wt.ahead}` : '', wt.behind ? `↓${wt.behind}` : ''].join(' ').trim();
  return [sync, wt.dirty ? 'uncommitted changes' : '', running ? `${running} running` : '', whenText(worktreeTime(wt, order))].filter(Boolean).join(' · ');
}

function repoRow(row: Extract<Row, { kind: 'repo' }>, homeDir: string): ListRow {
  const { repo } = row;
  const detail = repo.error ?? `${shortPath(repo.mainPath, homeDir)} · ${plural(row.count, 'worktree')}`;
  return { title: repo.name, detail, mark: row.collapsed ? '▸' : '▾', tone: repo.error ? 'danger' : 'accent' };
}

export interface Drawn {
  readonly listing: WorktreeListing;
  readonly running: Running;
  /** The paths ticked to remove together; null while none is picked. */
  readonly ticked: ReadonlySet<string>;
}

const dirtyMark = (wt: Worktree): string => (wt.dirty ? '●' : '○');

function toneOf(wt: Worktree): ListRow['tone'] {
  if (!wt.exists) return 'danger';
  return wt.dirty ? 'warning' : 'muted';
}

export function listRowOf(row: Row, { listing, running, ticked }: Drawn): ListRow {
  if (row.kind === 'repo') return repoRow(row, listing.homeDir);
  const { wt, repo } = row;
  const badges = worktreeBadges(wt)
    .map((badge) => `[${badge.label}]`)
    .join(' ');
  const state = stateText(wt, (running.get(wt.path) ?? []).length, listing.settings.sortOrder);
  return {
    title: [worktreeLabel(wt), badges].filter(Boolean).join(' '),
    detail: [rowPath(wt, repo, listing.homeDir), state].filter(Boolean).join(' · '),
    mark: ticked.has(wt.path) ? '[x]' : dirtyMark(wt),
    tone: toneOf(wt),
    indent: 2,
  };
}
