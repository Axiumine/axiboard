// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent of the session New session is about to start: the one asked for, else the place's default, else none.

import { useState } from 'react';

import { confirmStart } from './actions/start-check';
import { formOptions } from './actions/runs-with';
import { useRunsWith } from './actions/useRunsWith';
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

const cliOf = (runtime: string | null) => (runtime === 'claude' || runtime === 'codex' || runtime === 'opencode' ? runtime : null);

/** The agent picked, of those the computer has; `usable` false where none is offered. */
function usePicked(asked: string | null | undefined, { off, projectId, trackId, runtime }: Place) {
  const { agents, supported, read, loading, error } = useAgents();
  const { defaults, loading: defaultsLoading, error: defaultsError } = useAgentDefaults(off ? undefined : projectId);
  const [choice, choose] = useState(asked);
  const usable = supported && !off && runtime !== 'terminal';
  const id = usable ? (choice === undefined ? defaultAgentOf(defaults, trackId) : choice) : null;
  const agent = agents.find((a) => a.id === id) ?? null;
  /** The place may have a default that is not known: only the user can say to go without it. */
  const unread = usable && choice === undefined ? defaultsError : null;
  return {
    agents: usable ? agents : [],
    agent,
    gone: usable && read && !!choice && !agent,
    choose,
    listError: id ? error?.message : unread?.message,
    /** Not yet known or gone. */
    missing: usable && (loading || defaultsLoading || !!unread || (!!id && !agent)),
  };
}

/** The account the session would start with, as the check takes it. */
const accountOf = (values: Record<string, unknown> | null): { claudeConfigDir?: string } => (typeof values?.claudeConfigDir === 'string' && values.claudeConfigDir ? { claudeConfigDir: values.claudeConfigDir } : {});

/** `asked`: an agent's id from the link, null for none, undefined for the place's default. */
export function useNewAgent(asked: string | null | undefined, place: Place) {
  const { projectId, projectPath, runtime } = place;
  const { listError, missing, ...picked } = usePicked(asked, place);
  const { agent } = picked;
  const [readOnly, setReadOnly] = useState(false);
  const cli = cliOf(runtime);
  const runs = useRunsWith({ agentId: agent?.id ?? null, cli, projectId, projectPath, readOnly });
  const checked = useAgentCheck(agent && projectPath ? { profileId: agent.id, projectId: projectId ?? null, projectPath, cli, readOnly, ...accountOf(runs.values) } : null);
  const stopped = !!checked.check && ('error' in checked.check || !checked.check.ok);
  const options = !agent ? null : runs.values ? formOptions(agent.id, runs.cli, runs.values, runs.changed, readOnly) : agentOptions(agent.id, readOnly);
  return {
    ...picked,
    readOnly,
    setReadOnly,
    runs,
    projectPath,
    check: agent ? checked.check : undefined,
    checking: !!agent && checked.loading,
    /** Why the check, or the list the chosen agent is in, could not be read. */
    failed: (agent ? checked.error?.message : listError) ?? null,
    /** Not yet known, gone or refused: Start waits, so no session starts without the agent that was meant. */
    blocked: missing || (!!agent && (checked.loading || stopped || (runs.on && !runs.values))),
    options,
    /** The question before a start with something to know: false when the user does not go on. */
    confirm: async (): Promise<boolean> => !agent || !checked.check || confirmStart(checked.check, agent.id),
  };
}

export type NewAgent = ReturnType<typeof useNewAgent>;
