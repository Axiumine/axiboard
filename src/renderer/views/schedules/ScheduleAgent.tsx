// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent a scheduled task runs as, in its dialog (ScheduleDialog.tsx): the choice, what the main process says of the
// permissions the task will have, and the agent's actions, which fill the prompt.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentAction } from '../../../../shared/src/agent-knowledge';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { ActionChips, actionPrompt, useFormActions } from '../agent-profiles/ActionChips';
import { startableAgents } from '../agent-profiles/agent-start';
import type { Schedule } from './schedules-model';

const NOTES: Readonly<Record<string, string>> = {
  session: 'A session wrote this prompt or chose the agent: it runs with the folder’s permissions, or with the agent’s where they are stricter.',
  wider: 'The agent may do more today than when you saved this task. It keeps what you approved until you save it again.',
};

export interface ScheduleAgent {
  /** '' for no agent. */
  readonly id: string;
  /** The same, read at once after a choice. */
  readonly now: () => string;
  readonly pick: (id: string) => void;
  /** What saving the task writes of it. */
  readonly columns: () => { agentProfileId: string | null };
  readonly agents: readonly AgentProfileRow[];
  readonly actions: readonly AgentAction[];
}

async function readAgents(keep: string): Promise<AgentProfileRow[]> {
  const rows = await window.api.getAgentProfiles();
  const startable = new Set(startableAgents(rows).map((row) => row.id));
  // The task's own stays in the list, so that saving it does not drop its agent unseen.
  return rows.filter((row) => startable.has(row.id) || row.id === keep);
}

export function useScheduleAgent(initial: string): ScheduleAgent {
  const [id, setId] = useState(initial);
  const current = useRef(initial);
  const [agents, setAgents] = useState<readonly AgentProfileRow[]>([]);
  const actions = useFormActions(id);
  useEffect(() => {
    // Agents that cannot be read leave the task without the field.
    readAgents(initial).then(setAgents, () => setAgents([]));
  }, [initial]);
  const pick = (next: string): void => {
    current.current = next;
    setId(next);
  };
  return { id, now: () => current.current, pick, columns: () => ({ agentProfileId: current.current || null }), agents, actions };
}

interface FieldProps {
  readonly agent: ScheduleAgent;
  readonly schedule: Schedule | null;
  readonly projectName: string;
  readonly onPick: (id: string) => void;
  readonly onPrompt: (prompt: string) => void;
}

function AgentOptions({ agent, schedule }: Pick<FieldProps, 'agent' | 'schedule'>): ReactElement {
  const isKnown = agent.agents.some((row) => row.id === agent.id);
  return (
    <>
      <option value="">No agent</option>
      {agent.id && !isKnown && <option value={agent.id}>{schedule?.agentName ?? 'Deleted agent'}</option>}
      {agent.agents.map((row) => (
        <option key={row.id} value={row.id}>
          {row.name}
        </option>
      ))}
    </>
  );
}

/** What is said under the label: main's note on the saved agent, while it is still the one picked. */
function descriptionOf(id: string, schedule: Schedule | null): string {
  const note = id === schedule?.agentProfileId ? NOTES[schedule.agentNote ?? ''] : undefined;
  return note ?? 'Who runs it: its instructions, memory and model. Saving approves the permissions it has today.';
}

export function ScheduleAgentField({ agent, schedule, projectName, onPick, onPrompt }: FieldProps): ReactElement | null {
  if (!agent.agents.length && !agent.id) return null;
  return (
    <div className="settings-field">
      <div className="settings-field-info">
        <span className="settings-label">Agent</span>
        <div className="settings-description">{descriptionOf(agent.id, schedule)}</div>
      </div>
      <div className="settings-field-control">
        <select className="settings-select" id="sd-agent" aria-label="Agent" value={agent.id} onChange={(e) => onPick(e.target.value)}>
          <AgentOptions agent={agent} schedule={schedule} />
        </select>
        <ActionChips actions={agent.actions} onPick={(action) => onPrompt(actionPrompt(action, { project: projectName }))} />
      </div>
    </div>
  );
}
