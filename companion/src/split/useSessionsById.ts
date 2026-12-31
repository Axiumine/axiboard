// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';

import type { Session } from '@/sessions/model';
import { request, useConnection } from '@/store/connection';
import { tileIds } from '@axiboard/shared/tile-layout';
import type { TileLayout } from '@axiboard/shared/tile-layout-types';
import { goneSessions, sessionsIn } from './sessions';
import { dropPanes } from './store';

function useProjects() {
  const online = useConnection((s) => s.status.state === 'online');
  return useQuery({ queryKey: ['projects'], queryFn: () => request('get-projects', [false]), enabled: online });
}

/** The computer's sessions by id, from the list every screen reads. */
export function useSessionsById(): Map<string, Session> {
  const { data } = useProjects();
  return useMemo(() => sessionsIn(data), [data]);
}

/** Takes out of `layout` the panes whose sessions are gone, once the computer has said what runs. */
export function useGonePanes(scope: string, layout: TileLayout): void {
  const online = useConnection((s) => s.status.state === 'online');
  const live = useConnection((s) => s.live);
  const refreshLive = useConnection((s) => s.refreshLive);
  const { data, isFetching } = useProjects();
  const ids = tileIds(layout.tree).join(' ');
  const suspects = online && data && !isFetching ? [...goneSessions(ids.split(' '), sessionsIn(data), live)].join(' ') : '';
  useEffect(() => {
    if (!suspects) return;
    let current = true;
    // Asked again: just after connecting, nothing may have been heard yet of what runs.
    void refreshLive().then(() => {
      if (current) dropPanes(scope, layout, goneSessions(suspects.split(' '), sessionsIn(data), useConnection.getState().live));
    });
    return () => {
      current = false;
    };
  }, [scope, layout, suspects, data, refreshLive]);
}
