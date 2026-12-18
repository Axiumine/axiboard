// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a new session was started with (app/session-launches.ts): the launches kept in the database come back as the
// app starts, a window that did not start a session asks for its launch, and a window that dismissed its row says so.
// The launch holds the user's first prompt: it goes to a window of this computer only.
import type Database from 'better-sqlite3';
import { createLaunchStore } from '../app/session-launch-store';
import { sessionLaunches } from '../app/session-launches';

export interface SessionLaunchesDeps {
  dbModule: { database: Database.Database };
  getCachedSession(sessionId: string): unknown;
  log: { error(...args: unknown[]): void };
}

export function register(ipcMain: { handle(channel: string, listener: (...args: never[]) => unknown): unknown }, ctx: SessionLaunchesDeps): void {
  // main.js's state is read through `ctx`'s getters when a window asks.
  const cached = (sessionId: string): unknown => ctx.getCachedSession(sessionId);
  try {
    sessionLaunches.keepIn(createLaunchStore(ctx.dbModule.database, ctx.log), cached);
  } catch (err) {
    ctx.log.error('[session-launches] they are not kept across a restart', (err as Error).message);
  }
  // What a new session was started with, until it has a transcript: a window that did not start it asks.
  ipcMain.handle('get-session-launch', (_event: unknown, sessionId: unknown) => sessionLaunches.of(sessionId, cached));
  // The user dismissed the row of a session that never started: its launch is not asked for again.
  ipcMain.handle('forget-session-launch', (_event: unknown, sessionId: unknown) => { sessionLaunches.forget(sessionId); });
}
