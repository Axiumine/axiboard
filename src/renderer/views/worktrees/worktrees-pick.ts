// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ticking several worktrees in the Worktrees tab: which rows can be ticked and which are.
import { createContext } from 'react';
import { wtListModel } from './worktrees-list';
import type { Worktree, WorktreeRepo, WorktreesProject, WorktreesState } from './worktrees-list';

/** The tab's state with its selection: the worktrees ticked, by path; null when rows are not being picked. */
export interface WtPickState extends WorktreesState {
  picked?: ReadonlySet<string> | null;
}

export interface WtPickedRow {
  repo: WorktreeRepo;
  wt: Worktree;
}

/** The main checkout, the project folder and a bare repository are never removed from here. */
export function wtPickable(wt: Worktree): boolean {
  return !wt.isMain && !wt.projectFolder && !wt.bare;
}

/** The ticked worktrees that are still there, of every repository, shown or not. */
export function wtPickedRows(state: WtPickState): WtPickedRow[] {
  const picked = state.picked;
  if (!picked) return [];
  return (state.repositories || []).flatMap((repo) => (repo.worktrees || []).filter((wt) => picked.has(wt.path) && wtPickable(wt)).map((wt) => ({ repo, wt })));
}

export function wtTogglePicked(state: WtPickState, path: string): void {
  const picked = new Set(state.picked);
  if (!picked.delete(path)) picked.add(path);
  state.picked = picked;
}

/** Tick every row the list shows: the filtered ones of the open repositories. */
export function wtPickShown(project: WorktreesProject, state: WtPickState): void {
  const model = wtListModel(project, state);
  const shown = model.kind === 'groups' ? model.groups.filter((group) => !group.closed).flatMap((group) => group.rows) : [];
  state.picked = new Set([
    ...(state.picked || []),
    ...shown
      .map((row) => row.wt)
      .filter(wtPickable)
      .map((wt) => wt.path),
  ]);
}

/** The rows ticked to remove together, while the tab is picking them; null otherwise. */
export interface WtPicking {
  picked: ReadonlySet<string>;
  toggle(path: string): void;
}

export const WtPickingContext = createContext<WtPicking | null>(null);
