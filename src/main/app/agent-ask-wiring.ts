// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask an agent (agents/ask.ts), put together from what main.ts has: the sessions' rows and states, the copy of a
// conversation (app/handoff-wiring.ts) and what types into a session's terminal.

import { randomUUID } from 'node:crypto';
import { registerAsk, type AgentAskDeps, type AskSession } from '../agents/ask';
import { createAskFiles } from '../agents/ask-files';
import type { AgentProfiles } from '../agents/service';
import type { IpcMainLike } from '../ipc/handler-types';
import type { DbModule } from '../main-types';
import type { SessionState } from '../session-states';
import { sessionTitle } from '../session-title';
import type { TranscriptReads } from '../transcript-reads';
import { messagesOf } from '../turn-text';
import { createTypeIntoSession, type TypeIntoSessionDeps } from './terminal-io';

/** The messages read from the end of a transcript to find its last answer. */
const RECENT = 20;

export interface AgentAskWiringDeps {
  ipcMain: Pick<IpcMainLike, 'handle'>;
  db: Pick<DbModule, 'DATA_DIR' | 'getMeta' | 'getCachedSessionInfo' | 'getProject'>;
  agents: Pick<AgentProfiles, 'store'>;
  activeSessions: TypeIntoSessionDeps['activeSessions'];
  /** How the live sessions are now (session-states.ts). */
  states: () => SessionState[];
  delivery: { canSendNow(sessionId: string): string | null; onUserInput(sessionId: string, data: string): void };
  transcripts: Pick<TranscriptReads, 'lastMessages'>;
  writeCopy: AgentAskDeps['writeCopy'];
}

function sessionOf({ db, states }: AgentAskWiringDeps, sessionId: string): AskSession | null {
  const row = db.getCachedSessionInfo(sessionId);
  const live = states().find((state) => state.sessionId === sessionId);
  if (!row && !live) return null;
  const shell = live?.type === 'terminal';
  const cli = shell ? 'terminal' : (row?.runtime ?? live?.runtime ?? 'claude');
  return { cli, title: sessionTitle({ meta: db.getMeta(sessionId), row, live: undefined }), hasConversation: !!row && !shell };
}

async function lastAnswer({ db, transcripts }: AgentAskWiringDeps, sessionId: string): Promise<string> {
  const row = db.getCachedSessionInfo(sessionId);
  if (!row) return '';
  const messages = await transcripts.lastMessages(row, RECENT, (entries, count) => messagesOf(entries, count, row.runtime));
  return messages.findLast((message) => message.role === 'assistant')?.text ?? '';
}

export function wireAgentAsk(deps: AgentAskWiringDeps): void {
  const { ipcMain, db, agents, activeSessions, states, delivery, writeCopy } = deps;
  const { typeIntoSession } = createTypeIntoSession(() => ({ activeSessions }));
  registerAsk(ipcMain, {
    store: agents.store,
    session: (id) => sessionOf(deps, id),
    projectExists: (id) => db.getProject(id) !== null,
    writeCopy,
    files: createAskFiles(db.DATA_DIR),
    randomId: () => randomUUID(),
    lastAnswer: (id) => lastAnswer(deps, id),
    isAtWork: (id) => states().some((state) => state.sessionId === id && !state.exited && (state.busy || state.subagents || state.attention)),
    isReady: (id) => delivery.canSendNow(id) !== 'not-ready',
    type: (id, data) => {
      typeIntoSession(id, data);
      // It is a draft now: a squad's line must not join it (send-now.ts).
      delivery.onUserInput(id, data);
    },
  });
}
