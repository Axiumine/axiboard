// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Removing worktrees: which can go, what each removal takes with it, several at once (one at a time and with the
// protections of a single removal; one that fails does not stop the others), the merged ones, and pruning.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import type { Branches, MergedList, MergedWorktree, RemoveResult, Worktree, WorktreeRepository } from './remote/dto-git';
import { plural, rowPath, worktreeLabel, worktreesOf, type Running } from './worktree-list';

/** Whether Remove can go ahead: a locked one must be unlocked, a dirty one must lose its changes. */
function removeReady(wt: Pick<Worktree, 'locked' | 'dirty'>, { unlock, force }: { unlock: boolean; force: boolean }): boolean {
  return (!wt.locked || unlock) && (!wt.dirty || force);
}

type PickedRow = { repo: WorktreeRepository; wt: Worktree };

type Ticks = { unlock: boolean; force: boolean; deleteBranch: boolean };

function toggleTick(picked: readonly string[], path: string): string[] {
  return picked.includes(path) ? picked.filter((p) => p !== path) : [...picked, path];
}

/** The main checkout, the project folder and a bare repository are never removed from here. */
function pickable(wt: Worktree): boolean {
  return !wt.isMain && !wt.projectFolder && !wt.bare;
}

/** The ticked worktrees that are still there, of every repository, shown or not. */
function pickedRows(repositories: readonly WorktreeRepository[] | undefined, picked: readonly string[] | null): PickedRow[] {
  if (!picked) return [];
  return (repositories || []).flatMap((repo) =>
    worktreesOf(repo)
      .filter((wt) => picked.includes(wt.path) && pickable(wt))
      .map((wt) => ({ repo, wt })),
  );
}

/** Why a worktree stays with these ticks, or '' when it can be tried. */
function keptFor(wt: Worktree, ticks: Ticks): string {
  if (wt.locked && !ticks.unlock) return 'locked';
  if (wt.dirty && !ticks.force) return 'uncommitted changes';
  return '';
}

const lockNote = (reason: string | undefined): string => (reason ? `locked: ${reason}` : 'locked');

/** What the confirmation says of a worktree beside its name. */
function pickedNotes(wt: Worktree, running: number): string {
  const notes = [wt.dirty ? 'uncommitted changes' : '', wt.locked ? lockNote(wt.lockReason) : '', wt.exists ? '' : 'folder missing', running ? `${running} running` : '', wt.attached ? 'attached to the project' : ''];
  return notes.filter(Boolean).join(' · ');
}

type Removal = { removed: boolean; clean: boolean; line: string };

type Remove = (path: string, opts: Ticks) => Promise<RemoveResult>;

/** What the answer of one removal says of the worktree `name`. */
function removalOf(name: string, done: RemoveResult): Removal {
  if (!done.ok) return { removed: false, clean: false, line: `${name}: kept, ${[done.error || 'failed', done.output].filter(Boolean).join('\n')}` };
  if (done.branchError) return { removed: true, clean: false, line: `${name}: removed, but the branch stays: ${done.branchError.split('\n')[0]}` };
  return { removed: true, clean: true, line: `${name}: removed${done.branchDeleted ? ' with its branch' : ''}` };
}

/** Remove one, forcing and unlocking only what the list showed as changed or locked: what became so since is refused. */
async function removeOne({ repo, wt }: PickedRow, ticks: Ticks, remove: Remove): Promise<Removal> {
  const name = `${repo.name} · ${worktreeLabel(wt)}`;
  const kept = keptFor(wt, ticks);
  if (kept) return { removed: false, clean: false, line: `${name}: kept, ${kept}` };
  const done = await remove(wt.path, { unlock: wt.locked ? ticks.unlock : false, force: !!wt.dirty && ticks.force, deleteBranch: !!wt.branch && ticks.deleteBranch });
  return removalOf(name, done);
}

type ManyOutcome = { kind: 'ok' | 'error'; text: string; output: string };

type Many = { ticks: Ticks; remove: Remove; onItem: (row: PickedRow) => void };

/** Remove every row in turn; what happened to each is a line of the output. */
async function removeMany(rows: readonly PickedRow[], { ticks, remove, onItem }: Many): Promise<ManyOutcome> {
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

type MergedChoice = MergedWorktree & { notes: string; ticked: boolean };

type MergedContext = { repo: Pick<WorktreeRepository, 'mainPath'>; homeDir: string; running: Running };

/**
 * The merged worktrees as choices. One that cannot go is not offered, with the reason. One with running sessions, or
 * with no commits of its own yet (just made), can go but is not ticked for you.
 */
function mergedChoices(result: Pick<MergedList, 'worktrees'>, { repo, homeDir, running }: MergedContext): MergedChoice[] {
  return result.worktrees.map((item) => {
    const count = (running.get(item.path) || []).length;
    const notes = [rowPath(item, repo, homeDir), item.reason, item.fresh ? 'no commits of its own yet' : '', count ? `${count} running` : ''].filter(Boolean).join(' · ');
    return { ...item, notes, ticked: item.eligible && !count && !item.fresh };
  });
}

/** Branches to measure "merged" against: the local ones, then the remote ones, with `base` first if it is neither. */
function baseChoices(branches: Branches | null, base: string): string[] {
  const names = [...(branches?.local || []), ...(branches?.remote || [])].map((b) => b.name);
  return base && !names.includes(base) ? [base, ...names] : names;
}

/** "Pruned 2 worktree records, detached 1 folder". */
function prunedText(result: { pruned: number; detached: number }): string {
  const parts = [`Pruned ${plural(result.pruned, 'worktree record')}`];
  if (result.detached) parts.push(`detached ${plural(result.detached, 'folder')}`);
  return parts.join(', ');
}

export type { PickedRow, Ticks, Remove, ManyOutcome, MergedChoice };

export { removeReady, toggleTick, pickable, pickedRows, keptFor, pickedNotes, removeMany, mergedChoices, baseChoices, prunedText };
