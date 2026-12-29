// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Does what was chosen for a row of the Worktrees list.
import { toggleGroup } from '@axiboard/shared/worktree-list';
import type { WorktreeListing } from '@axiboard/shared/remote/dto-git';
import type { Session } from '@axiboard/shared/remote/dto';
import type { Navigation } from '../../ui/contract';
import { attempt } from '../git/failure';
import type { ListStore } from './list-state';
import type { Entry, RowActions } from './menu';
import { repositoryEntries, worktreeEntries } from './menu';
import { attach, detach, lock, move, prune, repair, repairMoved, run, type Ops } from './ops';
import type { Row } from './rows';
import { clis, startInWorktree } from './session';

export interface Acting {
  readonly ops: Ops;
  readonly projectId: string;
  readonly state: ListStore;
  readonly listing: WorktreeListing;
  readonly navigation: Navigation;
  readonly copy: (text: string) => void;
}

async function newSession({ ops, projectId, navigation }: Acting, path: string): Promise<void> {
  const choices = [...(await clis(ops.link)).map((cli) => ({ id: cli.id, title: cli.label, detail: 'a new session in this worktree' })), { id: 'terminal', title: 'Terminal', detail: 'a terminal in this worktree' }];
  const runtime = await ops.dialogs.pick({ title: 'New session', choices });
  if (!runtime) return;
  await attempt(ops.dialogs, 'Could not start the session', async () => {
    const sessionId = await startInWorktree(ops.link, { projectId, path }, runtime);
    navigation.open('terminal.live', { projectId, sessionId });
  });
}

/** Attached folders are what the Changes and History views show: a worktree that is not one has to be attached. */
function show(acting: Acting, row: Extract<Row, { kind: 'worktree' }>, view: 'git.changes' | 'git.graph'): void {
  const { ops, projectId, navigation } = acting;
  if (!row.wt.attached) {
    ops.dialogs.notice('Attach this worktree to the project to see it there.', 'error');
    return;
  }
  navigation.open(view, { projectId, folder: row.wt.attachedPath ?? row.wt.path });
}

type Handlers = Readonly<Record<string, () => unknown>>;

function worktreeHandlers(acting: Acting, row: Extract<Row, { kind: 'worktree' }>): Handlers {
  const { ops, state, copy } = acting;
  const { wt, repo } = row;
  return {
    'new-session': () => newSession(acting, wt.path),
    changes: () => state.set({ panel: { kind: 'changes', path: wt.path } }),
    copy: () => copy(wt.path),
    git: () => show(acting, row, 'git.changes'),
    history: () => show(acting, row, 'git.graph'),
    attach: () => attach(ops, wt),
    detach: () => detach(ops, repo, wt),
    lock: () => lock(ops, wt),
    move: () => move(ops, wt),
    repair: () => repair(ops, repo, [wt.path]),
    remove: () => state.set({ panel: { kind: 'remove', path: wt.path } }),
  };
}

function repoHandlers(acting: Acting, row: Extract<Row, { kind: 'repo' }>): Handlers {
  const { ops, state, copy, navigation, projectId } = acting;
  const { repo } = row;
  return {
    create: () => state.set({ panel: { kind: 'create', repo: repo.mainPath } }),
    merged: () => state.set({ panel: { kind: 'merged', repo: repo.mainPath } }),
    prune: () => prune(ops, repo),
    'repair-all': () => repair(ops, repo, []),
    'repair-moved': () => repairMoved(ops, repo),
    env: () => navigation.open('files.env', { projectId }),
    copy: () => copy(repo.mainPath),
  };
}

/** What the row offers: nothing for none. */
export function entriesOf(acting: Acting, row: Row | undefined, running: ReadonlyMap<string, readonly Session[]>): Entry[] {
  if (!row) return [];
  if (row.kind === 'repo') return repositoryEntries(row.repo);
  return worktreeEntries(row.wt, running.get(row.wt.path) ?? [], { changes: acting.ops.link.has('worktree-changes') });
}

/** Does `id` on the row; an entry the row does not offer does nothing. */
export async function perform(acting: Acting, row: Row, id: RowActions): Promise<void> {
  if (id.startsWith('session:')) {
    acting.navigation.open('terminal.live', { projectId: acting.projectId, sessionId: id.slice('session:'.length) });
    return;
  }
  const handlers = row.kind === 'repo' ? repoHandlers(acting, row) : worktreeHandlers(acting, row);
  await handlers[id]?.();
}

/** Collapses or opens a repository's group, kept in the project's worktree settings. */
export async function collapse(acting: Acting, repoId: string): Promise<void> {
  const collapsedGroups = toggleGroup(acting.listing.settings.collapsedGroups, repoId);
  await run(acting.ops, 'Saving…', { call: () => acting.ops.link.request('set-worktree-settings', acting.ops.id, { collapsedGroups }), ok: 'Saved' });
}
