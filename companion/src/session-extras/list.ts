// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions lists read besides the sessions: which are set aside, and their pull requests.
import { useMemo } from 'react';

import { useGlobalSettings } from '@/settings/queries';
import type { SessionFacts } from '@/sessions/view';
import { useSessionsLater } from './later';
import { useSessionPullRequests } from './pull-requests';

/** "Next step" is offered where the computer gives the pull requests and the switch in Features is on. */
export function useKnowsPullRequests(): boolean {
  const { supported } = useSessionPullRequests();
  return useGlobalSettings().data?.values.sessionPullRequests !== false && supported;
}

export function useListExtras(): Pick<SessionFacts, 'isSetAside' | 'pullRequestsOf'> {
  const later = useSessionsLater().bySession;
  const pulls = useSessionPullRequests().bySession;
  // By what they hold: the maps are new at each render while there is nothing.
  const key = JSON.stringify([later, pulls]);
  return useMemo(
    () => ({
      isSetAside: (session) => !!later[session.sessionId],
      pullRequestsOf: (id) => pulls[id] ?? [],
    }),
    [key],
  ); // eslint-disable-line react-hooks/exhaustive-deps -- `key` stands for both maps
}
