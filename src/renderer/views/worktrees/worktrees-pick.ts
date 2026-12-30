// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ticking several worktrees in the Worktrees tab: which rows can be ticked and which are. And which folder of the
// project a worktree is.
import { createContext } from 'react';
import { wtListModel } from './worktrees-list';
import type { Worktree, WorktreeRepo, WorktreesProject, WorktreesState } from './worktrees-list';
import type { WtActionProject, WtFolder } from './worktrees-actions';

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

/**
 * The attached folder of the project that is this worktree (by git's path or
 * the path it was attached under); the project folder, as the Git tab lists it,
 * when the worktree is that.
 */
export function wtFolderFor(project: WtActionProject, wt: Worktree): WtFolder | null {
  const attached = (project.folders || []).find((f) => f.path === wt.path || (!!wt.attachedPath && f.path === wt.attachedPath)) || null;
  if (attached || !wt.projectFolder) return attached;
  return typeof project.root === 'string' && project.root ? { path: project.root } : { path: wt.path };
}
