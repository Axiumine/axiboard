// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// JSON-RPC 2.0 over the session's stdio, one message per line.

import { messageOf } from '../common/unknown-values';
import { CbmError } from './cbm-client-protocol';
import { endHung, type CbmProcess, type Session } from './cbm-client-session';

/** A JSON-RPC message as read from CBM's stdout. */
interface RpcMessage {
  id?: number | string | null;
  method?: string;
  result?: unknown;
  error?: { message?: string; [field: string]: unknown };
  [field: string]: unknown;
}

export function send(session: Session, proc: CbmProcess, message: Record<string, unknown>): void {
  try {
    proc.stdin.write(JSON.stringify(message) + '\n');
  } catch (err) {
    session.settings.log.warn?.('[cbm] write failed', messageOf(err));
  }
}

/** The message of a line, or null for one that holds none. */
function messageIn(line: string): RpcMessage | null {
  if (!line.trim()) return null;
  let parsed: RpcMessage | null;
  try {
    parsed = JSON.parse(line) as RpcMessage | null;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  return parsed;
}

function handleAnswer(session: Session, msg: RpcMessage): void {
  const { id } = msg;
  session.liveness.answered(Number(id));
  const entry = typeof id === 'number' ? session.pending.get(id) : undefined;
  if (!entry) return;
  session.pending.delete(Number(id));
  clearTimeout(entry.timer);
  if (msg.error) entry.reject(new CbmError(msg.error.message || 'codebase-memory-mcp error', 'cbm-rpc-error', msg.error));
  else entry.resolve(msg.result);
}

export function handleLine(session: Session, proc: CbmProcess, line: string): void {
  const msg = messageIn(line);
  if (!msg) return;
  session.liveness.heard();
  if (msg.id != null && ('result' in msg || 'error' in msg)) {
    handleAnswer(session, msg);
    return;
  }
  if (msg.method && msg.id != null) {
    // A request from the server: only ping is expected (no roots, no sampling).
    if (msg.method === 'ping') send(session, proc, { jsonrpc: '2.0', id: msg.id, result: {} });
    else send(session, proc, { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } });
    return;
  }
  if (msg.method) session.events.emit('notification', msg);
}

export function rawRequest(session: Session, proc: CbmProcess, { method, params, timeoutMs }: { method: string; params: unknown; timeoutMs: number }): Promise<unknown> {
  return new Promise<unknown>((resolve, reject) => {
    const id = session.nextId++;
    const timer = setTimeout(() => {
      session.pending.delete(id);
      session.liveness.gaveUp(id);
      reject(new CbmError(`codebase-memory-mcp did not answer ${method} within ${Math.round(timeoutMs / 1000)} s`, 'cbm-timeout'));
      if (session.liveness.hung()) endHung(session, proc);
    }, timeoutMs);
    session.pending.set(id, { resolve, reject, timer });
    session.liveness.sent(id, timeoutMs);
    send(session, proc, { jsonrpc: '2.0', id, method, params });
  });
}
