// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What leaves a language server session (manager.ts): lines for the log, its state for the window, messages for the
// server.

import { encodeMessage } from './framing';
import type { Session, LspState } from './session';
import type { LspContext } from './manager-context';
import { saidBy } from '../../common/unknown-values';

const LOG_LINES_PER_MINUTE = 30;

export function logServer(ctx: LspContext, s: Session, text: unknown): void {
  const minute = Math.floor(ctx.now() / 60000);
  if (ctx.logBudget.minute !== minute) ctx.logBudget = { minute, lines: 0 };
  if (++ctx.logBudget.lines > LOG_LINES_PER_MINUTE) return;
  ctx.log.info?.(`[lsp ${s.server.id}] ${String(text).trim().slice(0, 500)}`);
}

export function setState(ctx: LspContext, s: Session, state: LspState, message = ''): void {
  const { send } = ctx;
  s.state = state;
  s.message = message;
  send(s.ownerId, 'lsp-state', s.id, { state, message, label: s.server.label });
}

export function write(ctx: LspContext, s: Session, message: unknown): void {
  if (!s.child || s.child.stdin.destroyed) return;
  try {
    s.child.stdin.write(encodeMessage(message));
  } catch (err) {
    logServer(ctx, s, `write failed: ${saidBy(err)}`);
  }
}
