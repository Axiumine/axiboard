// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent profiles (agents/), put together from what main.ts has: their store on the app's database, the changes
// the windows ask, and what they read of the sessions that are open. What goes with a deleted project is in
// maintenance/project-data.ts.

import { randomUUID } from 'node:crypto';
import type { AgentCli } from '../../../shared/src/agent-profile';
import { AGENT_CLIS } from '../../../shared/src/agent-profile';
import { workChoice } from '../../../shared/src/settings-work';
import { fieldsOf } from '../../common/unknown-values';
import { registerAgents } from '../agents/ipc';
import { AgentProfiles } from '../agents/service';
import type { OpenSession } from '../agents/figures';
import { AgentStore } from '../agents/store';
import type { IpcMainLike } from '../ipc/handler-types';
import type { DbModule } from '../main-types';
import { sessionTitle } from '../session-title';

/** What is read of a session that is open (main.ts's activeSessions). */
export interface AgentLiveSession {
  exited?: boolean;
  realSessionId?: string | undefined;
  _titleAttention?: boolean;
  _needsAttention?: boolean;
  _cliTitle?: string | null;
}

export interface AgentsWiringDeps {
  ipcMain: Pick<IpcMainLike, 'handle'>;
  db: Pick<DbModule, 'database' | 'getSetting' | 'getMeta' | 'getCachedSessionInfo' | 'getProject' | 'getTrack'>;
  activeSessions: ReadonlyMap<string, AgentLiveSession>;
  emit: (channel: string, ...args: unknown[]) => void;
  isCliEnabled: (cli: string) => boolean;
  isClaudeAccount: (id: string) => boolean;
  /** The lists of the scheduled tasks are read again. */
  schedulesChanged: () => void;
}

/** The CLI the user's sessions start with when the settings name one, else the first that is on. */
function defaultCliOf({ db, isCliEnabled }: Pick<AgentsWiringDeps, 'db' | 'isCliEnabled'>): AgentCli {
  const { provider } = workChoice('workSessions', fieldsOf(db.getSetting('global')));
  const chosen = AGENT_CLIS.find((cli) => cli === provider && isCliEnabled(cli));
  return chosen ?? AGENT_CLIS.find((cli) => isCliEnabled(cli)) ?? 'claude';
}

/** The sessions that run, each by the id its conversation has. */
function openSessions(active: ReadonlyMap<string, AgentLiveSession>): OpenSession[] {
  return [...active].filter(([, session]) => !session.exited).map(([id, session]) => ({ sessionId: session.realSessionId || id, attention: !!(session._titleAttention || session._needsAttention) }));
}

export function createAgents(deps: AgentsWiringDeps): AgentProfiles {
  const { db, activeSessions, emit, isCliEnabled, isClaudeAccount, schedulesChanged } = deps;
  const agents = new AgentProfiles({
    store: new AgentStore(db.database),
    defaultCli: () => defaultCliOf(deps),
    isCliEnabled,
    isClaudeAccount,
    openSessions: () => openSessions(activeSessions),
    titleOf: (sessionId) => sessionTitle({ meta: db.getMeta(sessionId), row: db.getCachedSessionInfo(sessionId), live: activeSessions.get(sessionId) }),
    projectExists: (projectId) => db.getProject(projectId) !== null,
    projectOfTrack: (trackId) => db.getTrack(trackId)?.projectId ?? null,
    emit,
    schedulesChanged,
    now: () => new Date().toISOString(),
    newId: () => randomUUID(),
  });
  registerAgents(deps.ipcMain, agents);
  return agents;
}
