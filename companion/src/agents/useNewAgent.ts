// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent of the session New session is about to start: the one asked for, else the place's default, else none.

import { useState } from 'react';

import { agentOptions, defaultAgentOf } from './model';
import { useAgentCheck, useAgentDefaults, useAgents } from './queries';

type Place = {
  /** Resuming keeps the conversation's agent, and a plain terminal has none: nothing is offered. */
  off: boolean;
  projectId: string | undefined;
  trackId: string | undefined;
  projectPath: string | undefined;
  /** The CLI picked by hand; null leaves the agent's own. */
  runtime: string | null;
};

/** `asked`: an agent's id from the link, null for none, undefined for the place's default. */
export function useNewAgent(asked: string | null | undefined, { off, projectId, trackId, projectPath, runtime }: Place) {
  const { agents, supported, read, loading, error } = useAgents();
  const { defaults, loading: defaultsLoading, error: defaultsError } = useAgentDefaults(off ? undefined : projectId);
  const [choice, choose] = useState(asked);
  const [readOnly, setReadOnly] = useState(false);
  const usable = supported && !off && runtime !== 'terminal';
  const id = usable ? (choice === undefined ? defaultAgentOf(defaults, trackId) : choice) : null;
  const agent = agents.find((a) => a.id === id) ?? null;
  /** The place may have a default that is not known: only the user can say to go without it. */
  const unread = usable && choice === undefined ? defaultsError : null;
  const cli = runtime === 'claude' || runtime === 'codex' || runtime === 'opencode' ? runtime : null;
  const checked = useAgentCheck(agent && projectPath ? { profileId: agent.id, projectId: projectId ?? null, projectPath, cli, readOnly } : null);
  const stopped = !!checked.check && ('error' in checked.check || !checked.check.ok);
  return {
    agents: usable ? agents : [],
    agent,
    gone: usable && read && !!choice && !agent,
    choose,
    readOnly,
    setReadOnly,
    check: agent ? checked.check : undefined,
    checking: !!agent && checked.loading,
    /** Why the check, or the list the chosen agent is in, could not be read. */
    failed: (agent ? checked.error?.message : id ? error?.message : unread?.message) ?? null,
    /** Not yet known, gone or refused: Start waits, so no session starts without the agent that was meant. */
    blocked: usable && (loading || defaultsLoading || !!unread || (!!id && (!agent || checked.loading || stopped))),
    options: agent ? agentOptions(agent.id, readOnly) : null,
  };
}

export type NewAgent = ReturnType<typeof useNewAgent>;
