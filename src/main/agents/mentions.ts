// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents and the squads a session may call, as an `@` names them: for the Chat's box and the Commands palette of the computer and
// of a paired device ('get-session-agents'), and for the resources of the sessions' MCP server.

import type { MentionAgent } from '../../../shared/src/agent-mentions';
import type { IpcMainLike } from '../ipc/handler-types';
import type { Asker } from '../merge-queue/session-bridge';
import type { SessionControl } from '../session-control';
import type { AgentsToList } from './agent-list-tool';
import { callableAgents } from './called-agent';

/** The user's first, then the squads, then the ready ones in the order of the catalog. */
export function mentionAgents({ profiles, squads, ready: { areas, agents } }: AgentsToList): MentionAgent[] {
  const areaNames = new Map(areas.map(({ id, name }) => [id, name]));
  const yours = callableAgents(profiles).map(({ slug, name, role }) => ({ slug, name, role }));
  const teams = squads.map(({ id, name, purpose }) => ({ slug: id, name, role: purpose, isSquad: true }));
  return [...yours, ...teams, ...agents.map(({ id, name, role, area }) => ({ slug: id, name, role, area: areaNames.get(area) ?? area }))];
}

type Core = Pick<SessionControl, 'shared'> & { mentionsFor(asker: Asker): Promise<MentionAgent[]> };

/** None for a session that has not Axiboard's tools, or whose agent may not call others. */
export function registerSessionAgents(ipcMain: Pick<IpcMainLike, 'handle'>, control: Core, hasTools: (sessionId: string) => boolean): void {
  ipcMain.handle('get-session-agents', (_event: unknown, sessionId: unknown) => {
    const id = control.shared.live.currentId(String(sessionId));
    return hasTools(id) ? control.mentionsFor({ callerId: id }) : [];
  });
}
