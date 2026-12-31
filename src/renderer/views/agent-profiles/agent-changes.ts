// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What changes an agent, from its page and its menus. A refusal of main is told in its words.
import type { AgentDraft, AgentProfile, AgentStatus } from '../../../../shared/src/agent-profile';
import { CATALOG_WORDS } from '../../../../shared/src/agents-catalog-list';
import { deleteAgentQuestion, NEW_AGENT_WORDS, pausedTasksText } from '../../../../shared/src/agents-roster-list';
import { resetQuestions, type ResetQuestion } from '../../../../shared/src/agents-roster-settings';
import { showContextMenu, type MenuEntry } from '../../ui/context-menu';
import { askInDialog } from '../../ui/form-dialog';
import { PICONS } from '../../ui/icons';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { escapeHtml } from '../../ui/utils';
import { agentColor, agentIcon } from './agent-look';
import { openCatalog } from './catalog-actions';
import { loadAgents } from './agents-store';
import { changing } from './changing';
import { openAgentPage } from './agents-page';
import { openImportDialog } from './ImportDialog';
import { dropDraft } from './instructions-draft';
import { openLearnDialog } from './learn-dialog';

export { changing };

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
  if (!confirmOnTarget(deleteAgentQuestion(agent.name))) return;
  const done = await changing(() => window.api.deleteAgentProfile(agent.id));
  if (!done) return;
  dropDraft(agent.id);
  await loadAgents();
  openAgentPage(null);
  const paused = pausedTasksText(done.pausedSchedules);
  if (paused) alertOnTarget(paused);
}

/** Enter alone is never a yes, and a key held down answers one question only (dialogKeys). */
const askReset = ({ title, text, yes }: ResetQuestion): Promise<boolean> => askInDialog({ title, bodyHtml: `<p class="add-project-hint">${escapeHtml(text)}</p>`, primaryLabel: yes, primaryDanger: true, focusSelector: '.gg-dialog-cancel', modifierEnterOnly: true });

/** Whether it was reset: only after a yes to both questions. */
export async function resetAgent(agent: Pick<AgentProfile, 'id' | 'name'>, toCatalog: boolean): Promise<boolean> {
  for (const question of resetQuestions(agent.name, toCatalog)) if (!(await askReset(question))) return false;
  if (!(await changing(() => window.api.resetAgentProfile(agent.id)))) return false;
  dropDraft(agent.id);
  await loadAgents();
  return true;
}

function menuEntries(templates: readonly { id: string; name: string; text: string; icon: string; color: string }[]): MenuEntry[] {
  const fromTemplate = templates.map((template) => ({
    label: template.name,
    hint: template.text,
    icon: `<span class="agp-menu-icon" style="--agp-color:${agentColor(template.color)}">${agentIcon(template.icon, 13)}</span>`,
    onClick: () => void createAgent(template.id),
  }));
  const blank = { label: NEW_AGENT_WORDS.blank, icon: agentIcon('sparkle', 13), onClick: () => void createAgent() };
  const ready = { label: CATALOG_WORDS.fromCatalog, icon: PICONS.search(13), onClick: openCatalog };
  const imported = { label: NEW_AGENT_WORDS.import, icon: PICONS.file(13), onClick: openImportDialog };
  const asked = [
    { label: NEW_AGENT_WORDS.describe, icon: agentIcon('pencil', 13), onClick: () => openLearnDialog({ mode: 'describe' }) },
    { label: NEW_AGENT_WORDS.project, icon: PICONS.folder(13), onClick: () => openLearnDialog({ mode: 'project' }) },
  ];
  return fromTemplate.length ? [blank, ready, ...asked, imported, { sep: true }, { head: NEW_AGENT_WORDS.templates }, ...fromTemplate] : [blank, ready, ...asked, imported];
}

/** The menu of New agent, under `anchor`: a blank one, or one of the ready ones. */
export async function showNewAgentMenu(anchor: Element | null): Promise<void> {
  // Without the ready ones a blank agent can still be made.
  const templates = await window.api.getAgentTemplates().catch(() => []);
  showContextMenu(menuEntries(Array.isArray(templates) ? templates : []), { anchor });
}
