// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's one MCP session with codebase-memory-mcp (CBM).
//
// CBM speaks MCP over stdio: JSON-RPC 2.0, one message per line. A session is
// a small client process (~5 MB); the indexing and the graph live in CBM's
// daemon, which every CBM process of the user shares (the agents' sessions
// too). The session starts on the first call and stays up until the app
// quits; when it dies, the next call starts it again, unless it keeps dying,
// and then it waits for reset(). A call that times out is only rejected: CBM
// answers one request at a time, so a busy session says nothing. One that said
// nothing at all for minutes while it owed an answer is ended (cbm-liveness.ts),
// and reset() ends it whenever the user asks (Restart).
//
// The tools' input schemas are read once per session (tools/list): a call
// keeps only the arguments its tool declares (some refuse any other), and asks
// for `format: "json"` where the tool has it. The answer is its
// structuredContent, or its text parsed as JSON. A tool that reports an error
// (isError) rejects with a CbmError of code 'cbm-tool-error' and CBM's words.

import { argumentsFor, CbmError, PROTOCOL_VERSION, promptText, toolResult } from './cbm-client-protocol';
import { rawRequest } from './cbm-client-rpc';
import { createSession, endHung, endSession, failPending, findBinaryOf, statusOf, stopProcess, type CbmClientOptions, type CbmProcess, type FoundBinary, type Session } from './cbm-client-session';
import { startSession } from './cbm-client-start';

// This file stays CommonJS: what it exports is nothing anyone reads here.
declare const module: { exports: unknown };

interface RequestOptions {
  timeoutMs?: number;
  /** The call asks after an index job the app follows: while such calls are made, the session may be busy with the job for long. */
  job?: boolean;
}

async function ensure(session: Session): Promise<CbmProcess> {
  if (session.child && session.serverInfo && session.liveness.hung()) endHung(session, session.child);
  if (session.child && session.serverInfo) return session.child;
  if (session.starting) return session.starting;
  if (session.halted) throw new CbmError(session.lastError || 'codebase-memory-mcp keeps stopping', 'cbm-halted');
  session.starting = startSession(session).finally(() => {
    session.starting = null;
  });
  return session.starting;
}

async function request(session: Session, method: string, params: unknown, { timeoutMs = session.settings.callTimeoutMs, job = false }: RequestOptions = {}): Promise<unknown> {
  const proc = await ensure(session);
  if (job) session.liveness.job();
  return rawRequest(session, proc, { method, params, timeoutMs });
}

/**
 * Look for the binary again; when it changed (an update, a download), the
 * running session stops and the next call starts the new one.
 */
function refresh(session: Session, { fresh = false }: { fresh?: boolean } = {}): FoundBinary | null {
  const found = findBinaryOf(session, { fresh });
  const { child, binary } = session;
  if (child && (!found || found.path !== binary?.path || found.version !== binary.version)) {
    endSession(session, child, new CbmError('codebase-memory-mcp changed; ask again', 'cbm-restarting'));
  }
  return found;
}

/** Start again after repeated crashes or a fixed install: the session ends, busy or not, and the next call starts a new one. */
function reset(session: Session): void {
  session.halted = false;
  session.crashes = [];
  session.lastError = null;
  session.located = null;
  refresh(session, { fresh: true });
  if (session.child) endSession(session, session.child, new CbmError('codebase-memory-mcp was restarted; ask again', 'cbm-restarting'));
}

function stop(session: Session): void {
  const proc = session.child;
  session.serverInfo = null;
  failPending(session, new CbmError('codebase-memory-mcp was stopped', 'cbm-stopped'));
  stopProcess(session, proc);
}

/**
 * `locate()` gives the binary to run ({ path, version, ok } or null), `env()`
 * the environment for it, `cwd` its folder (or a function giving it, asked at
 * each start). `spawnImpl` is replaced in tests.
 */
function createCbmClient(options: CbmClientOptions) {
  const session = createSession(options);
  const { events } = session;

  /** Call a tool; resolves to its JSON answer. */
  async function call(tool: string, args: Record<string, unknown> = {}, opts: RequestOptions = {}): Promise<unknown> {
    await ensure(session);
    const result = await request(session, 'tools/call', { name: tool, arguments: argumentsFor(session.schemas.get(tool), args) }, opts);
    return toolResult(result);
  }

  /** A prompt's text: CBM's explore_codebase or review_change_impact. */
  async function prompt(name: string, args: Record<string, unknown> = {}, opts: RequestOptions = {}): Promise<string> {
    return promptText(await request(session, 'prompts/get', { name, arguments: args }, opts));
  }

  return {
    call,
    prompt,
    request: (method: string, params: unknown, opts?: RequestOptions) => request(session, method, params, opts),
    refresh: (opts?: { fresh?: boolean }) => refresh(session, opts),
    reset: () => reset(session),
    stop: () => stop(session),
    status: () => statusOf(session),
    on: events.on.bind(events),
    off: events.off.bind(events),
  };
}

const api = { createCbmClient, toolResult, CbmError, PROTOCOL_VERSION };
module.exports = api;
