// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of an agent list the tools of each part of Axiboard (getAgentToolSets): the names from agent-toolsets.ts,
// and what each does from the description the sessions are given.

import { AGENT_TOOL_GROUPS } from '../../../shared/src/agent-profile';
import type { AgentToolSet } from '../../common/ipc/agents-guide-api';
import { present } from '../../common/present';
import type { IpcMainLike } from '../ipc/handler-types';
import { QUEUE_TOOLS } from '../merge-queue/session-tools';
import { SCREEN_TOOLS } from '../screen/screen-tools';
import { TOOLS } from '../session-control-tools';
import { WORKBOARD_TOOLS } from '../workboard/tools-schema';
import { AGENT_TOOLS } from './agent-tools';
import { toolsOfSet } from './agent-toolsets';
import { WAIT_TOOL } from './wait-tools';

const firstSentence = (description: string): string => description.replace(/(?<=\.)\s[^]*$/, '');

export function agentToolSets(): AgentToolSet[] {
  const described = new Map([...TOOLS, ...AGENT_TOOLS, ...SCREEN_TOOLS, ...QUEUE_TOOLS, ...WORKBOARD_TOOLS, WAIT_TOOL].map(({ name, description }) => [name, firstSentence(description)]));
  return AGENT_TOOL_GROUPS.map((group) => ({ group, tools: toolsOfSet(group).map((name) => ({ name, what: present(described.get(name), `description of ${name}`) })) }));
}

export function registerAgentToolSets(ipcMain: Pick<IpcMainLike, 'handle'>): void {
  ipcMain.handle('get-agent-tool-sets', () => agentToolSets());
}
