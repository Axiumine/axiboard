// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the palette offers of the agents: go to one, start a session with it, run one of its actions.
import type { Project } from '@axiboard/shared/remote/dto';
import { runAction } from './agent-action';
import { useLoaded, useShell } from './hooks';
import type { Command } from './palette-model';

export function useAgentCommands(projects: readonly Project[]): Command[] {
  const { dialogs, navigation } = useShell();
  const loaded = useLoaded(
    'palette-agents',
    async (link) => {
      if (!link.has('get-agents')) return { agents: [], actions: [] };
      const [agents, actions] = await Promise.all([link.computer('get-agent-profiles'), link.computer('get-agent-actions', null)]);
      return { agents: agents.filter((agent) => agent.status === 'active'), actions };
    },
    ['agent-profiles-changed'],
  );
  const { agents = [], actions = [] } = loaded.data ?? {};
  const names = new Map(agents.map((agent) => [agent.id, agent.name]));
  const startable = agents.filter((agent) => agent.approved);
  const startableIds = new Set(startable.map((agent) => agent.id));
  const asking = startable.length ? [{ id: 'agent-ask', label: 'Ask an agent about a text', group: 'Agent', run: () => navigation.open('agents.ask', {}) }] : [];
  return [
    ...asking,
    ...agents.map((agent) => ({ id: `agent:${agent.id}`, label: agent.name, group: 'Go to agent', run: () => navigation.open('agents.page', { focusOn: { id: agent.id } }) })),
    ...startable.map((agent) => ({ id: `agent-new:${agent.id}`, label: `New session with ${agent.name}`, group: 'Agent', run: () => navigation.open('sessions.new', { focusOn: { agent: agent.id } }) })),
    ...actions.filter((action) => startableIds.has(action.profileId)).map((action) => ({ id: `agent-action:${action.id}`, label: action.name, group: `Action · ${names.get(action.profileId) ?? ''}`, run: () => void runAction({ dialogs, navigation, projects }, action) })),
  ];
}
