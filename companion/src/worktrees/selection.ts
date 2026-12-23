// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Removing several worktrees at once, as the desktop's Worktrees tab does: which can be ticked and which are, and
// the removal, one at a time and with the protections of a single removal. A worktree with changes or a lock goes
// only when turned on so, and one that fails does not stop the others.

import { create } from 'zustand';

import { plural, worktreeLabel, type RemoveResult, type Worktree, type WorktreeRepository } from './model';

export type PickedRow = { repo: WorktreeRepository; wt: Worktree };

export type Ticks = { unlock: boolean; force: boolean; deleteBranch: boolean };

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

export function togglePicked(picked: readonly string[], path: string): string[] {
  return picked.includes(path) ? picked.filter((p) => p !== path) : [...picked, path];
}

/** The main checkout, the project folder and a bare repository are never removed from here. */
export function pickable(wt: Worktree): boolean {
  return !wt.isMain && !wt.projectFolder && !wt.bare;
}

/** The ticked worktrees that are still there, of every repository, shown or not. */
export function pickedRows(repositories: WorktreeRepository[] | undefined, picked: readonly string[] | null): PickedRow[] {
  if (!picked) return [];
  return (repositories || []).flatMap((repo) => (repo.worktrees || [])
    .filter((wt) => picked.includes(wt.path) && pickable(wt))
    .map((wt) => ({ repo, wt })));
}

/** Why a worktree stays with these ticks, or '' when it can be tried. */
export function keptFor(wt: Worktree, ticks: Ticks): string {
  if (wt.locked && !ticks.unlock) return 'locked';
  if (wt.dirty && !ticks.force) return 'uncommitted changes';
  return '';
}

const lockNote = (reason: string | undefined) => (reason ? `locked: ${reason}` : 'locked');

/** What the confirmation says of a worktree beside its name. */
export function pickedNotes(wt: Worktree, running: number): string {
  return [
    wt.dirty ? 'uncommitted changes' : '',
    wt.locked ? lockNote(wt.lockReason) : '',
    wt.exists ? '' : 'folder missing',
    running ? `${running} running` : '',
    wt.attached ? 'attached to the project' : '',
  ].filter(Boolean).join(' · ');
}

type Removal = { removed: boolean; clean: boolean; line: string };

export type Remove = (path: string, opts: Ticks) => Promise<RemoveResult>;

/** Remove one, forcing and unlocking only what the list showed as changed or locked: what became so since is refused. */
async function removeOne({ repo, wt }: PickedRow, ticks: Ticks, remove: Remove): Promise<Removal> {
  const name = `${repo.name} · ${worktreeLabel(wt)}`;
  const stays = (why: string): Removal => ({ removed: false, clean: false, line: `${name}: kept, ${why}` });
  const kept = keptFor(wt, ticks);
  if (kept) return stays(kept);
  const done = await remove(wt.path, { unlock: !!wt.locked && ticks.unlock, force: !!wt.dirty && ticks.force, deleteBranch: !!wt.branch && ticks.deleteBranch });
  if (!done.ok) return stays([done.error || 'failed', done.output].filter(Boolean).join('\n'));
  if (done.branchError) return { removed: true, clean: false, line: `${name}: removed, but the branch stays: ${done.branchError.split('\n')[0]}` };
  return { removed: true, clean: true, line: `${name}: removed${done.branchDeleted ? ' with its branch' : ''}` };
}

export type ManyOutcome = { kind: 'ok' | 'error'; text: string; output: string };

/** Remove every row in turn; what happened to each is a line of the output. */
export async function removeMany(rows: PickedRow[], ticks: Ticks, remove: Remove, onItem: (row: PickedRow) => void): Promise<ManyOutcome> {
  const done: Removal[] = [];
  for (const row of rows) {
    onItem(row);
    done.push(await removeOne(row, ticks, remove));
  }
  return {
    kind: done.every((d) => d.clean) ? 'ok' : 'error',
    text: `Removed ${done.filter((d) => d.removed).length} of ${plural(rows.length, 'worktree')}`,
    output: done.map((d) => d.line).join('\n'),
  };
}
