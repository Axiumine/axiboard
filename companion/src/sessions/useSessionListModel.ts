// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions list and the Session Overview page share: the choices
// (the desktop's "Filter & view", kept per scope), the sessions read from the
// computer, the search, and the list built from them, which keeps its places
// until a re-sort. The list draws rows, the page draws cards.

import { useNavigation } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Alert } from 'react-native';

import { openSessionFromTabs, useOpenSession } from '@/projects/open-session';
import { useMinute } from '@/projects/queries';
import { request, useConnection } from '@/store/connection';
import type { GroupBy } from '@axiboard/shared/session-view-model';
import { useSearchPrefs } from './field-search';
import { useViewPrefs, type ViewPatch, type ViewPrefs, type ViewScope } from './list-prefs';
import type { Session } from './model';
import { useOverviewSearch } from './overview-search';
import { refreshSessionLists } from './refresh';
import { useShared } from './shared-search';
import { useListData } from './useListData';
import { appliedView, buildSessionList, projectOf, resortKey, samePlaces, type Places } from './view';

export interface ListPlace {
  /** The list stands under the one list's field, which has the search. */
  underField?: boolean;
  /** The groups it always has, whatever was chosen: By agent. */
  by?: GroupBy | undefined;
}

/** The choices of a list as its place has them, and how to change them. */
function useListPrefs(scope: ViewScope, { underField = false, by }: ListPlace): [ViewPrefs, (patch: ViewPatch) => void] {
  const saved = useViewPrefs((s) => s[scope]);
  const change = useViewPrefs((s) => s.change);
  const [search, changeSearch] = useSearchPrefs(scope, underField);
  const prefs = useMemo(() => ({ ...saved, search, group: { ...saved.group, by: by ?? saved.group.by } }), [saved, search, by]);
  const update = useCallback(
    ({ search: searched, ...patch }: ViewPatch) => {
      if (searched) changeSearch(searched);
      if (Object.keys(patch).length) change(scope, patch);
    },
    [change, changeSearch, scope],
  );
  return [prefs, update];
}

/** `projectId`: that project's sessions, with the choices of its own. */
export function useSessionListModel(projectId?: string, place: ListPlace = {}) {
  const scope: ViewScope = projectId ? 'project' : 'all';
  const inProject = !!projectId;
  const [prefs, update] = useListPrefs(scope, place);
  const online = useConnection((s) => s.status.state === 'online');

  // Searching looks through the archived sessions too, so they are read as soon as something is typed.
  const shared = projectId ?? 'all';
  const [query] = useShared(shared, 'query');
  const data = useListData(prefs.showArchived || !!query.trim());
  const { projects } = data.facts;
  const sessions = useMemo(() => (projectId ? data.sessions.filter((s) => projectOf(s, projects)?.id === projectId) : data.sessions), [data.sessions, projects, projectId]);
  const search = useOverviewSearch({ scope: shared, sessions, projects, search: prefs.search });
  const changeQuery = search.setQuery;
  const applied = useMemo(() => appliedView(prefs, sessions, projects, inProject), [prefs, sessions, projects, inProject]);

  const now = useMinute();
  const [turn, setTurn] = useShared(shared, 'turn');
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  // Cards and groups keep their places until a re-sort, so nothing moves under your finger.
  const key = resortKey(prefs, `${search.search}|${search.settled}|${data.withArchived}`, turn);
  const [kept, setKept] = useState<{ key: string; places: Places } | null>(null);
  const list = useMemo(
    () =>
      buildSessionList(sessions, prefs, data.facts, {
        inProject,
        searchIds: search.matchIds,
        leftOut: search.excluded,
        expanded,
        visibleCount: data.visibleCount,
        maxAgeDays: data.maxAgeDays,
        now,
        places: kept?.key === key ? kept.places : null,
      }),
    [sessions, prefs, data.facts, inProject, search.matchIds, search.excluded, expanded, data.visibleCount, data.maxAgeDays, now, kept, key],
  );
  // Set while rendering, so the first frame already has the places kept.
  if (data.ready && (kept?.key !== key || !samePlaces(kept.places, list.places))) setKept({ key, places: list.places });

  const navigation = useNavigation();
  const openInPage = useOpenSession();
  /** Opens a session: on its project's page inside a project, else as the tabs do. */
  const open = useCallback(
    (session: Session, view?: 'terminal') => {
      if (projectId) openInPage(session.sessionId, view);
      else openSessionFromTabs(navigation, session, projectOf(session, projects)?.id ?? session.projectId, { inProject: true, view });
    },
    [projectId, openInPage, navigation, projects],
  );

  // The sessions being resumed, so a second tap does not start another.
  const [resuming] = useState(() => new Set<string>());
  /** Starts a closed session again and opens it on its terminal; `inPlace` leaves the page as it is (a card shows the terminal itself). */
  const resume = useCallback(
    async (session: Session, inPlace = false) => {
      if (resuming.has(session.sessionId)) return;
      resuming.add(session.sessionId);
      try {
        const result = await request<{ sessionId?: string; error?: string }>('launch-session', [{ mode: 'resume', sessionId: session.sessionId }]);
        if (result.error || !result.sessionId) throw new Error(result.error || 'Could not start the session');
        await useConnection.getState().refreshLive();
        refreshSessionLists();
        if (!inPlace) open({ ...session, sessionId: result.sessionId }, 'terminal');
      } catch (err: any) {
        Alert.alert('Could not resume', err.message);
      } finally {
        resuming.delete(session.sessionId);
      }
    },
    [open, resuming],
  );

  const resort = useCallback(() => setTurn((t) => t + 1), [setTurn]);

  return {
    projectId,
    inProject,
    underField: !!place.underField,
    /** Whether its groups can be chosen. */
    choosesGroups: !place.by,
    prefs,
    update,
    online,
    data,
    sessions,
    search,
    changeQuery,
    applied,
    list,
    expanded,
    setExpanded,
    open,
    resume,
    resort,
  };
}

export type ListModel = ReturnType<typeof useSessionListModel>;
