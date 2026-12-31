// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opens the dialogs about reviews and two-agent tries, from the menus and the header of a session.
import { alertOnTarget } from '../../ui/overlay-target';
import { readStartableAgents } from './agent-start';
import { DuelCompareDialog } from './DuelCompareDialog';
import { DuelStartDialog } from './DuelStartDialog';
import { openQualityDialog } from './QualityDialog';
import { ReviewDialog } from './ReviewDialog';

export async function openReview(sessionId: string): Promise<void> {
  const agents = await readStartableAgents();
  if (!agents.length) {
    alertOnTarget('No agent can review yet. Create one in the Agents tab, for example from the Reviewer template.');
    return;
  }
  openQualityDialog((close) => <ReviewDialog sessionId={sessionId} agents={agents} onClose={close} />);
}

export function openDuelCompare(sessionId: string): void {
  openQualityDialog((close) => <DuelCompareDialog sessionId={sessionId} onClose={close} />);
}

export async function openDuelStart(projectId: string, title: string, prompt: string, onStarted: () => void): Promise<void> {
  const agents = await readStartableAgents();
  if (agents.length < 2) {
    alertOnTarget('Two agents are needed. Create them in the Agents tab.');
    return;
  }
  const repositories = await window.api.getAgentDuelRepositories(projectId).catch(() => []);
  if (!repositories.length) {
    alertOnTarget('A try needs a git repository: attach one to the project.');
    return;
  }
  openQualityDialog((close) => <DuelStartDialog projectId={projectId} repositories={repositories} title={title} prompt={prompt} agents={agents} onStarted={onStarted} onClose={close} />);
}
