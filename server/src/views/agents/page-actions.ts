// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Schedule", "Hand over tonight" and "Approve" of an agent's page: the editor of a new scheduled task with the agent
// chosen, in the project picked, the hand over with the agent chosen, and the yes that lets it start.
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import { ADD_PROJECT_FOR_TASK } from '@axiboard/shared/agents-actions-text';
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import { whyNotStartable } from '@axiboard/shared/agents-actions-model';
import type { Project } from '@axiboard/shared/remote/dto';
import type { Shell } from '../../ui/hooks';
import { plainText } from '../../ui/kit';
import { approveAgent, type AgentDeps } from './list-actions';
import { pickProject } from './project-pick';

export async function scheduleAgent({ dialogs, navigation }: Pick<Shell, 'dialogs' | 'navigation'>, agent: AgentProfile, projects: readonly Project[]): Promise<void> {
  const why = whyNotStartable(agent);
  if (why) {
    dialogs.notice(why, 'error');
    return;
  }
  const project = await pickProject(dialogs, projects, { title: 'Schedule in', none: ADD_PROJECT_FOR_TASK });
  if (project) navigation.open('schedules.edit-project', { projectId: project.id, focusOn: { agent: agent.id, name: agent.name } });
}

/** The menu's entry of "Hand over tonight", and what it does: an agent that cannot start says why. */
export const HAND_OVER_CHOICE = { id: 'hand-over', title: `${AWAY_WORDS.handOver}…` };

export function handOverTo({ dialogs, navigation }: Pick<Shell, 'dialogs' | 'navigation'>, agent: AgentProfile): void {
  const why = whyNotStartable(agent);
  if (why) dialogs.notice(why, 'error');
  else navigation.open('away.hand-over', { focusOn: { agent: agent.id } });
}

/** An agent that was not written here starts only after this yes: the key alone approves nothing. */
export async function approve(deps: AgentDeps, agent: AgentProfile): Promise<void> {
  const yes = await deps.dialogs.confirm({ title: `Approve ${plainText(agent.name)}?`, text: 'It may then start sessions, with the instructions and settings it has now.', yes: 'Approve', danger: true, allows: true });
  if (yes) await approveAgent(deps, agent.id);
}
