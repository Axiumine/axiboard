// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the phone reads of the agents (the desktop's remote-agents.ts). A computer without the methods is asked nothing.

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import type { MentionAgent } from '@axiboard/shared/agent-mentions';
import type { AgentCli } from '@axiboard/shared/agent-profile';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import { request, useCapability, useConnection } from '@/store/connection';

/** Whether the computer has agents at all: everything about them shows only then. */
export const useHasAgents = (): boolean => useCapability('get-agents');

const useOnline = (): boolean => useConnection((s) => s.status.state === 'online');

/** Whether the computer has a method; while the connection is down the last answer holds, so that the screen keeps its shape. */
function useHeldCapability(method: RemoteMethod): boolean {
  const can = useCapability(method);
  const online = useOnline();
  const [last, setLast] = useState(can);
  if (online && last !== can) setLast(can);
  return online ? can : last;
}

/** Whether agents can be made and changed from here (the computer has create-agent-profile); without it the screens stay read only. */
export const useCanEditAgents = (): boolean => useHeldCapability('create-agent-profile');

/** Whether the computer has a catalog of ready agents: then they are in two lists, Catalog and Used. */
export const useHasCatalog = (): boolean => useHeldCapability('get-agent-catalog');

export function useAgents() {
  const supported = useHasAgents();
  const online = useOnline();
  const query = useQuery({ queryKey: ['agents'], queryFn: () => request('get-agents'), enabled: supported && online });
  return { agents: query.data?.agents ?? [], supported, read: !!query.data, loading: query.isLoading, error: query.error };
}

const NO_AGENTS: readonly MentionAgent[] = [];

/** The agents a session can be asked for with `@`, read when it is `wanted` and kept a minute; none for a computer that cannot say. */
export function useSessionAgents(sessionId: string, wanted: boolean): readonly MentionAgent[] {
  const supported = useCapability('get-session-agents');
  const online = useOnline();
  const query = useQuery({ queryKey: ['session-agents', sessionId], queryFn: () => request('get-session-agents', [sessionId]), enabled: supported && online && wanted && !!sessionId, staleTime: 60_000 });
  return query.data ?? NO_AGENTS;
}

/** An agent's page: what it is, and its sessions, newest first, a page at a time. */
export function useAgentPage(id: string) {
  const supported = useHasAgents();
  const online = useOnline();
  return useInfiniteQuery({
    queryKey: ['agent-page', id],
    queryFn: async ({ pageParam }) => {
      const answer = await request('get-agent-page', [id, pageParam]);
      if ('error' in answer) throw new Error(answer.error);
      return answer;
    },
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const read = pages.reduce((sum, page) => sum + page.sessions.length, 0);
      return read < last.total && last.sessions.length ? read : undefined;
    },
    enabled: supported && online && !!id,
  });
}

/** The default agents of a project; `loading` until they are read, and `error` when they could not be, so a start does not go without one. */
export function useAgentDefaults(projectId: string | undefined) {
  const supported = useCapability('get-agent-defaults');
  const online = useOnline();
  const query = useQuery({ queryKey: ['agent-defaults', projectId], queryFn: () => request('get-agent-defaults', [projectId!]), enabled: supported && online && !!projectId, staleTime: 0 });
  return { defaults: query.data, loading: query.isLoading, error: query.data ? null : query.error };
}

export type StartToCheck = { profileId: string; projectId: string | null; projectPath: string; cli: AgentCli | null; readOnly: boolean; claudeConfigDir?: string | null };

/** The check before a start; null while there is nothing to check. */
export function useAgentCheck(start: StartToCheck | null) {
  const supported = useCapability('check-agent-start');
  const online = useOnline();
  const query = useQuery({
    queryKey: ['agent-check', start],
    queryFn: () => request('check-agent-start', [start!]),
    enabled: supported && online && !!start,
    staleTime: 0,
  });
  return { check: query.data, loading: query.isLoading, error: query.error };
}
