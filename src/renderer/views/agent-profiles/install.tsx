// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Agents tab, in the main window alone: its list in the sidebar, the page of an agent in the main area, the four
// tabs the page starts with, and the order combo beside the search field.
import { mountIsland } from '../../app/mount';
import { el, pageElement, projectWindow, sessionWindow } from '../../app/shell/state';
import { AgentList } from './AgentList';
import { AgentPage } from './AgentPage';
import { registerAgentTab, type AgentTab } from './agent-tabs';
import { agentsOrder, loadAgentsOrder, setAgentsOrder } from './agents-view-state';
import { InstructionsTab } from './InstructionsTab';
import { loadDrafts } from './instructions-draft';
import { OverviewTab } from './OverviewTab';
import { SessionsTab } from './SessionsTab';
import { SettingsTab } from './SettingsTab';

const TABS: readonly AgentTab[] = [
  { id: 'overview', label: 'Overview', order: 10, View: OverviewTab },
  { id: 'instructions', label: 'Instructions', order: 20, View: InstructionsTab },
  { id: 'sessions', label: 'Sessions', order: 60, figure: (row) => row.figures.sessions, View: SessionsTab },
  { id: 'settings', label: 'Settings', order: 70, View: SettingsTab },
];

/** The order combo of the list, beside the search field. */
function wireOrderCombo(combo: HTMLElement | null): void {
  if (!(combo instanceof HTMLSelectElement)) return;
  combo.value = agentsOrder.get();
  combo.addEventListener('change', () => setAgentsOrder(combo.value));
}

export function installAgentProfiles(): void {
  if (projectWindow() || sessionWindow()) return;
  for (const tab of TABS) registerAgentTab(tab);
  loadDrafts();
  loadAgentsOrder();
  wireOrderCombo(pageElement('agents-order-select'));
  mountIsland(el('agentsContent'), <AgentList />, { sync: true });
  mountIsland(el('agentViewerBody'), <AgentPage />, { sync: true });
}
