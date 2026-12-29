// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Removing several ticked worktrees at once, one at a time with the protections of a single removal.
import type { WorktreeRepository } from '@axiboard/shared/remote/dto-git';
import type { Session } from '@axiboard/shared/remote/dto';
import { plural, worktreeLabel } from '@axiboard/shared/worktree-list';
import { pickedNotes, pickedRows, removeMany, type Ticks } from '@axiboard/shared/worktree-remove';
import { ask, type Ops } from './ops';

/** What the removal is allowed to do: a worktree with changes or a lock goes only when turned on so. */
async function ticksFor(ops: Ops, title: string, notes: string): Promise<Ticks | null> {
  const choices = [
    { id: 'safe', title: 'Remove the clean, unlocked ones', detail: 'their branches stay' },
    { id: 'branches', title: 'Remove them with their branches', detail: 'clean, unlocked ones' },
    { id: 'all', title: 'Remove them all, discarding changes and locks', detail: 'their branches stay' },
  ];
  ops.say({ kind: 'ok', text: title, output: notes });
  const chosen = await ops.dialogs.pick({ title, choices });
  ops.say(null);
  if (chosen === null) return null;
  return { unlock: chosen === 'all', force: chosen === 'all', deleteBranch: chosen === 'branches' };
}

export async function removeTicked(ops: Ops, from: { repositories: readonly WorktreeRepository[]; picked: readonly string[]; running: ReadonlyMap<string, readonly Session[]> }): Promise<boolean> {
  const rows = pickedRows(from.repositories, from.picked);
  if (!rows.length) return false;
  const notes = rows.map(({ repo, wt }) => `• ${repo.name} · ${worktreeLabel(wt)} ${pickedNotes(wt, (from.running.get(wt.path) ?? []).length)}`.trimEnd()).join('\n');
  const ticks = await ticksFor(ops, `Remove ${plural(rows.length, 'worktree')}?`, notes);
  if (!ticks) return false;
  const outcome = await removeMany(rows, {
    ticks,
    remove: async (path, how) => {
      const done = await ask(() => ops.link.request('worktree-remove', ops.id, path, how));
      return done.value ?? { ok: false, error: done.error };
    },
    onItem: ({ wt }) => ops.say({ kind: 'busy', text: `Removing ${worktreeLabel(wt)}…` }),
  });
  ops.say({ kind: outcome.kind, text: outcome.text, output: outcome.output });
  ops.reload();
  return true;
}
