// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every worktree of a project's repositories, and the sessions that run in each.
import type { WorktreeListing, WorktreeRepository } from '@axiboard/shared/remote/dto-git';
import type { Folder, Session } from '@axiboard/shared/remote/dto';
import { liveFromStates } from '@axiboard/shared/session-rows';
import { sessionsByWorktree } from '@axiboard/shared/worktree-sessions';
import { useMemo } from 'react';
import { useLoaded, type Loaded } from '../../ui/hooks';
import type { Versions } from '../git/vcs';

export interface Worktrees {
  readonly listing: Loaded<WorktreeListing>;
  readonly running: ReadonlyMap<string, readonly Session[]>;
}

/** Sessions start, work and end: what runs where is read again. */
const SESSION_EVENTS = ['session-detected', 'session-forked', 'process-exited', 'cli-busy-state', 'projects-changed'] as const;

function useRunning(repositories: readonly WorktreeRepository[]): ReadonlyMap<string, readonly Session[]> {
  const sessions = useLoaded(
    'worktree-sessions',
    async (link) => {
      const [folders, states] = await Promise.all([link.request('get-projects', false), link.request('get-session-states')]);
      return { sessions: (folders as Folder[]).flatMap((folder) => folder.sessions), live: liveFromStates(states as unknown[]) };
    },
    SESSION_EVENTS,
  );
  return useMemo(() => sessionsByWorktree(repositories, sessions.data?.sessions ?? [], sessions.data?.live ?? {}), [repositories, sessions.data]);
}

export function useWorktrees(versions: Versions): Worktrees {
  const { id, ready } = versions;
  const listing = useLoaded(
    `worktrees:${id}:${ready}`,
    async (link) => {
      if (!ready) return new Promise<WorktreeListing>(() => {});
      const answer = (await link.request('get-project-worktrees', id)) as WorktreeListing & { error?: string };
      if (answer.error) throw new Error(answer.error);
      return answer;
    },
    ['projects-changed'],
  );
  const repositories = listing.data?.repositories;
  const known = useMemo(() => repositories ?? [], [repositories]);
  return { listing, running: useRunning(known) };
}
