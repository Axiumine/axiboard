// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a worktree, or a repository, offers: the sessions running there, a new one, its changes, attach and detach,
// lock, move, repair, remove.
import type { Worktree, WorktreeRepository } from '@axiboard/shared/remote/dto-git';
import type { Session } from '@axiboard/shared/remote/dto';
import { sessionTitle } from '@axiboard/shared/session-rows';
import { canShowChanges } from '@axiboard/shared/worktree-changes';
import { sessionActivity } from '@axiboard/shared/worktree-sessions';
import { vcsWords } from '@axiboard/shared/worktree-vcs';

export type RowActions = 'new-session' | 'tasks' | 'changes' | 'impact' | 'copy' | 'git' | 'history' | 'attach' | 'detach' | 'lock' | 'move' | 'repair' | 'remove' | 'create' | 'merged' | 'prune' | 'repair-all' | 'repair-moved' | 'env' | `session:${string}`;

export interface Entry {
  readonly id: RowActions;
  readonly title: string;
  readonly detail?: string;
}

/** What the engine can do, for the entries that need it. */
export interface Can {
  readonly changes: boolean;
  /** Node Knowledge is there to say what a branch reaches. */
  readonly impact: boolean;
  /** Mercurial's shares: no locks, and no records to prune or repair. */
  readonly hg: boolean;
}

const entry = (id: RowActions, title: string, detail?: string): Entry => (detail === undefined ? { id, title } : { id, title, detail });

const openEntries = (running: readonly Session[]): Entry[] => running.map((session) => entry(`session:${session.sessionId}`, `Open “${sessionTitle(session)}”`, sessionActivity(undefined)));

function attachmentEntries(wt: Worktree): Entry[] {
  if (wt.attached) return [entry('detach', 'Detach from project', 'keeps the folder')];
  return wt.exists ? [entry('attach', 'Attach to project', 'listed with its folders, added to its new sessions')] : [];
}

/** What the branch changes against its base, in the code graph: of a worktree, and of Git's alone. */
function impactEntries(wt: Worktree, can: Can): Entry[] {
  if (!can.impact || can.hg || wt.isMain) return [];
  return [entry('impact', 'Impact in Node Knowledge', wt.attached ? 'the branch against its base' : 'attach it first')];
}

/** The desktop's task button of a worktree. */
const taskEntries = (wt: Worktree): Entry[] => (wt.exists ? [entry('tasks', 'Tasks', 'of its .vscode/tasks.json')] : []);

const folderEntries = (wt: Worktree, can: Can): Entry[] => [entry('git', 'Show its changes'), entry('history', 'Show in History'), ...impactEntries(wt, can), ...attachmentEntries(wt), ...taskEntries(wt)];

/** What only a worktree that is not the main one offers; a Mercurial share is only moved and removed. */
function ownEntries(wt: Worktree, hg: boolean): Entry[] {
  if (wt.isMain) return [];
  const why = wt.lockReason ? `Locked: ${wt.lockReason}` : undefined;
  const lock = wt.locked ? entry('lock', 'Unlock', why) : entry('lock', 'Lock…', 'not pruned, moved or removed until unlocked');
  const moveNote = wt.locked ? 'unlock it first' : undefined;
  const move = wt.exists ? [entry('move', 'Move…', moveNote)] : [];
  const removal = entry('remove', wt.exists ? 'Remove…' : 'Remove record…');
  return hg ? [...move, removal] : [lock, ...move, entry('repair', 'Repair', 'reconnect it with its repository'), removal];
}

export function worktreeEntries(wt: Worktree, running: readonly Session[], can: Can): Entry[] {
  const session = wt.exists ? [entry('new-session', 'New session…', 'Claude, Codex, OpenCode or a terminal here')] : [];
  const changes = can.changes && canShowChanges(wt) ? [entry('changes', 'Uncommitted and unpushed…', 'what removing it would lose')] : [];
  return [...openEntries(running), ...session, ...changes, entry('copy', 'Copy path'), ...folderEntries(wt, can), ...ownEntries(wt, can.hg)];
}

/** What keeps Git's records of a repository's worktrees in order; Mercurial has none. */
const UPKEEP: readonly Entry[] = [entry('prune', 'Prune…', 'drop the records of worktrees whose folder is gone'), entry('repair-all', 'Repair all'), entry('repair-moved', 'Repair a moved folder…')];

export function repositoryEntries(repo: WorktreeRepository, hg: boolean): Entry[] {
  const own = repo.error ? [] : [entry('create', 'New worktree…'), entry('merged', 'Remove merged…', `the worktrees whose ${vcsWords(hg).branch} is merged`), ...(hg ? [] : UPKEEP)];
  return [...own, entry('env', 'Environment files', "the local.sh of the project's folders"), entry('copy', 'Copy path')];
}
