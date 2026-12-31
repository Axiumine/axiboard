// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of Ask an agent in a menu: the agents that can answer, and the dialog to choose another. A terminal, the
// chat and the header of a session show the same ones.
import { PICONS } from '../../ui/icons';
import type { MenuEntry, MenuItem } from '../../ui/menu-model';
import { agentMenuRows } from './agent-menu';
import { startableAgents } from './agent-start';
import { agentsData } from './agents-view-state';
import { openAskDialog, type AskDialogRequest } from './ask-dialog';

/** The agents a menu names; the dialog has the others. */
const MOST = 6;

export function askAgentEntries(request: AskDialogRequest): MenuEntry[] {
  const agents = startableAgents(agentsData.get().rows).slice(0, MOST);
  const rows = agentMenuRows(agents, (agent) => void openAskDialog({ ...request, profileId: agent.id }));
  const other = { label: agents.length ? 'Choose another…' : 'Ask an agent…', icon: PICONS.search(13), onClick: () => void openAskDialog(request) };
  return rows.length ? [...rows, { sep: true }, other] : [other];
}

/** "Ask an agent", with the agents in its submenu. */
export function askMenuItem(request: AskDialogRequest): MenuItem {
  return { label: 'Ask an agent', icon: PICONS.messages(13), submenu: askAgentEntries(request) };
}
