// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the map of the sessions needs and the lists do not say (shared/src/session-map): the questions to agents, the files and
// the pages of the sessions, and where each one comes from.

import type Database from 'better-sqlite3';
import type { SessionMapAnswer } from '../../../shared/src/session-map/types';
import { isList } from '../../common/unknown-values';
import { AgentAsks } from '../agents/asks';
import { createAgentTables } from '../agents/schema';
import { addSink } from '../broadcast';
import { cameFrom, filesMade, modelsOf, titlesOf } from '../session-map/made';
import type { SessionPages } from '../session-map/pages';
import type { IpcMainLike } from './handler-types';

export interface SessionMapDeps {
  database: Database.Database;
  pages: Pick<SessionPages, 'list'>;
}

const idsIn = (value: unknown): string[] => (isList(value) ? value.filter((id) => typeof id === 'string') : []);

export function register(ipcMain: IpcMainLike, { database, pages }: SessionMapDeps): void {
  createAgentTables(database);
  const asks = new AgentAsks(database);
  /** `sessionIds`: the sessions on the map. `missing`: those that started others and are in no list. */
  ipcMain.handle('get-session-map', async (_event: unknown, sessionIds: unknown, missing: unknown): Promise<SessionMapAnswer> => {
    const ids = idsIn(sessionIds);
    const shown = new Set(ids);
    const served = await pages.list();
    return {
      questions: asks.list(),
      things: [...served.filter(({ sessionId }) => shown.has(sessionId)), ...filesMade(database, ids)],
      from: cameFrom(database),
      models: modelsOf(database, ids),
      titles: titlesOf(database, idsIn(missing)),
    };
  });
  addSink((channel, [oldId, newId]) => {
    if (channel === 'session-detected' || channel === 'session-forked') asks.rekey(String(oldId), String(newId));
  });
}
