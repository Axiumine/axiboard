// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents: enter opens one, "/" searches them.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { List, Message, State } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { useAgents } from './data';
import { archiveAgent, createAgent, deleteAgent, duplicateAgent, moveAgent, newSessionWith, openAgent, setDefault, type AgentDeps } from './list-actions';
import { agentRow, mayStartSessions, plural } from './model';

function itemKeys(deps: AgentDeps, agent: AgentProfileRow, agents: readonly AgentProfileRow[]): KeyBinding[] {
  const starts = mayStartSessions(agent) ? [{ key: 's', label: 'new session', run: () => newSessionWith(deps, agent.id) }] : [];
  return [
    ...starts,
    { key: 'd', label: 'duplicate', run: () => void duplicateAgent(deps, agent.id) },
    { key: 'a', label: agent.status === 'archived' ? 'restore' : 'archive', run: () => void archiveAgent(deps, agent) },
    { key: 'delete', label: 'delete', run: () => void deleteAgent(deps, agent) },
    { key: 'shift+up', label: 'move', run: () => void moveAgent(deps, agents, { id: agent.id, by: -1 }) },
    { key: 'shift+down', label: 'move', run: () => void moveAgent(deps, agents, { id: agent.id, by: 1 }) },
  ];
}

function Body({ agents, focused, deps }: Readonly<{ agents: readonly AgentProfileRow[]; focused: boolean; deps: AgentDeps }>): ReactNode {
  const { projects } = useLiveSessions();
  const [archived, setArchived] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const shown = agents.filter((agent) => archived || agent.status === 'active');
  const current = shown.find((agent) => agent.id === selected) ?? shown[0];
  useKeys(focused, [
    { key: 'n', label: 'new', run: () => void createAgent(deps) },
    { key: 'v', label: archived ? 'hide archived' : 'show archived', run: () => setArchived((was) => !was) },
    ...(current ? [...itemKeys(deps, current, agents), { key: 'p', label: 'default for…', run: () => void setDefault(deps, current, projects) }] : []),
  ]);
  const hidden = agents.length - shown.length;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={[plural(shown.length, 'agent'), hidden ? `${hidden} archived` : ''].filter(Boolean).join(' · ')} />
      <List items={shown} keyOf={(agent) => agent.id} row={agentRow} textOf={(agent) => `${agent.name} ${agent.role} ${agent.cli}`} focused={focused} onSelect={(agent) => setSelected(agent.id)} onOpen={(agent) => openAgent(deps, agent.id)} filterable empty="No agents yet. n makes one." />
    </box>
  );
}

export function AgentsView({ focused }: ViewProps): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const loaded = useAgents();
  const deps: AgentDeps = { link, dialogs, navigation, reload: loaded.reload };
  return <State of={loaded}>{(agents) => <Body agents={agents} focused={focused} deps={deps} />}</State>;
}
