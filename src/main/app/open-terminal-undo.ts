// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a launch does when its session does not start, or must not.

import type { Launch, Made, OpenResult, OpenTerminalDeps } from './open-terminal-types';

/** Nothing made yet. */
export const nothingMade = (): Made => ({ mcpServer: null, given: null, opencodeLaunch: null });

/** Nothing this launch made may stay when its session does not start. */
export function undoLaunch(deps: OpenTerminalDeps, made: Made): void {
  deps.endTools(made.given?.tools);
  if (made.mcpServer) deps.closeMcpServer(made.mcpServer);
  if (made.opencodeLaunch) deps.opencodeTools.discard(made.opencodeLaunch);
}

/**
 * Asked again after the last wait: meanwhile, another launch may have started
 * this session, or an open one may have got its id. It must not have two
 * processes, so this launch ends and its window gets the open one.
 */
export function reattachIfOpened({ deps, event, sessionId, openBefore }: Launch, made: Made): OpenResult | null {
  const open = deps.findOpenSession(deps.activeSessions, sessionId, openBefore);
  if (!open) return null;
  undoLaunch(deps, made);
  return deps.reattachSession(...open, event?.sender || null);
}
