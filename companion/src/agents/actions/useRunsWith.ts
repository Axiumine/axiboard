// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session of the picked agent would run with in a folder: the agent, the folder's settings and the project's
// account, and what was changed by hand for this one start.

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { useAgentRead } from '@/agents/api';
import { useCanEditAgents } from '@/agents/queries';
import { request, useConnection } from '@/store/connection';
import type { AgentCli } from '@axiboard/shared/agent-profile';
import { useProjectTree } from './data';
import { changedBy, shownValues, type Values } from './runs-with';

type Place = {
  /** null: no agent, nothing is read. */
  agentId: string | null;
  /** The CLI picked by hand; null for the agent's own. */
  cli: AgentCli | null;
  projectId: string | undefined;
  projectPath: string | undefined;
  readOnly?: boolean;
  /** What the edits belong to: another one starts again, as another agent or CLI does. */
  owner?: unknown;
};

/** The changes made by hand, let go when what they were made on changes. */
function useChanges(key: string, owner: unknown) {
  const [state, setState] = useState<{ key: string; owner: unknown; changed: Values }>({ key, owner, changed: {} });
  const changed = state.key === key && state.owner === owner ? state.changed : NONE;
  return { changed, set: (next: Values) => setState({ key, owner, changed: next }) };
}

const NONE: Values = {};

function useFolderSettings(projectPath: string | undefined) {
  const online = useConnection((s) => s.status.state === 'online');
  return useQuery({ queryKey: ['effective-settings', projectPath], queryFn: () => request('get-effective-settings', [projectPath]), enabled: online && !!projectPath });
}

/** `on` false on a computer from before agents could be made on a device: nothing of this shows. */
export function useRunsWith({ agentId, cli, projectId, projectPath, readOnly, owner }: Place) {
  const on = useCanEditAgents() && !!agentId;
  const read = useAgentRead('get-agent-profile', on ? [agentId!] : null);
  const folder = useFolderSettings(on ? projectPath : undefined);
  // The project's account comes before the agent's: nothing is shown, or sent, until it is known.
  const tree = useProjectTree(on && !!projectId);
  const project = tree.projects.find((one) => one.id === projectId);
  const profile = read.data ?? null;
  const runs = cli ?? profile?.cli ?? 'claude';
  const { changed, set } = useChanges(`${agentId}|${runs}`, owner);
  const source = on && profile && folder.data !== undefined && (!projectId || tree.loaded) ? { profile, cli: runs, folder: (folder.data ?? {}) as Values, projectAccount: project?.claudeConfigDir ?? null, readOnly } : null;
  const values = source ? shownValues(source, changed) : null;
  const error = !on ? null : (read.error?.message ?? folder.error?.message ?? (projectId ? tree.error?.message : undefined) ?? (profile === null && read.data === null ? 'This agent is gone.' : null));
  const reload = () => {
    void read.reload();
    void folder.refetch();
    if (projectId) void tree.reload();
  };
  return { on, agentId, cli: runs, values, changed, error, reload, change: (next: Values) => values && set(changedBy(changed, values, next)) };
}

export type RunsWithState = ReturnType<typeof useRunsWith>;
