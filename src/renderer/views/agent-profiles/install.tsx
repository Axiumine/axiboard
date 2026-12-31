// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Agents tab, in the main window alone: its list in the sidebar, the page of an agent in the main area, the four
// tabs the page starts with, and the order combo beside the search field.
import { mountIsland } from '../../app/mount';
import { loadProjects } from '../../app/shell/projects';
import { el, pageElement, projectWindow, sessionWindow } from '../../app/shell/state';
import { AgentList } from './AgentList';
import { AgentPage } from './AgentPage';
import { registerAgentTab, type AgentTab } from './agent-tabs';
import { syncAgentActions } from './actions-store';
import { installAsk } from './ask-install';
import { installLearn } from './learn-open';
import { installBranchCheck } from '../checks/install';
import { installAgentSchedule } from './agent-schedule';
import { installUnattended, openedSummary } from '../unattended/install';
import { ActionsTab } from './ActionsTab';
import { installActionShortcuts } from './ActionsTab-shortcuts';
import { agentsData, agentsOrder, loadAgentsOrder, setAgentsOrder } from './agents-view-state';
import { openAgentPage } from './agents-page';
import { loadAgentsList } from './catalog-state';
import { setAgentPageOpener, watchAgents } from './session-agent';
import { InstructionsTab } from './InstructionsTab';
import { loadDrafts } from './instructions-draft';
import { MemoryTab } from './MemoryTab';
import { OverviewTab } from './OverviewTab';
import { SessionsTab } from './SessionsTab';
import { SettingsTab } from './SettingsTab';
import { SkillsTab } from './SkillsTab';
import { TrialsTab } from './TrialsTab';

const TABS: readonly AgentTab[] = [
  { id: 'overview', label: 'Overview', order: 10, View: OverviewTab },
  { id: 'instructions', label: 'Instructions', order: 20, View: InstructionsTab },
  { id: 'memory', label: 'Memory', order: 30, figure: (row) => row.figures.memory, View: MemoryTab },
  { id: 'skills', label: 'Skills', order: 40, figure: (row) => row.figures.skills, View: SkillsTab },
  { id: 'actions', label: 'Actions', order: 50, figure: (row) => row.figures.actions, View: ActionsTab },
  { id: 'trials', label: 'Trials', order: 55, View: TrialsTab },
  { id: 'sessions', label: 'Sessions', order: 60, figure: (row) => row.figures.sessions, View: SessionsTab },
  { id: 'settings', label: 'Settings', order: 70, View: SettingsTab },
];

/** The order combo of the list, beside the search field. */
function wireOrderCombo(combo: HTMLElement | null): void {
  if (!(combo instanceof HTMLSelectElement)) return;
  combo.value = agentsOrder.get();
  combo.addEventListener('change', () => setAgentsOrder(combo.value));
}

/** The session rows carry their agent's name (search, Group by): they are read again when one is renamed or deleted. */
function followNames(): void {
  let known = '';
  agentsData.subscribe(() => {
    const { status, rows } = agentsData.get();
    if (status !== 'ready') return;
    const names = JSON.stringify(Object.fromEntries(rows.map((row) => [row.id, row.name])));
    if (known && names !== known) void loadProjects();
    known = names;
  });
}

export function installAgentProfiles(): void {
  // Every window with a session or an editor can ask an agent.
  installAsk();
  installBranchCheck();
  const hasPage = !(projectWindow() || sessionWindow());
  installLearn(hasPage ? openAgentPage : null);
  if (!hasPage) {
    // Their rows and headers show the mark of each session's agent.
    watchAgents();
    return;
  }
  setAgentPageOpener(openAgentPage);
  installAgentSchedule();
  installUnattended();
  followNames();
  for (const tab of TABS) registerAgentTab(tab);
  loadDrafts();
  loadAgentsOrder();
  loadAgentsList();
  syncAgentActions();
  installActionShortcuts();
  // A notification about an agent was clicked: `<id>/<tab>` of its page.
  window.api.onOpenAgentPage((target) => {
    if (openedSummary(target)) return;
    const [id, tab] = target.split('/');
    openAgentPage(String(id), tab);
  });
  wireOrderCombo(pageElement('agents-order-select'));
  mountIsland(el('agentsContent'), <AgentList />, { sync: true });
  mountIsland(el('agentViewerBody'), <AgentPage />, { sync: true });
}
