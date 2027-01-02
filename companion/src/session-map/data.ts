// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the session map is drawn from: the lists the app already has, and what the computer adds (get-session-map).
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useShown } from '@/layout/shown';
import { useSessionMemory } from '@/processes/session-memory';
import type { Project } from '@/projects/model';
import { act, useProjectTree } from '@/projects/queries';
import { useTrackTags } from '@/projects/track-tags';
import { useSessionPullRequests } from '@/session-extras/pull-requests';
import { shownState, sessionTitle, type Session } from '@/sessions/model';
import { projectOf } from '@/sessions/view';
import { request, useCapability, useConnection } from '@/store/connection';
import { factsFromLists, missingStarters, type MapLists } from '@axiboard/shared/session-map/from-lists';
import type { MapFacts } from '@axiboard/shared/session-map/tree';
import type { SessionMapAnswer } from '@axiboard/shared/session-map/types';
import type { RowState } from '@axiboard/shared/session-state-word';

export const SESSION_MAP_MS = 15000;
/** The most ids the computer takes in one question. */
const MOST_IDS = 5000;

const WORD: Readonly<Record<ReturnType<typeof shownState>, RowState>> = { attention: 'attention', busy: 'working', subagent: 'working', awaiting: 'awaiting', unread: 'ready', running: 'idle', idle: 'stopped' };

function useSessions() {
  const online = useConnection((s) => s.status.state === 'online');
  const folders = useQuery({ queryKey: ['projects'], queryFn: () => request('get-projects', [false]), enabled: online });
  const sessions = useMemo<Session[]>(() => (folders.data ?? []).flatMap((folder) => folder.sessions), [folders.data]);
  return { sessions, isRead: !!folders.data };
}

/** The computer's part, read as the screen opens, after a change (sessions/refresh.ts) and every so often while in sight. */
function useAnswer(sessions: readonly Session[]) {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('get-session-map');
  const shown = useShown();
  const ids = useMemo(
    () =>
      sessions
        .map((one) => one.sessionId)
        .sort()
        .slice(0, MOST_IDS),
    [sessions],
  );
  const query = useQuery({
    queryKey: ['session-map', ids],
    // The starters in no list are known from the sessions, and from what the computer last said they continue.
    queryFn: async () => {
      const first = await act<SessionMapAnswer>('get-session-map', [ids, missingStarters(sessions)]);
      const more = missingStarters(sessions, first.from).slice(0, MOST_IDS);
      return more.length > missingStarters(sessions).length ? act<SessionMapAnswer>('get-session-map', [ids, more]) : first;
    },
    enabled: online && supported && ids.length > 0,
    refetchInterval: shown ? SESSION_MAP_MS : false,
    refetchOnMount: 'always',
    placeholderData: keepPreviousData,
    meta: { quiet: true },
  });
  return { answer: query.data ?? null, error: query.error?.message ?? null };
}

function useLists(sessions: readonly Session[], projects: readonly Project[]): MapLists<Session> {
  const live = useConnection((s) => s.live);
  const notices = useConnection((s) => s.notices);
  const memory = useSessionMemory();
  const tracks = useTrackTags();
  const pulls = useSessionPullRequests().bySession;
  const schedules = new Map(projects.flatMap((project) => (project.schedules ?? []).map(({ id, name }) => [id, name] as const)));
  return {
    sessions,
    titleOf: sessionTitle,
    stateOf: (session) => WORD[shownState(session.sessionId, live[session.sessionId], notices)],
    projectOf: (session) => projectOf(session, projects as Project[]) ?? null,
    trackOf: (session) => tracks.get(session.trackId ?? '')?.name ?? null,
    scheduleName: (id) => schedules.get(id) ?? null,
    memoryOf: (id) => memory.get(id) ?? null,
    contextOf: (id) => live[id]?.context?.tokens ?? null,
    pullRequestOf: (id) => pulls[id]?.[0]?.number ?? null,
  };
}

export type MapData = {
  facts: MapFacts;
  sessions: ReadonlyMap<string, Session>;
  projects: readonly Project[];
  /** The lists are not there yet. */
  loading: boolean;
  /** Why the computer's part cannot be read; what was last read stays. */
  error: string | null;
  online: boolean;
};

export function useMapData(): MapData {
  const online = useConnection((s) => s.status.state === 'online');
  const tree = useProjectTree();
  const projects = useMemo(() => tree.data?.projects ?? [], [tree.data]);
  const { sessions, isRead } = useSessions();
  const { answer, error } = useAnswer(sessions);
  const lists = useLists(sessions, projects);
  const facts = factsFromLists(lists, answer);
  return {
    facts,
    sessions: new Map(sessions.map((one) => [one.sessionId, one])),
    projects,
    loading: online && (!isRead || tree.isLoading),
    error,
    online,
  };
}
