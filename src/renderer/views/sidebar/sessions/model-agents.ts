// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "By agent": every session under the agent it is of, each naming its folder, and those of no agent last.
import { byAgent } from '../../../../../shared/src/one-list';
import { timeOf } from '../../../ui/utils';
import { flatSessionsFolder, sessionFolderLabel } from '../session-list';
import type { SidebarFolder, SidebarSession } from '../types';
import { env } from './env';
import { inSavedOrder } from './model-folders';
import { collectKeys, processProjectSessions, sessionsList, staleList } from './model';
import type { AgentData, SessionsModel } from './model-types';

/** The place of an agent in the saved order. */
const orderKey = (agentId: string | null): string => `agent:${agentId ?? ''}`;

/** The id of its group: also the key of its header and of its list. */
const groupId = (agentId: string | null): string => (agentId === null ? 'no-agent' : 'agent-' + agentId.replace(/[^a-zA-Z0-9_-]/g, '_'));

const newestFirst = (a: SidebarSession, b: SidebarSession): number => timeOf(b.modified).getTime() - timeOf(a.modified).getTime();

type AgentFolder = SidebarFolder & {
  agentId: string | null;
  name: string;
};

/** An agent and its sessions as a folder is: what the filters, the order and the cut work on. */
function agentFolders(projects: SidebarFolder[]): AgentFolder[] {
  const { sessions, folderLabels } = flatSessionsFolder(projects, sessionFolderLabel);
  return byAgent([...sessions].sort(newestFirst)).map(({ agentId, name, sessions: own }) => ({ projectPath: orderKey(agentId), sessions: own, agentId, name, ...(folderLabels && { folderLabels }) }));
}

/** The agents where they stood, as the folders do; the sessions of no agent at the end, whatever came later. */
function inOrder(folders: AgentFolder[], resort: boolean | undefined): AgentFolder[] {
  const named = folders.filter(({ agentId }) => agentId !== null);
  return [...inSavedOrder(named, env.sortedOrder, resort), ...folders.filter(({ agentId }) => agentId === null)];
}

/** What the list by agent shows, with the sessions that the filters leave. */
export function agentsModel(projects: SidebarFolder[], resort: boolean | undefined): SessionsModel {
  const sortedOrder: SessionsModel['sortedOrder'] = [];
  const shown: SidebarSession[] = [];
  const agents: AgentData[] = [];
  for (const folder of inOrder(agentFolders(projects), resort)) {
    const result = processProjectSessions(folder, resort);
    if (!result) continue;
    sortedOrder.push(result.sortOrderEntry);
    shown.push(...result.filtered);
    const id = groupId(folder.agentId);
    agents.push({ id, agentId: folder.agentId, name: folder.name, collapsed: staleList(result.filtered), list: sessionsList(id, 'agent', result.visible, result.older) });
  }
  return { folders: null, flat: null, agents, sortedOrder, shown, ...collectKeys({ folders: null, flat: null, agents }) };
}
