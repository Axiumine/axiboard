// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Schedule" in the header of an agent's page: the dialog of a new scheduled task, with the agent chosen, in the project
// picked from a menu.
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { ADD_PROJECT_FOR_TASK } from '../../../../shared/src/agents-actions-text';
import { showContextMenu } from '../../ui/context-menu';
import { PICONS } from '../../ui/icons';
import { alertOnTarget } from '../../ui/overlay-target';
import type { PProject } from '../projects/types';
import { showScheduleDialog } from '../schedules/ScheduleDialog';
import { registerAgentAction, startProjects } from './agent-actions';
import { whyNotStartable } from './startable';

function scheduleIn(agent: AgentProfile, project: PProject): void {
  showScheduleDialog({ projectId: project.id, project, draft: { name: agent.name, prompt: '', every: 'day', agentProfileId: agent.id } });
}

function schedule(agent: AgentProfile, anchor: Element): void {
  const reason = whyNotStartable(agent);
  if (reason) {
    alertOnTarget(reason);
    return;
  }
  const projects = startProjects();
  const [only] = projects;
  if (!only) alertOnTarget(ADD_PROJECT_FOR_TASK);
  else if (projects.length === 1) scheduleIn(agent, only);
  else showContextMenu([{ head: 'Schedule in' }, ...projects.map((project) => ({ label: project.name, onClick: () => scheduleIn(agent, project) }))], { anchor });
}

export function installAgentSchedule(): void {
  registerAgentAction({ id: 'schedule', label: 'Schedule', icon: PICONS.clock(13), order: 20, run: schedule });
}
