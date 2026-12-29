// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Worktrees view does: attach and detach, lock and unlock, move, repair and prune. What loses something asks
// first, and each says what happened in the words of the phone app.
import type { PrunePreview, PruneResult, Worktree, WorktreeRepository } from '@axiboard/shared/remote/dto-git';
import { plural, shortPath, worktreeLabel } from '@axiboard/shared/worktree-list';
import { prunedText } from '@axiboard/shared/worktree-remove';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';

export interface Answer {
  ok?: boolean;
  error?: string;
  output?: string;
}

/** The line over the list: what is being done, and what happened. */
export interface Status {
  readonly kind: 'busy' | 'ok' | 'error';
  readonly text: string;
  readonly output?: string;
}

export interface Ops {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly id: string;
  readonly homeDir: string;
  readonly say: (status: Status | null) => void;
  readonly reload: () => void;
}

/** A call whose refusal, or lost connection, comes back as { error }, with what a command printed. */
export async function ask<T extends Answer>(call: () => Promise<unknown>): Promise<T> {
  try {
    return ((await call()) ?? { error: 'No answer from the computer.' }) as T;
  } catch (error) {
    return { error: messageOf(error) } as T;
  }
}

/** Runs one call, says what happened and reads the worktrees again. Answers the result, or null when it failed. */
export async function run<T extends Answer>(ops: Ops, busy: string, done: { call: () => Promise<unknown>; ok: string | ((result: T) => string) }): Promise<T | null> {
  ops.say({ kind: 'busy', text: busy });
  const result = await ask<T>(done.call);
  if (!result.ok) {
    ops.say({ kind: 'error', text: result.error || 'That did not work.', output: result.output ?? '' });
    ops.reload();
    return null;
  }
  ops.say({ kind: 'ok', text: typeof done.ok === 'function' ? done.ok(result) : done.ok, output: result.output ?? '' });
  ops.reload();
  return result;
}

export const attach = (ops: Ops, wt: Worktree): Promise<unknown> => run(ops, `Attaching ${worktreeLabel(wt)}…`, { call: () => ops.link.request('worktree-attach', ops.id, wt.path), ok: `Attached ${worktreeLabel(wt)} to the project` });

export async function detach(ops: Ops, repo: WorktreeRepository, wt: Worktree): Promise<void> {
  // The repository was found through this folder: once detached it may leave the list.
  const leaves = wt.isMain && !repo.nested;
  if (leaves && !(await ops.dialogs.confirm({ title: `Detach ${repo.name} from the project?`, text: 'The folder and its worktrees stay on disk. They stop showing here unless another attached folder holds the repository.', yes: 'Detach' }))) return;
  await run(ops, `Detaching ${worktreeLabel(wt)}…`, { call: () => ops.link.request('worktree-detach', ops.id, wt.path), ok: `Detached ${worktreeLabel(wt)}; the folder stays` });
}

export async function lock(ops: Ops, wt: Worktree): Promise<void> {
  if (wt.locked) {
    await run(ops, `Unlocking ${worktreeLabel(wt)}…`, { call: () => ops.link.request('worktree-unlock', ops.id, wt.path), ok: `Unlocked ${worktreeLabel(wt)}` });
    return;
  }
  const reason = await ops.dialogs.prompt({ title: `Lock ${worktreeLabel(wt)}`, label: 'Why (optional): a locked worktree is not pruned, moved or removed until unlocked' });
  if (reason === null) return;
  await run(ops, `Locking ${worktreeLabel(wt)}…`, { call: () => ops.link.request('worktree-lock', ops.id, wt.path, reason.trim()), ok: `Locked ${worktreeLabel(wt)}` });
}

export async function move(ops: Ops, wt: Worktree): Promise<void> {
  if (wt.locked) {
    ops.dialogs.notice('Unlock it first: a locked worktree is not moved.', 'error');
    return;
  }
  const target = (await ops.dialogs.prompt({ title: `Move ${worktreeLabel(wt)}`, label: 'New folder', initial: wt.path }))?.trim();
  if (!target) return;
  if (target === wt.path) {
    ops.dialogs.notice('Choose a different folder.', 'error');
    return;
  }
  await run<Answer & { path?: string }>(ops, `Moving ${worktreeLabel(wt)}…`, { call: () => ops.link.request('worktree-move', ops.id, wt.path, target), ok: (result) => `Moved ${worktreeLabel(wt)} to ${shortPath(result.path || target, ops.homeDir)}` });
}

export const repair = (ops: Ops, repo: WorktreeRepository, paths: string[]): Promise<unknown> =>
  run<Answer>(ops, `Repairing ${paths.length ? worktreeLabel({ path: paths[0] as string }) : repo.name}…`, { call: () => ops.link.request('worktree-repair', ops.id, repo.mainPath, paths), ok: (result) => (result.output ? 'Repaired' : 'Nothing to repair') });

/** Git finds again a worktree that was moved by hand. */
export async function repairMoved(ops: Ops, repo: WorktreeRepository): Promise<void> {
  const folder = (await ops.dialogs.prompt({ title: 'Repair a moved folder', label: `The full path of the folder a worktree of ${repo.name} was moved to` }))?.trim();
  if (!folder) return;
  if (!folder.startsWith('/')) {
    ops.dialogs.notice(`Write the full path of the folder, as ${repo.mainPath}.`, 'error');
    return;
  }
  await repair(ops, repo, [folder]);
}

const pruneLines = (preview: PrunePreview, homeDir: string): string => {
  const records = preview.worktrees.map((item) => `• ${shortPath(item.path, homeDir)}${item.branch ? ` · ${item.branch}` : ''}${item.reason ? ` · ${item.reason}` : ''}`);
  const stale = preview.staleFolders;
  const message = records.length ? `Git still has a record of ${records.length === 1 ? 'this worktree' : 'these worktrees'}, but the folder is gone. Pruning drops the record; branches stay.\n\n${records.join('\n')}` : 'Git has nothing to prune.';
  const folders = stale.length ? `\n${plural(stale.length, 'project folder')} no longer ${stale.length === 1 ? 'exists' : 'exist'}: ${stale.map((folder) => shortPath(folder.path, homeDir)).join(', ')}` : '';
  return `${message}${folders}`;
};

/** What to prune with: null when the user leaves it. */
async function howToPrune(ops: Ops, repo: WorktreeRepository, preview: PrunePreview): Promise<boolean | null> {
  const stale = preview.staleFolders.length;
  const choices = [...(stale ? [{ id: 'detach', title: `Prune and detach ${stale === 1 ? 'it' : 'them'}` }] : []), { id: 'prune', title: stale ? 'Only prune' : 'Prune' }, { id: 'cancel', title: 'Cancel' }];
  ops.say({ kind: 'ok', text: `Prune ${repo.name}?`, output: pruneLines(preview, ops.homeDir) });
  const chosen = await ops.dialogs.pick({ title: `Prune ${repo.name}?`, choices, initial: 'cancel' });
  ops.say(null);
  return chosen === null || chosen === 'cancel' ? null : chosen === 'detach';
}

export async function prune(ops: Ops, repo: WorktreeRepository): Promise<void> {
  ops.say({ kind: 'busy', text: `Checking what to prune in ${repo.name}…` });
  const preview = await ask<PrunePreview & Answer>(() => ops.link.request('worktree-prune-preview', ops.id, repo.mainPath));
  if (!preview.ok) {
    ops.say({ kind: 'error', text: preview.error || 'Could not check what to prune.' });
    return;
  }
  if (!preview.worktrees.length && !preview.staleFolders.length) {
    ops.say({ kind: 'ok', text: `Nothing to prune in ${repo.name}` });
    return;
  }
  const detachStale = await howToPrune(ops, repo, preview);
  if (detachStale === null) return;
  await run<PruneResult>(ops, `Pruning ${repo.name}…`, { call: () => ops.link.request('worktree-prune', ops.id, repo.mainPath, { detachStale }), ok: prunedText });
}
