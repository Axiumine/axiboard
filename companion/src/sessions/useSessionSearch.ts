// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useState, type Dispatch, type SetStateAction } from 'react';

import { PLAIN_SEARCH, type TextSearch } from '@axiboard/shared/list-search';
import { request, useConnection } from '@/store/connection';
import { errorIn, findInMessages, idsIn, searchKey, useAsked } from './asked';
import type { Session } from './model';
import { matchesWithTitles } from './search-stop';

/**
 * A session search, as the Sessions and Projects tabs share it: the query,
 * the matching session ids (the computer's full-text search over what was
 * said, plus every session whose title matches), and what was left out of
 * this search with its X. A new query starts with nothing left out.
 * `how` holds the buttons of the field: with `titlesOnly` what was said is not read.
 */
export function useSessionSearch(scope: string, sessions: Session[], shared?: [string, Dispatch<SetStateAction<string>>], how: TextSearch & { titlesOnly?: boolean } = PLAIN_SEARCH) {
  const online = useConnection((s) => s.status.state === 'online');
  const own = useState('');
  const [query, setQuery] = shared ?? own;
  const { asked, error } = useAsked(query, how, 300);
  const search = asked.query;
  const searching = search.length > 1;
  const ids = useMemo(() => sessions.map((s) => s.sessionId), [sessions]);
  const hits = useQuery({
    queryKey: ['search', scope, ...searchKey(asked), ids.length],
    queryFn: () => findInMessages(asked, () => request('search-session-ids', [search, ids])),
    enabled: online && searching && !how.titlesOnly && ids.length > 0,
  });
  const said = how.titlesOnly ? undefined : hits.data;
  const matchIds = useMemo(() => (searching ? matchesWithTitles(idsIn(said), sessions, asked.matches) : null), [searching, said, sessions, asked]);

  const { current, leaveOut, restore, queryChanged } = useLeftOut(search);
  // Typing another query, or clearing it, ends the search that things were left out of.
  const changeQuery = useCallback(
    (text: string) => {
      setQuery(text);
      queryChanged(text);
    },
    [setQuery, queryChanged],
  );

  return {
    query,
    setQuery: changeQuery,
    search,
    /** Why the text in the field is not what was searched. */
    error: error ?? errorIn(said),
    matches: asked.matches,
    searching,
    matchIds,
    excludedSessions: current.sessions,
    excludedProjects: current.projects,
    leftOut: current.sessions.size + current.projects.size,
    leaveOut,
    restore,
  };
}

/** What was left out of the search for `search` with its X. It belongs to that query: another one sees none. */
export function useLeftOut(search: string, shared?: [Excluded, Dispatch<SetStateAction<Excluded>>]) {
  const own = useState<Excluded>(NONE);
  const [left, setLeft] = shared ?? own;
  const current = left.query === search ? left : NONE;
  const leaveOut = useCallback(
    ({ sessionId, projectId }: { sessionId?: string; projectId?: string }) => {
      setLeft((prev) => {
        const base = prev.query === search ? prev : { ...NONE, query: search };
        return {
          query: search,
          sessions: sessionId ? new Set(base.sessions).add(sessionId) : base.sessions,
          projects: projectId ? new Set(base.projects).add(projectId) : base.projects,
        };
      });
    },
    [search, setLeft],
  );
  const restore = useCallback(() => setLeft(NONE), [setLeft]);
  const queryChanged = useCallback(
    (text: string) => {
      setLeft((prev) => (prev.query === null || prev.query === text.trim() ? prev : NONE));
    },
    [setLeft],
  );
  return { current, leaveOut, restore, queryChanged };
}

export type Excluded = { query: string | null; sessions: Set<string>; projects: Set<string> };
export const NONE: Excluded = { query: null, sessions: new Set(), projects: new Set() };
