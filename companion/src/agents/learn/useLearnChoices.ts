// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a question can be about, picked before it is prepared: the projects, the agents and their sessions.

import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useAgentRead } from '@/agents/api';
import { useProjectTree } from '@/projects/queries';
import { sessionTitle } from '@/sessions/model';
import { request, useConnection } from '@/store/connection';
import type { Choice } from '@/worktrees/model';

/** The projects a session can start in (the desktop's startProjects). */
export function useStartProjects(): { choices: Choice[]; loading: boolean; error: Error | null } {
  const tree = useProjectTree();
  const choices = useMemo(
    () =>
      (tree.data?.projects ?? [])
        .filter((project) => !['done', 'archived'].includes(project.status))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((project) => ({ key: project.id, label: project.name })),
    [tree.data],
  );
  return { choices, loading: tree.isLoading, error: tree.error };
}

/** The agents a session or a phase can teach: the active ones. */
export function useActiveAgents() {
  const read = useAgentRead('get-agent-profiles', []);
  const choices = read.data?.filter((agent) => agent.status === 'active').map((agent) => ({ key: agent.id, label: agent.name }));
  return { choices: choices ?? [], read: !!read.data, error: read.error };
}

/** The sessions of the agent that is picked, then the others of the computer; nothing while `profileId` is empty. */
export function useSessionChoices(profileId: string): Choice[] {
  const online = useConnection((s) => s.status.state === 'online');
  const own = useAgentRead('get-agent-sessions', profileId ? [profileId, 0] : null).data;
  const folders = useQuery({ queryKey: ['projects'], queryFn: () => request('get-projects', [false]), enabled: online && !!profileId }).data;
  const rows = own?.rows.map((row) => ({ key: row.sessionId, label: row.title || 'New session' })) ?? [];
  const taken = new Set(rows.map((row) => row.key));
  const others = (folders ?? [])
    .flatMap((folder) => folder.sessions)
    .filter((session) => session.type !== 'terminal' && !taken.has(session.sessionId))
    .map((session) => ({ key: session.sessionId, label: sessionTitle(session) }));
  return profileId ? [...rows, ...others.slice(0, 100)] : [];
}
