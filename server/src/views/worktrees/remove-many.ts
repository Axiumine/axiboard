// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Removing several ticked worktrees at once, one at a time with the protections of a single removal.
import type { WorktreeRepository } from '@axiboard/shared/remote/dto-git';
import type { Session } from '@axiboard/shared/remote/dto';
import { plural, worktreeLabel } from '@axiboard/shared/worktree-list';
import { pickedNotes, pickedRows, removeMany, type PickedRow, type Ticks } from '@axiboard/shared/worktree-remove';
import { isHg, vcsWords, type VcsWords } from '@axiboard/shared/worktree-vcs';
import { confirmBulk } from './bulk';
import { ask, type Ops } from './ops';

/** What the removal is allowed to do: a worktree with changes or a lock goes only when turned on so. */
async function ticksFor(ops: Ops, title: string): Promise<Ticks | null> {
  const { branches } = vcsWords(isHg(ops.id));
  // It starts on the choice that removes nothing.
  const choices = [
    { id: 'none', title: 'Keep them' },
    { id: 'safe', title: 'Remove the clean, unlocked ones', detail: `their ${branches} stay` },
    { id: 'branches', title: `Remove them with their ${branches}`, detail: 'clean, unlocked ones' },
    { id: 'all', title: 'Remove them all, discarding changes and locks', detail: `their ${branches} stay` },
  ];
  const chosen = await ops.dialogs.pick({ title, choices });
  if (chosen === null || chosen === 'none') return null;
  return { unlock: chosen === 'all', force: chosen === 'all', deleteBranch: chosen === 'branches' };
}

export interface Ticked {
  readonly repositories: readonly WorktreeRepository[];
  readonly picked: readonly string[];
  readonly running: ReadonlyMap<string, readonly Session[]>;
  readonly preRemoveCmd: string;
}

function namesOf(rows: readonly PickedRow[], running: Ticked['running']): string[] {
  return rows.map(({ repo, wt }) => {
    const notes = pickedNotes(wt, (running.get(wt.path) ?? []).length);
    const name = `${repo.name} · ${worktreeLabel(wt)}`;
    return notes ? `${name} (${notes})` : name;
  });
}

const branchNote = (ticks: Ticks, { branches }: VcsWords): string => (ticks.deleteBranch ? `Their ${branches} are deleted too.` : `Their ${branches} stay.`);

const forcedNotes = (ticks: Ticks, { tool }: VcsWords): string[] => (ticks.force ? [`Uncommitted changes are lost: ${tool} cannot bring them back.`] : []);

async function agreed(ops: Ops, rows: readonly PickedRow[], from: Ticked): Promise<Ticks | null> {
  const ticks = await ticksFor(ops, `Remove ${plural(rows.length, 'worktree')}?`);
  if (!ticks) return null;
  const words = vcsWords(isHg(ops.id));
  const notes = [branchNote(ticks, words), ...forcedNotes(ticks, words)];
  const sure = await confirmBulk(ops, 'worktree', { names: namesOf(rows, from.running), notes, preRemoveCmd: from.preRemoveCmd });
  return sure ? ticks : null;
}

export async function removeTicked(ops: Ops, from: Ticked): Promise<boolean> {
  const rows = pickedRows(from.repositories, from.picked);
  if (!rows.length) return false;
  const ticks = await agreed(ops, rows, from);
  if (!ticks) return false;
  const outcome = await removeMany(rows, {
    ticks,
    remove: async (path, how) => {
      const done = await ask(() => ops.link.request('worktree-remove', ops.id, path, how));
      return done.value ?? { ok: false, error: done.error };
    },
    onItem: ({ wt }) => ops.say({ kind: 'busy', text: `Removing ${worktreeLabel(wt)}…` }),
  });
  ops.say({ kind: outcome.kind, text: outcome.text, output: outcome.output, whole: true });
  ops.reload();
  return true;
}
