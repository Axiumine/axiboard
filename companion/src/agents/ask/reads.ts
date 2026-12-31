// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Ask screen reads of the computer beside its own choices: the agents, who knows the files, the session it is
// asked from, the projects, the accounts, the agent's actions and the branch.

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { actionBranch, startProjects } from '@/agents/actions/data';
import { useAgentRead } from '@/agents/api';
import { useProjectTree } from '@/projects/queries';
import { request, useCapability, useConnection } from '@/store/connection';
import type { AgentAction } from '@axiboard/shared/agent-knowledge';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { experiencedFirst, type Experience } from '@axiboard/shared/agents-quality-checks';
import type { ClaudeAccount, Project } from '@axiboard/shared/remote/dto';
import { launchTarget } from '@axiboard/shared/project-groups';

const NO_ACCOUNTS: ClaudeAccount[] = [];
const NO_AGENTS: AgentProfileRow[] = [];

export const useOnline = (): boolean => useConnection((s) => s.status.state === 'online');

/** Whether the computer can be asked; the last answer holds while it is away, so that a form on screen stays. */
export function useCanAsk(): boolean {
  const can = useCapability('prepare-agent-ask');
  const online = useOnline();
  const [last, setLast] = useState(can);
  if (online && last !== can) setLast(can);
  return online ? can : last;
}

export const isStartable = (agent: AgentProfileRow): boolean => agent.status === 'active' && agent.approved;

/** The agents of the computer, those that worked on the session's files first. */
export function useAskAgents(sessionId: string | undefined) {
  const profiles = useAgentRead('get-agent-profiles', []);
  const worked = useAgentRead('get-agent-experience', sessionId ? [sessionId] : null);
  const experience = (worked.data ?? {}) as Experience;
  const rows = profiles.data ?? NO_AGENTS;
  return {
    rows,
    startable: experiencedFirst(rows.filter(isStartable), experience),
    experience,
    // The order waits for who knows the files; a refusal of that leaves the user's order.
    loading: profiles.loading || worked.loading,
    read: !!profiles.data,
    error: profiles.error,
    reload: profiles.reload,
  };
}

export function useAccounts(): ClaudeAccount[] {
  const online = useOnline();
  const offered = useCapability('get-claude-accounts');
  const query = useQuery({ queryKey: ['claude-accounts'], queryFn: () => request('get-claude-accounts'), enabled: online && offered });
  return query.data?.accounts ?? NO_ACCOUNTS;
}

export interface AskPlace {
  projectPath: string;
  projectId: string | null;
  trackId: string | null;
}

/** Where the agent's session starts: where the session asked from works, else the project's folder. */
export function useAskPlace(fromSessionId: string | undefined, pickedProject: string | undefined) {
  const online = useOnline();
  const sessions = useQuery({ queryKey: ['projects', 'all'], queryFn: () => request('get-projects', [true]), enabled: online && !!fromSessionId });
  const tree = useProjectTree();
  const all = tree.data?.projects ?? [];
  // Those a session can start in, by name, and the one asked from even when it is done: the list shows what is picked.
  const open = startProjects(all);
  const projects = [...open, ...all.filter((one) => one.id === pickedProject && !open.includes(one))];
  const projectId = fromSessionId ? undefined : (pickedProject ?? projects[0]?.id);
  const from = (sessions.data ?? []).flatMap((folder) => folder.sessions).find((one) => one.sessionId === fromSessionId);
  let place: AskPlace | null = null;
  if (fromSessionId) {
    if (from) place = { projectPath: from.projectPath, projectId: from.projectId ?? null, trackId: from.trackId ?? null };
  } else {
    const project = all.find((one) => one.id === projectId);
    if (project) place = launchTarget(project, null);
  }
  const project = all.find((one) => one.id === (place?.projectId ?? projectId));
  // Without this the Ask button would stay off with nothing said.
  const gone = fromSessionId && sessions.data && !from ? 'This session is no longer there.' : null;
  const error = (fromSessionId ? sessions.error : tree.error)?.message ?? gone;
  return { place, projects, project, projectId, read: !!tree.data, error };
}

/** The actions of the agent that are asked, not started as a session. */
export function useAskActions(profileId: string): readonly AgentAction[] {
  const read = useAgentRead('get-agent-actions', profileId ? [profileId] : null);
  return (read.data ?? []).filter((action) => action.opens === 'ask');
}

/** The branch of the folder the agent will work in, else of the first attached one that is on a branch. */
export function useBranch(path: string, project: Project | undefined): string {
  const online = useOnline();
  const offered = useCapability('get-folder-git-status');
  const query = useQuery({
    queryKey: ['agent-ask-branch', path, project?.id],
    queryFn: () => actionBranch(path, project),
    enabled: online && offered && !!path,
    // A branch changes on the computer with no word to the phone: read again each time the screen opens.
    staleTime: 0,
  });
  return query.data ?? '';
}
