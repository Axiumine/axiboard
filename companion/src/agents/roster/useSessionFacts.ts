// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the phone knows of the sessions an agent's pages speak of: their titles, and which of them work or await something now.

import { useQuery } from '@tanstack/react-query';

import { sessionTitle, shownState } from '@/sessions/model';
import { request, useConnection } from '@/store/connection';

export function useSessionFacts() {
  const online = useConnection((s) => s.status.state === 'online');
  const live = useConnection((s) => s.live);
  const notices = useConnection((s) => s.notices);
  const folders = useQuery({ queryKey: ['projects'], queryFn: () => request('get-projects', [false]), enabled: online });
  const sessions = (folders.data ?? []).flatMap((folder) => folder.sessions);
  const isBusy = (sessionId: string): boolean => !!live[sessionId]?.busy && !live[sessionId]?.exited;
  const isAwaiting = (sessionId: string): boolean => shownState(sessionId, live[sessionId], notices) === 'awaiting';
  return {
    isBusy,
    isAgentBusy: (agentId: string): boolean => sessions.some((session) => session.agentId === agentId && isBusy(session.sessionId)),
    isAgentAwaiting: (agentId: string): boolean => sessions.some((session) => session.agentId === agentId && isAwaiting(session.sessionId)),
    nameOf: (sessionId: string): string => {
      const found = sessions.find((session) => session.sessionId === sessionId);
      return found ? sessionTitle(found) : 'another session';
    },
  };
}
