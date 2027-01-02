// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the manager (manager.ts) finds the server for a file a window opens: the one that runs, or a new one.

import { installLine, serverForFile } from './servers';
import type { ServerDef } from './servers';
import { describeSession, newSession, type LspSessionInfo, type Place } from './session';
import { MAX_SERVERS, type LspContext, type LspUnavailable, type Opened } from './manager-context';
import { stopSession } from './manager-stop';
import { start } from './manager-process';

interface Request {
  key: string;
  server: ServerDef;
  place: Place;
  ownerId: number;
}

/** Room for one more server: stop the least recently used idle one when MAX_SERVERS run. */
function makeRoom(ctx: LspContext): boolean {
  const running = [...ctx.sessions.values()].filter((s) => !s.stopping);
  if (running.length < MAX_SERVERS) return true;
  // A server whose start is in progress is not idle: a window is about to use it.
  const oldest = running
    .filter((s) => s.openDocs.size === 0 && !ctx.opening.has(s.key))
    .sort((a, b) => a.lastUsed - b.lastUsed)
    .at(0);
  if (!oldest) return false;
  void stopSession(ctx, oldest, 'Closed to make room for another language server');
  return true;
}

async function launch(ctx: LspContext, { key, server, place, ownerId }: Request): Promise<Opened> {
  const { locate } = ctx;
  const located = await locate(server, { root: place.folder, dataDir: ctx.dataDir });
  if (!located) return 'not-installed';
  if (!makeRoom(ctx)) return 'too-many';
  const s = newSession({ id: `lsp-${ctx.nextId++}`, key, ownerId, server, located, now: ctx.now() }, place);
  ctx.sessions.set(s.id, s);
  await start(ctx, s);
  return s;
}

/** The session for `key`: the one that runs, or a new one. Windows that ask together share one start. */
function obtain(ctx: LspContext, request: Request): Promise<Opened> {
  const { key } = request;
  const starting = ctx.opening.get(key);
  if (starting) return starting;
  const existing = [...ctx.sessions.values()].find((s) => s.key === key && !s.stopping);
  if (existing) {
    existing.lastUsed = ctx.now();
    return Promise.resolve(existing);
  }
  const flight = launch(ctx, request).finally(() => ctx.opening.delete(key));
  ctx.opening.set(key, flight);
  return flight;
}

/**
 * A server for `filePath` in the window `ownerId`: the session to connect to
 * ({ sessionId, serverId, languageId, rootUri, timeout … }) or why there is none
 * ({ unavailable: 'no-server' | 'switched-off' | 'outside-project' | 'off' | 'not-installed' | 'too-many', … }).
 */
export async function open(ctx: LspContext, { ownerId, filePath }: { ownerId: number; filePath: string }): Promise<LspSessionInfo | LspUnavailable> {
  if (!ctx.isOn()) return { unavailable: 'switched-off' };
  const match = serverForFile(filePath);
  if (!match) return { unavailable: 'no-server' };
  const { server, languageId } = match;
  const base = { serverId: server.id, label: server.label, languageId };
  const place = ctx.projectServers.folderOf(filePath);
  if (!place) return { unavailable: 'outside-project', ...base };
  if (!(await ctx.projectServers.isEnabled(place.projectId, server.id))) return { unavailable: 'off', projectId: place.projectId, ...base };
  const key = `${ownerId}|${server.id}|${place.folder}`;
  const got = await obtain(ctx, { key, server, place, ownerId });
  if (got === 'too-many') return { unavailable: got, projectId: place.projectId, ...base };
  if (got !== 'not-installed') return describeSession(got, languageId);
  // Every server has a command to try.
  const [preferred] = server.commands;
  return { unavailable: got, projectId: place.projectId, install: installLine(server.install), command: preferred.bin, ...base };
}
