// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of the agents in the main area: shown over whatever is there, and opened on one agent from the list, from the
// back button and from the other views.
import { el } from '../../app/shell/state';
import { noteScreen } from '../../app/nav/note-screen';
import { hideAllViewers } from '../plans/controller';
import { queryInPage } from '../sidebar/page-lookups';
import { withReveal } from '../sidebar/reveal';
import { agentTabId, agentsData, selectedAgentId } from './agents-view-state';
import { leaveDraft } from './instructions-draft';

/** The agent's page alone in the main area. */
export function showAgentPage(): void {
  hideAllViewers();
  el('placeholder').style.display = 'none';
  el('terminalArea').style.display = 'none';
  el('agentViewer').style.display = 'flex';
  noteScreen();
}

/** The Agents tab was picked: its page comes on screen with its list. */
export function showAgentsList(): void {
  showAgentPage();
}

/** Picks the agent and the tab of its page, once what was typed for another one is saved or given up. */
export async function pickAgent(id: string | null, tabId?: string): Promise<boolean> {
  const before = selectedAgentId.get();
  const leaves = before !== null && (before !== id || (tabId !== undefined && tabId !== agentTabId.get()));
  if (leaves) {
    const name = agentsData.get().rows.find((row) => row.id === before)?.name ?? 'this agent';
    if (!(await leaveDraft(before, name))) return false;
  }
  selectedAgentId.set(id);
  if (tabId !== undefined) agentTabId.set(tabId);
  return true;
}

const agentsTab = (): HTMLElement | null => queryInPage<HTMLElement>('.sidebar-tab[data-tab="agents"]');

function openNow(id: string | null, tabId?: string): void {
  // A click on the tab that is already picked brings its page back, as the one on another tab picks it.
  agentsTab()?.click();
  void pickAgent(id, tabId).then((isPicked) => {
    if (isPicked) showAgentPage();
  });
}

/** An agent's page, from anywhere in the window: the Agents tab and, on it, the agent. */
export function openAgentPage(id: string | null, tabId?: string): void {
  withReveal('openAgentPage', openNow)(id, tabId);
}
