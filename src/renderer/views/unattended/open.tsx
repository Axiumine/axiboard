// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opens the dialogs of the unattended work.
import { AWAY_WORDS } from '../../../../shared/src/agents-away-unattended';
import { alertOnTarget } from '../../ui/overlay-target';
import { startProjects } from '../agent-profiles/agent-actions';
import { readStartableAgents } from '../agent-profiles/agent-start';
import { openInBody } from '../dialogs/open-in-body';
import { HandOverDialog } from './HandOverDialog';
import { UnattendedDialog } from './UnattendedDialog';

export function openUnattended(): void {
  openInBody((close) => <UnattendedDialog onClose={close} />, { holdsFocus: true });
}

export interface HandOverAsk {
  projectId?: string;
  profileId?: string;
  itemText?: string;
}

export async function openHandOver({ projectId, profileId, itemText = '' }: HandOverAsk = {}): Promise<void> {
  const [agents, settings] = await Promise.all([readStartableAgents(), window.api.getUnattendedSettings()]);
  const projects = startProjects().map(({ id, name, root }) => ({ id, name, root }));
  const agent = agents.find((one) => one.id === profileId) ?? agents[0];
  const project = projects.find((one) => one.id === projectId) ?? projects[0];
  if (!agent) alertOnTarget(AWAY_WORDS.noAgent);
  else if (!project) alertOnTarget(AWAY_WORDS.noProject);
  else openInBody((close) => <HandOverDialog opening={{ projects, agents, settings, projectId: project.id, profileId: agent.id, itemText }} onClose={close} />, { holdsFocus: true });
}
