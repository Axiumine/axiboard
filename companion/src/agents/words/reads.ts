// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Overview and the Instructions read besides the agent: the names of sessions, projects and Claude accounts,
// and the way to another tab of the agent's page.

import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';

import type { AgentTabKey } from '@/agents/tabs';
import { useProjectTree } from '@/projects/queries';
import { request, useCapability, useConnection } from '@/store/connection';

/** Shows another tab of the agent's page this is on. */
export function useShowAgentTab(): (tab: AgentTabKey) => void {
  const navigation = useNavigation();
  const asked = useLocalSearchParams<{ tab?: string }>().tab;
  return (tab) => {
    const show = () => navigation.setParams({ tab } as never);
    if (asked !== tab) return show();
    // Left over from the last time, and the user changed tab by hand since: the page shows a tab only when this changes.
    navigation.setParams({ tab: undefined } as never);
    requestAnimationFrame(show);
  };
}

export const openSession = (id: string): void => router.push({ pathname: '/session/[id]', params: { id } });

/** A session's name, or `unknown` for one the computer no longer lists. */
export function useSessionName(): (sessionId: string, unknown: string) => string {
  const online = useConnection((s) => s.status.state === 'online');
  const folders = useQuery({ queryKey: ['projects'], queryFn: () => request('get-projects', [false]), enabled: online }).data ?? [];
  return (sessionId, unknown) => {
    const session = folders.flatMap((folder) => folder.sessions).find((one) => one.sessionId === sessionId);
    return session?.name || session?.summary || unknown;
  };
}

export function useProjectName(): (projectId: string | null) => string {
  const projects = useProjectTree().data?.projects ?? [];
  return (projectId) => projects.find((project) => project.id === projectId)?.name ?? '';
}

/** The label of a Claude account of the computer; its id while it is not known. */
export function useAccountLabel(id: string): string {
  const online = useConnection((s) => s.status.state === 'online');
  const offered = useCapability('get-claude-accounts');
  const { data } = useQuery({ queryKey: ['claude-accounts'], queryFn: () => request('get-claude-accounts'), enabled: online && offered && !!id });
  return data?.accounts.find((account) => account.id === id)?.label || id;
}
