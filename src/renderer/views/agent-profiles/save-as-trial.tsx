// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Save as a trial for…: work that was turned down becomes a case of an agent, filled in and not saved until the user
// saves it.
import type { ReactElement } from 'react';
import type { TrialDraftRequest } from '../../../common/ipc/agents-trials-api';
import { showContextMenu } from '../../ui/context-menu';
import { alertOnTarget } from '../../ui/overlay-target';
import { changing } from './agent-changes';
import { openAgentPage } from './agents-page';
import { loadAgents } from './agents-store';
import { agentsData } from './agents-view-state';
import { editedCase } from './trials-reads';

async function fillIn(agentId: string, request: TrialDraftRequest): Promise<void> {
  const draft = await changing(() => window.api.draftAgentTrial(request));
  if (!draft) return;
  editedCase.set({ agentId, draft });
  openAgentPage(agentId, 'trials');
}

/** A menu of the agents under `anchor`; also for a verdict that found issues. */
export async function saveAsTrial(anchor: Element, request: TrialDraftRequest): Promise<void> {
  if (agentsData.get().status !== 'ready') await loadAgents();
  const agents = agentsData.get().rows.filter((row) => row.status === 'active');
  if (!agents.length) alertOnTarget('Create an agent first: a trial is a case of an agent.');
  else showContextMenu([{ head: 'Save as a trial for' }, ...agents.map((agent) => ({ label: agent.name, onClick: () => void fillIn(agent.id, request) }))], { anchor });
}

export function SaveAsTrialButton({ request, className = 'ws-btn ws-btn--sm' }: Readonly<{ request: TrialDraftRequest; className?: string }>): ReactElement {
  return (
    <button type="button" className={`${className} agp-save-trial`} aria-haspopup="menu" onClick={(event) => void saveAsTrial(event.currentTarget, request)}>
      Save as a trial for…
    </button>
  );
}
