// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The default agent of a project or of a track: the one New session and the Start menus offer first.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { startableAgents, unavailableChoice } from '@axiboard/shared/agents-actions-start';
import { attempt } from '../../ui/attempt';
import { plainText } from '../../ui/plain-text';
import { ask } from '../agents/data';
import type { Deps } from '../sessions/session-actions';

interface DefaultOf {
  readonly scope: 'project' | 'track';
  /** The project's id or the track's. */
  readonly id: string;
  readonly projectId: string;
}

const noneOf = (scope: DefaultOf['scope']): string => (scope === 'project' ? 'None' : 'Project’s agent');

/** What a row says of the project's default; null while there is no agent to offer, and then there is no row. */
export function defaultAgentText(agents: readonly AgentProfileRow[], chosen: string): string | null {
  const gone = unavailableChoice(agents, chosen);
  if (gone) return gone.label;
  if (!startableAgents(agents).length) return null;
  return agents.find((agent) => agent.id === chosen)?.name ?? noneOf('project');
}

export async function chooseDefaultAgent(deps: Deps, { scope, id, projectId }: DefaultOf): Promise<void> {
  await attempt(deps.dialogs, async () => {
    const [agents, defaults] = await Promise.all([ask(deps.link, 'get-agent-profiles'), ask(deps.link, 'get-agent-defaults', projectId)]);
    const chosen = (scope === 'project' ? defaults.project : defaults.tracks[id]) ?? '';
    const gone = unavailableChoice(agents, chosen);
    // A session may have named an agent.
    const offered = startableAgents(agents).map((agent) => ({ id: agent.id, title: plainText(agent.name) }));
    const choices = [{ id: '', title: noneOf(scope) }, ...(gone ? [{ id: gone.id, title: plainText(gone.label) }] : []), ...offered];
    const picked = await deps.dialogs.pick({ title: 'Default agent', choices, initial: chosen });
    if (picked === null) return;
    await ask(deps.link, 'set-agent-default', scope, id, picked || null);
    deps.reload();
  });
}
