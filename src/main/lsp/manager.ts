// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// lsp/manager.js — the language servers the editors use, run by the main
// process and spoken to over IPC.
//
// A session is one server process for one window, one project folder and one
// server: the window's editors share it through their LSPClient (the editor's
// add-on, src/renderer/editor/addons/lsp.ts). A second client on the same process
// would break the documents' versions, so another window gets its own.
//
// The manager sits between the client and the server:
// - it completes the client's initialize: the folder as workspace folder, its
//   own process id, the server's initializationOptions, workspace
//   configuration support, and no pull diagnostics (the client only takes the
//   ones the server sends);
// - it answers the server's requests the client does not know
//   (workspace/configuration from the table's settings, capability
//   registrations, progress tokens, workspace folders, refreshes);
// - it follows $/progress for the status bar ("Indexing…") and counts the
//   open documents: a server with none left stops after IDLE_MS;
// - at most MAX_SERVERS run together (the least recently used idle one makes
//   room); a server that exits on its own starts again, up to CRASH_LIMIT
//   times in CRASH_WINDOW_MS, after which it waits for a Restart.
//
// Events to the window that owns a session: send(ownerId, 'lsp-message',
// sessionId, json) and send(ownerId, 'lsp-state', sessionId, { state, message }).
// States: starting, ready, indexing, restarted (the client connects again),
// error, stopped. With the app's "Language servers" switched off (`isOn`),
// nothing starts.

import childProcess from 'child_process';

import type { LspSessionInfo, LspState, Session } from './session';
import { STOP_GRACE_MS, type LspContext, type LspManagerOptions, type LspUnavailable } from './manager-context';
import { setState } from './manager-report';
import { attempt, cancelIdle, stopSession } from './manager-stop';
import { fromClient } from './manager-messages';
import { start } from './manager-process';
import { open } from './manager-open';

export { IDLE_MS, MAX_SERVERS, CRASH_LIMIT, CRASH_WINDOW_MS } from './manager-context';
export type { ProjectServersLike, LspManagerOptions, LspUnavailable } from './manager-context';
export { settingsSection, completeInitialize, answerServerRequest } from './manager-protocol';
export type { RpcParams, RpcMessage } from './manager-protocol';

export interface LspSessionSummary {
  sessionId: string;
  ownerId: number;
  serverId: string;
  folder: string;
  state: LspState;
  openDocs: number;
}

export interface LspManager {
  open(args: { ownerId: number; filePath: string }): Promise<LspSessionInfo | LspUnavailable>;
  fromClient(ownerId: number, sessionId: string, text: string): void;
  close(ownerId: number, sessionId: string): Promise<void>;
  restart(ownerId: number, sessionId: string): Promise<{ error: string } | { ok: true }>;
  closeOwner(ownerId: number): Promise<unknown[]>;
  stopAll(timeoutMs?: number): Promise<unknown>;
  killAll(): void;
  list(): LspSessionSummary[];
  sessionFor(id: string): unknown;
}

function owned(ctx: LspContext, ownerId: number, sessionId: string): Session | null {
  const s = ctx.sessions.get(sessionId);
  return s && s.ownerId === ownerId ? s : null;
}

/** The window's client is done with the session: stop its server. */
function close(ctx: LspContext, ownerId: number, sessionId: string): Promise<void> {
  const s = owned(ctx, ownerId, sessionId);
  return s ? stopSession(ctx, s, 'Closed') : Promise.resolve();
}

/** Start a session's server again (after it gave up, or on request): the client connects again. */
async function restart(ctx: LspContext, ownerId: number, sessionId: string): Promise<{ error: string } | { ok: true }> {
  const s = owned(ctx, ownerId, sessionId);
  if (!s) return { error: 'No such language server' };
  s.crashes = [];
  if (s.child) {
    const child = s.child;
    s.child = null; // its exit is not a crash
    attempt(() => child.kill());
  }
  await start(ctx, s);
  setState(ctx, s, 'restarted', 'Started again');
  return { ok: true };
}

/** A window closed: stop its servers. */
function closeOwner(ctx: LspContext, ownerId: number): Promise<unknown[]> {
  return Promise.all([...ctx.sessions.values()].filter(s => s.ownerId === ownerId).map(s => stopSession(ctx, s, 'Window closed')));
}

/** The app quits: stop every server, waiting at most `timeoutMs`. */
function stopAll(ctx: LspContext, timeoutMs = STOP_GRACE_MS * 2 + 500): Promise<unknown> {
  const { setTimer } = ctx;
  const all = Promise.all([...ctx.sessions.values()].map(s => stopSession(ctx, s, 'Quit')));
  return Promise.race([all, new Promise<void>(r => setTimer(r, timeoutMs))]);
}

/** The app is going: kill what is left at once (stopAll's timers may not run any more). */
function killAll(ctx: LspContext): void {
  for (const s of ctx.sessions.values()) {
    s.stopping = true;
    cancelIdle(ctx, s);
    const { child } = s;
    if (child) attempt(() => child.kill('SIGTERM'));
  }
}

function list(ctx: LspContext): LspSessionSummary[] {
  return [...ctx.sessions.values()].map(s => ({ sessionId: s.id, ownerId: s.ownerId, serverId: s.server.id, folder: s.folder, state: s.state, openDocs: s.openDocs.size }));
}

function contextOf({
  projectServers, locate, send, log = console, dataDir, isOn = () => true,
  spawn = childProcess.spawn, env = () => Promise.resolve(process.env), platform = process.platform,
  now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout,
}: LspManagerOptions): LspContext {
  return {
    projectServers, locate, send, log, dataDir, isOn, spawn, env, platform, now, setTimer, clearTimer,
    sessions: new Map(),
    opening: new Map(),
    nextId: 1,
    logBudget: { minute: 0, lines: 0 },
  };
}

export function createLspManager(options: LspManagerOptions): LspManager {
  const ctx = contextOf(options);
  return {
    open: (args) => open(ctx, args),
    fromClient: (ownerId, sessionId, text) => fromClient(ctx, ownerId, sessionId, text),
    close: (ownerId, sessionId) => close(ctx, ownerId, sessionId),
    restart: (ownerId, sessionId) => restart(ctx, ownerId, sessionId),
    closeOwner: (ownerId) => closeOwner(ctx, ownerId),
    stopAll: (timeoutMs) => stopAll(ctx, timeoutMs),
    killAll: () => killAll(ctx),
    list: () => list(ctx),
    sessionFor: (id) => ctx.sessions.get(id) || null,
  };
}
