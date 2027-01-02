// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the palette offers of the agents: go to one, start a session with it, run one of its actions.
import type { Project } from '@axiboard/shared/remote/dto';
import { runAction } from './agent-action';
import { startTarget } from './complete-target';
import type { ViewTarget } from './contract';
import { useLoaded, useShell } from './hooks';
import type { Command } from './palette-model';

/** `here` is where the user is: a session starts there, and an action runs on its project and its session. */
export function useAgentCommands(projects: readonly Project[], here: ViewTarget): Command[] {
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
  const startable = agents.filter((agent) => agent.approved);
  const names = new Map(startable.map((agent) => [agent.id, agent.name]));
  const asking = startable.length ? [{ id: 'agent-ask', label: 'Ask an agent about a text', group: 'Agent', run: () => navigation.open('agents.ask', startTarget(here)) }] : [];
  return [
    ...asking,
    ...agents.map((agent) => ({ id: `agent:${agent.id}`, label: agent.name, group: 'Go to agent', run: () => navigation.open('agents.page', { focusOn: { id: agent.id } }) })),
    ...startable.map((agent) => ({ id: `agent-new:${agent.id}`, label: `New session with ${agent.name}`, group: 'Agent', run: () => navigation.open('sessions.new', { ...startTarget(here), focusOn: { agent: agent.id } }) })),
    ...actions.flatMap((action) => {
      const name = names.get(action.profileId);
      return name === undefined ? [] : [{ id: `agent-action:${action.id}`, label: action.name, group: `Action · ${name}`, run: () => void runAction({ dialogs, navigation, projects, here }, action) }];
    }),
  ];
}
