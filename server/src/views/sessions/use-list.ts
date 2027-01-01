// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions list and the Session Overview are made from: the shared live store, the archived sessions when they
// may show, what was set aside, the pull requests and the changes to review.
import { launchIndex } from '@axiboard/shared/session-launches';
import type { Session } from '@axiboard/shared/remote/dto';
import { diffsFrom } from '@axiboard/shared/ide-diffs';
import { useMemo } from 'react';
import { useLoaded, useShell } from '../../ui/hooks';
import { useDead, withDead } from '../../ui/dead-sessions';
import { useLiveSessions } from '../../ui/live-sessions';
import { useNow } from '../attempt';
import type { ListFacts } from './list-model';

const once = (sessions: readonly Session[]): Session[] => [...new Map(sessions.map((session) => [session.sessionId, session])).values()];

/** Every session, the archived ones too when `archived`: they are asked for, or searched. */
function useSessions(archived: boolean) {
  const store = useLiveSessions();
  const all = useLoaded(`all-sessions:${archived}`, (link) => (archived ? link.request('get-projects', true) : Promise.resolve(null)), ['projects-changed']);
  const { link } = useShell();
  const dead = useDead(link);
  const folders = useMemo(() => (all.data ? withDead(all.data, dead) : store.folders), [all.data, dead, store.folders]);
  const sessions = useMemo(() => once(folders.flatMap((folder) => folder.sessions)), [folders]);
  return { store, folders, sessions };
}

/** What has been set aside, and the pull requests of the sessions; empty while unknown. */
function useExtras() {
  const later = useLoaded('sessions-later', (link) => (link.has('get-sessions-later') ? link.request('get-sessions-later') : Promise.resolve(null)), ['sessions-later-changed']);
  const pulls = useLoaded('session-pulls', (link) => (link.has('get-session-pull-requests') ? link.request('get-session-pull-requests') : Promise.resolve(null)), ['session-pull-requests-changed']);
  const diffs = useLoaded('diffs', async (link) => (link.has('list-pending-diffs') ? Object.values(diffsFrom(await link.request('list-pending-diffs'))) : []), ['mcp-open-diff', 'mcp-diff-resolved', 'mcp-close-tab', 'mcp-close-all-diffs']);
  return {
    later: later.data?.isOn ? later.data.bySession : {},
    laterOff: later.data?.isOn === false,
    pullRequests: pulls.data?.bySession ?? {},
    reviewing: new Set((diffs.data ?? []).map((diff) => diff.sessionId)),
    reload: () => {
      later.reload();
      pulls.reload();
    },
  };
}

export function useList(archived: boolean) {
  const { store, folders, sessions } = useSessions(archived);
  const extras = useExtras();
  const now = useNow();
  const facts: ListFacts = {
    projects: store.projects.map(({ id, name, root }) => ({ id, name, root })),
    live: store.live,
    notices: store.notices,
    launches: useMemo(() => launchIndex(folders), [folders]),
    later: extras.later,
    laterOff: extras.laterOff,
    pullRequests: extras.pullRequests,
    reviewing: extras.reviewing,
  };
  const reload = (): void => {
    store.reload();
    extras.reload();
  };
  return { facts, sessions, now, reload, projects: store.projects, loading: store.loading, error: store.error };
}
