// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent a scheduled task runs as, in its form: the choice, what the computer says of the permissions the task will
// have, and the agent's actions, which fill the prompt.

import { useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';

import { useCanEditAgents, useAgents } from '@/agents/queries';
import { idParam } from '@/agents/routes';
import { AgentChips } from '@/components/agents/AgentField';
import { ActionChips } from '@/components/agents/actions/ActionChips';
import { ScheduleAgentNote } from '@/components/agents/ScheduleAgentNote';
import { Hint, Label } from '@/components/form';
import type { Schedule } from '@/projects/model';
import { fillAgentPrompt } from '@axiboard/shared/agent-knowledge';
import { branchWords, SCHEDULE_AGENT_HELP, SCHEDULE_AGENT_NOTES } from '@axiboard/shared/agents-actions-text';
import { useFormActions, useProjects } from './data';

type Task = { task: Schedule | undefined; projectId?: string; setPrompt: (prompt: string) => void };

/** The task's own agent, or the one "Schedule" of an agent's page asked for. */
function usePicked(task: Schedule | undefined, on: boolean) {
  const { agent } = useLocalSearchParams<{ agent?: string }>();
  const [picked, pick] = useState<string | null>((task ? task.agentProfileId : idParam(agent)) ?? null);
  const { agents } = useAgents();
  // The task's own stays in the list, so that saving it does not drop its agent unseen.
  const gone = task?.agentProfileId && !agents.some((one) => one.id === task.agentProfileId);
  const own = gone ? [{ id: task.agentProfileId!, name: task.agentName ?? 'Deleted agent', slug: '', role: '', cli: 'claude' as const, icon: '', color: '', running: 0 }] : [];
  return { id: on ? picked : null, pick, agents: on ? [...own, ...agents] : [] };
}

/**
 * The agent of a task in its form: what is drawn, what a save adds, and the agent the task's session settings are read
 * with. On an older computer it shows the agent of the task, and saving keeps it.
 */
export function useScheduleAgentField({ task, projectId, setPrompt }: Task): { element: ReactNode; fields: Record<string, unknown>; agentProfileId?: string } {
  const can = useCanEditAgents();
  const { id, pick, agents } = usePicked(task, can);
  const actions = useFormActions(id);
  const project = useProjects(!!actions.length).find((one) => one.id === projectId);
  if (!can) return { element: task ? <ScheduleAgentNote task={task} /> : null, fields: {}, agentProfileId: task?.agentProfileId ?? undefined };
  const note = id && id === task?.agentProfileId ? SCHEDULE_AGENT_NOTES[task.agentNote ?? ''] : undefined;
  const element =
    agents.length || id ? (
      <>
        <Label>Agent</Label>
        <AgentChips agents={agents} selected={id} onPick={pick} />
        <Hint>{note ?? SCHEDULE_AGENT_HELP}</Hint>
        {actions.length ? <ActionChips actions={actions} onPick={(action) => setPrompt(fillAgentPrompt(action.prompt, { project: project?.name ?? 'this project', branch: branchWords('') }))} /> : null}
      </>
    ) : null;
  return { element, fields: { agentProfileId: id }, agentProfileId: id ?? undefined };
}
