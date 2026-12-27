// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The messages that pass through the manager (manager.ts) between a window's client and its language server.

import type { Session } from './session';
import type { LspContext } from './manager-context';
import { answerServerRequest, completeInitialize, type RpcMessage, type RpcParams } from './manager-protocol';
import { logServer, setState, write } from './manager-report';
import { cancelIdle, scheduleIdle } from './manager-stop';

/** The message a text holds, or null when it is not one. */
function parsedMessage(text: string): RpcMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  return value && typeof value === 'object' ? value : null;
}

const documentOf = (message: RpcMessage): unknown => message.params && message.params.textDocument && message.params.textDocument.uri;

/** The open documents: a server with none left stops after IDLE_MS. */
function countDocuments(ctx: LspContext, s: Session, message: RpcMessage): void {
  if (message.method === 'textDocument/didOpen') {
    s.openDocs.add(documentOf(message));
    cancelIdle(ctx, s);
  } else if (message.method === 'textDocument/didClose') {
    s.openDocs.delete(documentOf(message));
    if (!s.openDocs.size) scheduleIdle(ctx, s);
  }
}

/** Follow what the window's client says; false for what must not reach the server. */
function fromWindow(ctx: LspContext, s: Session, message: RpcMessage): boolean {
  if (message.method === 'initialize' && message.id !== undefined) {
    s.awaitingInitialize = false;
    s.initializeId = message.id;
    message.params = completeInitialize(message.params, s);
    return true;
  }
  // The process started again: what the old connection still sends waits for nothing.
  if (s.awaitingInitialize) return false;
  countDocuments(ctx, s, message);
  return true;
}

/** A message from the window's client to the server. */
export function fromClient(ctx: LspContext, ownerId: number, sessionId: string, text: string): void {
  const s = ctx.sessions.get(sessionId);
  if (!s || s.ownerId !== ownerId || s.stopping || !s.child) return;
  const message = parsedMessage(text);
  if (!message || !fromWindow(ctx, s, message)) return;
  s.lastUsed = ctx.now();
  write(ctx, s, message);
}

/** Keep what each $/progress token is doing. */
function track(s: Session, token: unknown, value: NonNullable<RpcParams['value']>): void {
  if (value.kind === 'begin') s.progress.set(token, value.title || '');
  else if (value.kind === 'report' && s.progress.has(token)) s.progress.set(token, value.message || String(s.progress.get(token)));
  else if (value.kind === 'end') s.progress.delete(token);
}

/** $/progress, for the status bar ("Indexing…"). */
function progress(ctx: LspContext, s: Session, { token, value }: RpcParams): void {
  if (!value) return;
  track(s, token, value);
  if (s.state === 'error' || s.state === 'starting') return;
  if (s.progress.size) setState(ctx, s, 'indexing', [...s.progress.values()].filter(Boolean).pop() || 'Indexing…');
  else if (s.state === 'indexing') setState(ctx, s, 'ready');
}

/** A request of the server: true when the manager answered it. */
function answered(ctx: LspContext, s: Session, message: RpcMessage): boolean {
  const answer = answerServerRequest(message, s);
  if (answer === undefined) return false;
  write(ctx, s, { jsonrpc: '2.0', id: message.id, result: answer });
  return true;
}

/** A notification of the server: true when it stops here. */
function noted(ctx: LspContext, s: Session, message: RpcMessage): boolean {
  if (message.method === 'window/logMessage' || message.method === 'telemetry/event') {
    if (message.params && message.params.type === 1) logServer(ctx, s, message.params.message);
    return true;
  }
  if (message.method !== '$/progress') return false;
  progress(ctx, s, message.params || {});
  return true;
}

/** The server's answer to initialize. */
function initialized(ctx: LspContext, s: Session, message: RpcMessage): void {
  s.initializeId = null;
  if (message.error) setState(ctx, s, 'error', message.error.message || 'The server refused to start');
  else setState(ctx, s, 'ready');
}

/** Whether the manager dealt with a message of the server itself: the window's client does not get it. */
function handled(ctx: LspContext, s: Session, message: RpcMessage): boolean {
  if (message.method && message.id !== undefined) return answered(ctx, s, message);
  if (message.method) return noted(ctx, s, message);
  if (message.id !== undefined && message.id === s.initializeId) initialized(ctx, s, message);
  return false;
}

export function fromServer(ctx: LspContext, s: Session, text: string): void {
  let message: RpcMessage;
  try {
    message = JSON.parse(text) as RpcMessage;
  } catch {
    logServer(ctx, s, 'unreadable message');
    return;
  }
  const { send } = ctx;
  if (!handled(ctx, s, message)) send(s.ownerId, 'lsp-message', s.id, text);
}
