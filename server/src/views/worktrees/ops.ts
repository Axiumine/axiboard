// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Worktrees view does: attach and detach, lock and unlock, move, repair and prune. What loses something asks
// first, and each says what happened in the words of the phone app.
import { isRecord } from '@axiboard/shared/is-record';
import type { PrunePreview, Worktree, WorktreeRepository } from '@axiboard/shared/remote/dto-git';
import { textOf } from '@axiboard/shared/text-of';
import { plural, shortPath, worktreeLabel } from '@axiboard/shared/worktree-list';
import { prunedText } from '@axiboard/shared/worktree-remove';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';

/** What every worktree channel says beside its own answer. */
export interface Answer {
  readonly ok: boolean;
  readonly error: string;
  readonly output: string;
}

/** The line over the list: what is being done, and what happened. */
export interface Status {
  readonly kind: 'busy' | 'ok' | 'error';
  readonly text: string;
  readonly output?: string;
  /** Every line of the output is shown, as each says what became of something; else only the last ones. */
  readonly whole?: boolean;
}

export interface Ops {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly id: string;
  readonly homeDir: string;
  readonly say: (status: Status | null) => void;
  readonly reload: () => void;
}

const textIn = (value: Readonly<Record<string, unknown>>, key: string): string => {
  const text = value[key];
  return typeof text === 'string' ? text : '';
};

export function answerOf(value: unknown): Answer {
  if (!isRecord(value)) return { ok: false, error: 'No answer from the computer.', output: '' };
  return { ok: value['ok'] === true, error: textIn(value, 'error'), output: textIn(value, 'output') };
}

/** A call's answer, with a refusal or a lost connection as `error`, and what a command printed. */
export async function ask<T>(call: () => Promise<T>): Promise<Answer & { readonly value: T | undefined }> {
  try {
    const value = await call();
    return { ...answerOf(value), value };
  } catch (error) {
    return { ok: false, error: messageOf(error), output: '', value: undefined };
  }
}

/** Runs one call, says what happened and reads the worktrees again. Answers what it gave, or undefined when it failed. */
export async function run<T>(ops: Ops, busy: string, done: { call: () => Promise<T>; ok: string | ((value: T) => string) }): Promise<T | undefined> {
  ops.say({ kind: 'busy', text: busy });
  const result = await ask(done.call);
  if (!result.ok || result.value === undefined) {
    ops.say({ kind: 'error', text: result.error || 'That did not work.', output: result.output });
    ops.reload();
    return undefined;
  }
  ops.say({ kind: 'ok', text: typeof done.ok === 'function' ? done.ok(result.value) : done.ok, output: result.output });
  ops.reload();
  return result.value;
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
  const reason = await ops.dialogs.prompt({ title: `Lock ${worktreeLabel(wt)}`, label: 'Why (optional), such as: on the USB drive. A locked worktree is not pruned, moved or removed until unlocked', verb: 'lock' });
  if (reason === null) return;
  await run(ops, `Locking ${worktreeLabel(wt)}…`, { call: () => ops.link.request('worktree-lock', ops.id, wt.path, reason.trim()), ok: `Locked ${worktreeLabel(wt)}` });
}

export async function move(ops: Ops, wt: Worktree): Promise<void> {
  if (wt.locked) {
    ops.dialogs.notice('Unlock it first: a locked worktree is not moved.', 'error');
    return;
  }
  const target = (await ops.dialogs.prompt({ title: `Move ${worktreeLabel(wt)}`, label: 'New folder', verb: 'move', initial: wt.path }))?.trim();
  if (!target) return;
  if (target === wt.path) {
    ops.dialogs.notice('Choose a different folder.', 'error');
    return;
  }
  await run(ops, `Moving ${worktreeLabel(wt)}…`, { call: () => ops.link.request('worktree-move', ops.id, wt.path, target), ok: (result) => `Moved ${worktreeLabel(wt)} to ${shortPath(result.path || target, ops.homeDir)}` });
}

export const repair = (ops: Ops, repo: WorktreeRepository, paths: string[]): Promise<unknown> =>
  run(ops, `Repairing ${paths.length ? worktreeLabel({ path: textOf(paths[0]) }) : repo.name}…`, { call: () => ops.link.request('worktree-repair', ops.id, repo.mainPath, paths), ok: (result) => (answerOf(result).output ? 'Repaired' : 'Nothing to repair') });

/** Git finds again a worktree that was moved by hand. */
export async function repairMoved(ops: Ops, repo: WorktreeRepository): Promise<void> {
  const folder = (await ops.dialogs.prompt({ title: 'Repair a moved folder', label: `The full path of the folder a worktree of ${repo.name} was moved to`, verb: 'repair' }))?.trim();
  if (!folder) return;
  if (!folder.startsWith('/')) {
    ops.dialogs.notice(`Write the full path of the folder, as ${repo.mainPath}.`, 'error');
    return;
  }
  await repair(ops, repo, [folder]);
}

/** The records git still has of folders that are gone. */
function recordLines(preview: PrunePreview, homeDir: string): string {
  const records = preview.worktrees.map((item) => [`• ${shortPath(item.path, homeDir)}`, item.branch, item.reason].filter(Boolean).join(' · '));
  if (!records.length) return 'Git has nothing to prune.';
  const which = records.length === 1 ? 'this worktree' : 'these worktrees';
  return `Git still has a record of ${which}, but the folder is gone. Pruning drops the record; branches stay.\n\n${records.join('\n')}`;
}

/** The project's worktree folders that are gone from disk. */
function folderLines({ staleFolders }: PrunePreview, homeDir: string): string {
  if (!staleFolders.length) return '';
  const exist = staleFolders.length === 1 ? 'exists' : 'exist';
  return `\n${plural(staleFolders.length, 'project folder')} no longer ${exist}: ${staleFolders.map((folder) => shortPath(folder.path, homeDir)).join(', ')}`;
}

const pruneLines = (preview: PrunePreview, homeDir: string): string => `${recordLines(preview, homeDir)}${folderLines(preview, homeDir)}`;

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
  const asked = await ask(() => ops.link.request('worktree-prune-preview', ops.id, repo.mainPath));
  const preview = asked.value;
  if (!asked.ok || !preview) {
    ops.say({ kind: 'error', text: asked.error || 'Could not check what to prune.' });
    return;
  }
  if (!preview.worktrees.length && !preview.staleFolders.length) {
    ops.say({ kind: 'ok', text: `Nothing to prune in ${repo.name}` });
    return;
  }
  const detachStale = await howToPrune(ops, repo, preview);
  if (detachStale === null) return;
  await run(ops, `Pruning ${repo.name}…`, { call: () => ops.link.request('worktree-prune', ops.id, repo.mainPath, { detachStale }), ok: prunedText });
}
