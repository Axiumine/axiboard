// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent of a start from the plan or a todo: the one picked in the sheet, else the default of each place.

import { useState } from 'react';

import type { RemoteAgent } from '@axiboard/shared/remote/dto-agents';
import { request, useCapability } from '@/store/connection';
import { useProjects } from './actions/data';
import { confirmStart } from './actions/start-check';
import { useRunsWith } from './actions/useRunsWith';
import { agentOptions, defaultAgentOf } from './model';
import { useAgentDefaults, useAgents, useCanEditAgents } from './queries';

type Options = { agentProfileId: string } & Record<string, unknown>;

/** "Runs with" of the agent the sheet shows, in the project's folder; only what was changed by hand is sent. */
function useStartRuns(projectId: string, start: object | null, agent: RemoteAgent | null) {
  const project = useProjects(!!start && !!agent).find((one) => one.id === projectId);
  const runs = useRunsWith({ agentId: start && agent ? agent.id : null, cli: null, projectId, projectPath: project ? project.defaultCwd || project.root : undefined, owner: start });
  const optionsOf = (picked: RemoteAgent): Options => {
    const changed = picked.id === runs.agentId ? runs.changed : {};
    return { ...agentOptions(picked.id, false), ...changed, ...(Object.keys(changed).length ? { agentOverrides: changed } : {}) };
  };
  return { runs, optionsOf };
}

/** `start` is what the sheet is open on (null when closed): another one starts again from the defaults. */
export function useStartAgent(projectId: string, start: object | null) {
  const { agents, supported, read, loading: agentsLoading, error } = useAgents();
  const { defaults, loading, error: defaultsError } = useAgentDefaults(start ? projectId : undefined);
  const [picked, setPicked] = useState<{ for: object | null; id: string | null }>({ for: null, id: null });
  const chosen = start && picked.for === start ? picked.id : undefined;
  const agentOf = (trackId: string | null): RemoteAgent | null => {
    const id = chosen === undefined ? defaultAgentOf(defaults, trackId ?? undefined) : chosen;
    return agents.find((agent) => agent.id === id) ?? null;
  };
  const shown = agentOf(null);
  const startRuns = useStartRuns(projectId, start, shown);
  /** A default that could not be looked up (a list read before stands when reading it again fails): only a pick of the user's starts without it. */
  const failed = supported && start && chosen === undefined ? (((read ? null : error) ?? defaultsError)?.message ?? null) : null;
  return {
    agents: supported ? agents : [],
    /** What the field shows as picked. */
    shown,
    choose: (id: string | null) => setPicked({ for: start, id }),
    agentOf,
    ...startRuns,
    failed,
    /** The agents or the defaults are not read: a start waits, so it does not go without the one meant. */
    waiting: (supported && (loading || agentsLoading)) || !!failed,
  };
}

/** The check before a start from the sheet: false when it cannot start, or the user does not go on after a warning. */
export function useMayStartAgent() {
  const canCheck = useCapability('check-agent-start');
  const canEdit = useCanEditAgents();
  return async (agent: RemoteAgent, projectId: string, projectPath: string, options: Record<string, unknown> = {}): Promise<boolean> => {
    if (!canCheck) return true;
    // The account the folder's options name is checked too; an older computer refuses the field.
    const account = canEdit ? (options.claudeConfigDir ?? ((await request('get-effective-settings', [projectPath])) as Record<string, unknown> | null)?.claudeConfigDir) : undefined;
    const check = await request('check-agent-start', [{ profileId: agent.id, projectId, projectPath, cli: null, readOnly: false, ...(typeof account === 'string' && account ? { claudeConfigDir: account } : {}) }]);
    return confirmStart(check, agent.id);
  };
}
