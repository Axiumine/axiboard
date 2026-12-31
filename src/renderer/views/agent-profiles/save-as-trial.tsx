// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Save as a trial for…: work that was turned down becomes a case of an agent, filled in and not saved until the user
// saves it.
import type { ReactElement } from 'react';
import type { TrialCaseDraft } from '../../../../shared/src/agent-trials';
import { TRIAL_WORDS } from '../../../../shared/src/agents-away-trials';
import type { TrialDraftRequest } from '../../../common/ipc/agents-trials-api';
import { projectWindow, sessionWindow } from '../../app/shell/window-mode';
import { showContextMenu } from '../../ui/context-menu';
import { alertOnTarget } from '../../ui/overlay-target';
import { changing } from './agent-changes';
import { openAgentPage } from './agents-page';
import { loadAgents } from './agents-store';
import { agentsData } from './agents-view-state';
import { openCase } from './trials-reads';

/** The filled-in case on the agent's Trials tab. In the main window, which a project's window asks to do it. */
export function openTrialDraft(agentId: string, draft: TrialCaseDraft): void {
  if (openCase(agentId, draft)) openAgentPage(agentId, 'trials');
}

async function fillIn(agentId: string, request: TrialDraftRequest): Promise<void> {
  const draft = await changing(() => window.api.draftAgentTrial(request));
  if (!draft) return;
  if (projectWindow()) void window.api.runInMainWindow('openTrialDraft', [agentId, draft]);
  else openTrialDraft(agentId, draft);
}

/** A menu of the agents under `anchor`; also for a verdict that found issues. */
export async function saveAsTrial(anchor: Element, request: TrialDraftRequest): Promise<void> {
  if (agentsData.get().status !== 'ready') await loadAgents();
  const agents = agentsData.get().rows.filter((row) => row.status === 'active');
  if (!agents.length) alertOnTarget(TRIAL_WORDS.noAgentForTrial);
  else showContextMenu([{ head: TRIAL_WORDS.saveAsHead }, ...agents.map((agent) => ({ label: agent.name, onClick: () => void fillIn(agent.id, request) }))], { anchor });
}

export function SaveAsTrialButton({ request, className = 'ws-btn ws-btn--sm' }: Readonly<{ request: TrialDraftRequest; className?: string }>): ReactElement | null {
  // A session's window has no agents' pages to fill a case in.
  if (sessionWindow()) return null;
  return (
    <button type="button" className={`${className} agp-save-trial`} aria-haspopup="menu" onClick={(event) => void saveAsTrial(event.currentTarget, request)}>
      {TRIAL_WORDS.saveAs}
    </button>
  );
}
