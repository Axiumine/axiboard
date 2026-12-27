// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a language server session (manager.ts) ends: when it is idle, and when it is told to stop.

import type { Session } from './session';
import { IDLE_MS, STOP_GRACE_MS, type LspContext } from './manager-context';
import { setState, write } from './manager-report';

/** Run a step of ending a process: the process may be gone already. */
export function attempt(step: () => unknown): void {
  try {
    step();
  } catch {
    /* nothing is left to end */
  }
}

export function cancelIdle(ctx: LspContext, s: Session): void {
  const { clearTimer } = ctx;
  if (s.idleTimer) clearTimer(s.idleTimer);
  s.idleTimer = null;
}

/** Stop a session's server: shutdown and exit, then SIGTERM and SIGKILL if it lingers. */
export function stopSession(ctx: LspContext, s: Session, reason = ''): Promise<void> | undefined {
  if (s.stopping) return s.stopped;
  const { setTimer } = ctx;
  s.stopping = true;
  s.stopReason = reason;
  cancelIdle(ctx, s);
  s.stopped = new Promise<void>((resolve) => {
    s.onStopped = resolve;
  });
  const child = s.child;
  if (!child) {
    ctx.sessions.delete(s.id);
    setState(ctx, s, 'stopped', reason);
    s.onStopped?.();
    return s.stopped;
  }
  write(ctx, s, { jsonrpc: '2.0', id: '__ax_shutdown', method: 'shutdown', params: null });
  write(ctx, s, { jsonrpc: '2.0', method: 'exit', params: null });
  attempt(() => child.stdin.end());
  s.killTimers = [
    setTimer(() => {
      attempt(() => child.kill('SIGTERM'));
    }, STOP_GRACE_MS),
    setTimer(() => {
      attempt(() => child.kill('SIGKILL'));
    }, STOP_GRACE_MS * 2),
  ];
  return s.stopped;
}

export function scheduleIdle(ctx: LspContext, s: Session): void {
  const { setTimer } = ctx;
  cancelIdle(ctx, s);
  s.idleTimer = setTimer(() => {
    if (!s.openDocs.size) void stopSession(ctx, s, 'Stopped: no file open for a while');
  }, IDLE_MS);
}
