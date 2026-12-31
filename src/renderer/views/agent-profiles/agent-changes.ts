// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What changes an agent, from its page and its menus. A refusal of main is told in its words.
import type { AgentDraft, AgentProfile, AgentStatus } from '../../../../shared/src/agent-profile';
import { textIn } from '../../../common/unknown-values';
import { showContextMenu, type MenuEntry } from '../../ui/context-menu';
import { PICONS } from '../../ui/icons';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { agentColor, agentIcon } from './agent-look';
import { loadAgents } from './agents-store';
import { openAgentPage } from './agents-page';
import { openImportDialog } from './ImportDialog';
import { dropDraft } from './instructions-draft';
import { openLearnDialog } from './learn-dialog';

/** The answer of a change, or null once the user was told why it was not made. */
export async function changing<T extends object>(run: () => Promise<T | { error: string }>): Promise<T | null> {
  try {
    const answer = await run();
    if (!('error' in answer)) return answer;
    alertOnTarget(answer.error);
  } catch (error) {
    alertOnTarget(textIn(error));
  }
  return null;
}

export const changeAgent = (id: string, change: AgentDraft): Promise<AgentProfile | null> => changing(() => window.api.updateAgentProfile(id, change));

/** The new or changed agent is in the list before its page opens. */
async function openMade(made: AgentProfile | null, tabId: string): Promise<void> {
  if (!made) return;
  await loadAgents();
  openAgentPage(made.id, tabId);
}

export async function createAgent(templateId?: string): Promise<void> {
  const made = await changing(() => window.api.createAgentProfile(templateId ? { templateId } : {}));
  await openMade(made, 'settings');
}

export async function duplicateAgent(id: string): Promise<void> {
  await openMade(await changing(() => window.api.duplicateAgentProfile(id)), 'settings');
}

export const setAgentStatus = (id: string, status: AgentStatus): Promise<AgentProfile | null> => changing(() => window.api.setAgentProfileStatus(id, status));

export async function deleteAgent(agent: Pick<AgentProfile, 'id' | 'name'>): Promise<void> {
  if (!confirmOnTarget(`Delete the agent "${agent.name}"?\n\nIts instructions, memory, skills and actions are deleted. Its past sessions stay readable, and its scheduled tasks are paused.`)) return;
  const done = await changing(() => window.api.deleteAgentProfile(agent.id));
  if (!done) return;
  dropDraft(agent.id);
  await loadAgents();
  openAgentPage(null);
  const paused = done.pausedSchedules;
  if (paused > 0) alertOnTarget(paused === 1 ? '1 scheduled task of this agent was paused.' : `${paused} scheduled tasks of this agent were paused.`);
}

function menuEntries(templates: readonly { id: string; name: string; text: string; icon: string; color: string }[]): MenuEntry[] {
  const fromTemplate = templates.map((template) => ({
    label: template.name,
    hint: template.text,
    icon: `<span class="agp-menu-icon" style="--agp-color:${agentColor(template.color)}">${agentIcon(template.icon, 13)}</span>`,
    onClick: () => void createAgent(template.id),
  }));
  const blank = { label: 'Blank agent', icon: agentIcon('sparkle', 13), onClick: () => void createAgent() };
  const imported = { label: 'Import an agent or a subagent…', icon: PICONS.file(13), onClick: openImportDialog };
  const asked = [
    { label: 'Describe it, Axiboard writes it…', icon: agentIcon('pencil', 13), onClick: () => openLearnDialog({ mode: 'describe' }) },
    { label: 'From this project…', icon: PICONS.folder(13), onClick: () => openLearnDialog({ mode: 'project' }) },
  ];
  return fromTemplate.length ? [blank, ...asked, imported, { sep: true }, { head: 'Start from' }, ...fromTemplate] : [blank, ...asked, imported];
}

/** The menu of New agent, under `anchor`: a blank one, or one of the ready ones. */
export async function showNewAgentMenu(anchor: Element | null): Promise<void> {
  // Without the ready ones a blank agent can still be made.
  const templates = await window.api.getAgentTemplates().catch(() => []);
  showContextMenu(menuEntries(Array.isArray(templates) ? templates : []), { anchor });
}
