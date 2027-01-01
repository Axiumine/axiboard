// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// agent_brief: what an agent is told, for a session to give to a subagent of its own CLI. The subagent has the model,
// the permissions and the tools of that session, so an agent that has limits of its own is not lent this way: it would
// lose them. What it learns is not kept, as it has none of the agent's own tools.

import type { AgentProfile } from '../../../shared/src/agent-profile';
import { refuse } from '../session-control-messages';
import { CHANGES, schema, text, type Tool } from '../tool-schema';
import { agentContext } from './agent-context';
import type { AgentProfiles } from './service';

export const briefTool = (slugMax: number): Tool => ({
  name: 'agent_brief',
  description: 'Get the instructions, memory and skills of one of the user\'s agents, to give to a subagent of your own CLI: for short work in this folder that needs no session of its own. For longer work use start_session with "agent".',
  inputSchema: schema({ agent: text('Its slug (list_agents).', { minLength: 1, maxLength: slugMax }) }, ['agent']),
  annotations: CHANGES,
});

export interface AgentBrief {
  agent: string;
  name: string;
  brief: string;
  note: string;
}

const NOTE = 'Give a subagent the whole brief as it is, then the task with all it needs. It works with the model, the permissions and the tools of this session.';

/** An absent permission is "as the folder", so one that is there is the agent's own. */
const hasOwnLimits = ({ permissions, toolGroups }: AgentProfile): boolean => toolGroups !== null || Object.keys(permissions).length > 0;

/** The text of the agent for a subagent of a session in this project. It counts as a use of the agent. */
export function briefOf(agents: Pick<AgentProfiles, 'knowledge' | 'noteUse'>, profile: AgentProfile, projectId: string | null): AgentBrief {
  const { id, slug, name } = profile;
  if (hasOwnLimits(profile)) refuse(`${name} has permissions or a use of Axiboard of its own, which a subagent would not keep. Start it with start_session and "agent": "${slug}".`);
  const { knowledge } = agents;
  const { text: brief } = agentContext({ profile, memory: knowledge.memory(id, projectId), skills: knowledge.skills(id), skillFolder: knowledge.skillFolder(profile), isBrief: true });
  agents.noteUse(id);
  return { agent: slug, name, brief, note: NOTE };
}
