// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a row of the Used and Catalog lists opens, and the keys it offers.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import type { Project } from '@axiboard/shared/remote/dto';
import type { KeyBinding } from '../../ui/contract';
import { newSessionFromCatalog, customizeFromCatalog } from './catalog-actions';
import { archiveAgent, deleteAgent, duplicateAgent, moveAgent, newSessionWith, openAgent, setDefault, type AgentDeps } from './list-actions';
import { mayStartSessions } from './model';
import type { RosterRow } from './roster';

export interface RowDeps extends AgentDeps {
  readonly agents: readonly AgentProfileRow[];
  readonly projects: readonly Project[];
  /** The list shows the user's own order, which the arrows change. */
  readonly movable: boolean;
  readonly toggleDrawer: (id: string) => void;
  readonly toggleFold: (id: string) => void;
}

export function openRow(deps: RowDeps, row: RosterRow): void {
  const { navigation } = deps;
  if (row.kind === 'agent') openAgent(deps, row.agent.id);
  else if (row.kind === 'ready') navigation.open('agents.catalog', { focusOn: { id: row.agent.id } });
  else if (row.kind === 'fold') deps.toggleFold(row.id);
  else if (row.kind === 'session') navigation.open(row.session.running ? 'terminal.live' : 'sessions.chat', { sessionId: row.session.sessionId });
  else if (row.kind === 'more') navigation.open('agents.page', { focusOn: { id: row.agentId, tab: 'sessions' } });
}

function moveKeys(deps: RowDeps, { id }: AgentProfileRow): KeyBinding[] {
  if (!deps.movable) return [];
  return [
    { key: 'shift+up', label: 'move', run: () => void moveAgent(deps, deps.agents, { id, by: -1 }) },
    { key: 'shift+down', label: 'move', run: () => void moveAgent(deps, deps.agents, { id, by: 1 }) },
  ];
}

function agentKeys(deps: RowDeps, agent: AgentProfileRow): KeyBinding[] {
  const starts = mayStartSessions(agent) ? [{ key: 's', label: 'new session', run: () => newSessionWith(deps, agent.id) }] : [];
  return [
    ...starts,
    { key: 'space', label: 'sessions', run: () => deps.toggleDrawer(agent.id) },
    { key: 'd', label: 'duplicate', run: () => void duplicateAgent(deps, agent.id) },
    { key: 'a', label: agent.status === 'archived' ? 'unarchive' : 'archive', run: () => void archiveAgent(deps, agent) },
    { key: 'delete', label: 'delete', run: () => void deleteAgent(deps, agent) },
    { key: 'p', label: 'default for…', run: () => void setDefault(deps, agent, deps.projects) },
    ...moveKeys(deps, agent),
  ];
}

export function rowKeys(deps: RowDeps, row: RosterRow | undefined): KeyBinding[] {
  if (row?.kind === 'agent') return agentKeys(deps, row.agent);
  if (row?.kind === 'fold') return [{ key: 'space', label: row.open ? 'close' : 'open', run: () => deps.toggleFold(row.id) }];
  if (row?.kind !== 'ready') return [];
  const { id } = row.agent;
  return [
    { key: 's', label: 'new session', run: () => void newSessionFromCatalog(deps, id) },
    { key: 'c', label: 'customize', run: () => void customizeFromCatalog(deps, id) },
  ];
}
