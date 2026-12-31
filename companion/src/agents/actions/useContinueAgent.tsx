// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent of Continue session: the old session's when it can still start one, another, or none. With the dialog's CLI
// (`form`) it also shows what the agent runs with, in place of the dialog's own settings.

import { useState, type ReactNode } from 'react';

import { useAgents, useCanEditAgents } from '@/agents/queries';
import { AgentChips } from '@/components/agents/AgentField';
import { RunsWith } from '@/components/agents/actions/RunsWith';
import { ErrorText, Label } from '@/components/form';
import { request } from '@/store/connection';
import { confirmStart } from './start-check';
import { useRunsWith, type RunsWithState } from './useRunsWith';

/** The dialog's CLI and folder, with the old session's agent and project as the computer's plan says them. */
type Form = { runtime: string; setRuntime: (cli: string) => void; projectPath: string; agentId: string | null; projectId: string | undefined };

/** The new session works in the old one's folder: a new worktree would not have its uncommitted changes. */
const WITHOUT = ['worktree', 'worktreeName'];

const cliOf = (runtime: string | undefined) => (runtime === 'claude' || runtime === 'codex' || runtime === 'opencode' ? runtime : null);

/** What is sent for the agent: all that "Runs with" shows when it does, else its name alone. */
function optionsOf(agentId: string | null, leftOut: boolean, runs: RunsWithState): Record<string, unknown> {
  // "None" picked by hand is said outright: left out, the computer goes on with the old session's agent.
  if (!agentId) return leftOut ? { agentProfileId: '' } : {};
  if (!runs.values) return { agentProfileId: agentId };
  const changed = Object.fromEntries(Object.entries(runs.changed).filter(([key]) => !WITHOUT.includes(key)));
  return { ...runs.values, agentProfileId: agentId, ...(Object.keys(changed).length ? { agentOverrides: changed } : {}) };
}

/** The check before the new session, as the desktop's dialog makes it. */
async function mayStart(agentId: string | null, projectId: string | undefined, form: Form, runs: RunsWithState): Promise<boolean> {
  if (!agentId) return true;
  const account = runs.values?.claudeConfigDir;
  const check = await request('check-agent-start', [{ profileId: agentId, projectId: projectId ?? null, projectPath: form.projectPath, cli: cliOf(form.runtime), ...(typeof account === 'string' && account ? { claudeConfigDir: account } : {}) }]);
  return confirmStart(check, agentId);
}

export function useContinueAgent(form: Form) {
  const on = useCanEditAgents();
  const { agents, error } = useAgents();
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const wanted = picked === undefined ? form.agentId : picked;
  const agent = on ? (agents.find((one) => one.id === wanted) ?? null) : null;
  const unread = on && !!wanted && !agent;
  const runs = useRunsWith({ agentId: agent?.id ?? null, cli: cliOf(form.runtime), projectId: form.projectId, projectPath: form.projectPath });
  // Another agent brings its own CLI; no agent keeps the one picked.
  const pick = (id: string | null) => {
    setPicked(id);
    const cli = agents.find((one) => one.id === id)?.cli;
    if (cli) form.setRuntime(cli);
  };
  const chips: ReactNode =
    on && agents.length ? (
      <>
        <Label>Agent</Label>
        <AgentChips agents={agents} selected={agent?.id ?? null} onPick={pick} />
        <RunsWith state={runs} without={WITHOUT} />
      </>
    ) : null;
  const ready = !unread && (!runs.on || !!runs.values);
  return {
    // Start waits for the agent: why it could not be read is said.
    element: unread && error ? <ErrorText>{error.message}</ErrorText> : chips,
    options: on ? optionsOf(agent?.id ?? null, picked === null && !!form.agentId, runs) : {},
    /** "Runs with" is on screen: the dialog's own settings are not, and are not sent. */
    replaces: runs.on,
    /** The agent is read and "Runs with" is on screen: what the session may do is seen before it starts. */
    ready,
    mayStart: async (): Promise<boolean> => ready && mayStart(agent?.id ?? null, form.projectId, form, runs),
  };
}
