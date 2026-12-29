// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Removing several worktrees at once: which are ticked and what the removal under way is doing. The removal itself is
// shared/src/worktree-remove.ts.

import { create } from 'zustand';

import { removeMany as sharedRemoveMany, type ManyOutcome, type PickedRow, type Remove, type Ticks } from '@axiboard/shared/worktree-remove';

export { keptFor, pickable, pickedNotes, pickedRows, toggleTick as togglePicked, type ManyOutcome, type PickedRow, type Remove, type Ticks } from '@axiboard/shared/worktree-remove';

/** The worktrees ticked in each project's tab, by path; null while rows are not being picked. */
export const useWorktreePicks = create<{ byProject: Record<string, readonly string[] | null> }>(() => ({ byProject: {} }));

/** What the removal under way in a project is doing: it outlives the screen that started it. */
export const useWorktreeRemovals = create<{ byProject: Record<string, string | null> }>(() => ({ byProject: {} }));

export function setRemoving(projectId: string, progress: string | null) {
  useWorktreeRemovals.setState((state) => ({ byProject: { ...state.byProject, [projectId]: progress } }));
}

export function setPicked(projectId: string, picked: readonly string[] | null) {
  useWorktreePicks.setState((state) => ({ byProject: { ...state.byProject, [projectId]: picked } }));
}

export function usePicked(projectId: string): readonly string[] | null {
  return useWorktreePicks((s) => s.byProject[projectId] ?? null);
}

/** Remove every row in turn; what happened to each is a line of the output. */
export function removeMany(rows: PickedRow[], ticks: Ticks, remove: Remove, onItem: (row: PickedRow) => void): Promise<ManyOutcome> {
  return sharedRemoveMany(rows, { ticks, remove, onItem });
}
