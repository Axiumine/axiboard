// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "See the exact text" (getAgentContext): the text a new session of an agent would be told in a project. The request
// comes from a page and is checked here; a wrong one, or a failure, is answered with `{ error }`.

import { AGENT_MEMORY_BUDGET } from '../../../shared/src/agent-knowledge';
import type { AgentProfile } from '../../../shared/src/agent-profile';
import { messageOf } from '../../common/unknown-values';
import type { IpcMainLike } from '../ipc/handler-types';
import { agentContext } from './agent-context';
import type { AgentKnowledge } from './agent-launch-types';

const MAX_ID = 200;

export interface AgentContextDeps {
  profile: (id: string) => AgentProfile | null;
  knowledge: () => AgentKnowledge | undefined;
}

function idOf(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > MAX_ID) throw new Error('This is not an id.');
  return value;
}

function contextFor({ profile, knowledge }: AgentContextDeps, id: string, projectId: string | null): { text: string; memoryUsed: number; memoryBudget: number } {
  const agent = profile(id);
  if (!agent) throw new Error('There is no such agent.');
  const known = knowledge();
  const skillFolder = known?.skillFolder(agent) ?? null;
  const recent = known?.recent(id, projectId, '') ?? [];
  const context = agentContext({ profile: agent, memory: known?.memory(id, projectId) ?? [], skills: known?.skills(id) ?? [], skillFolder, recent });
  return { ...context, memoryBudget: AGENT_MEMORY_BUDGET };
}

export function registerAgentContext(ipcMain: Pick<IpcMainLike, 'handle'>, deps: AgentContextDeps): void {
  ipcMain.handle('get-agent-context', (_event: unknown, id: unknown, projectId: unknown) => {
    try {
      return contextFor(deps, idOf(id), projectId === null ? null : idOf(projectId));
    } catch (err) {
      return { error: messageOf(err) };
    }
  });
}
