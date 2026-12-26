// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An OpenCode session herdr-core kept running while the app was closed. It says what it does in status records
// (OSC 7501), written only when something changes and not part of a repaint, so until the next change the app would
// show it idle. OpenCode's service is asked once, as the session is picked up.
import { applyStatusReport, type CliStateSession } from '../cli-state';
import { messageOf } from '../../common/unknown-values';

/** What a kept session holds here: `_recordsHeard` is set by the first status record (session-signals.ts). */
export interface KeptSession extends CliStateSession {
  _recordsHeard?: boolean;
  exited?: boolean;
}

export interface KeptStateDeps {
  activeSessions: Map<string, unknown>;
  opencodeTools: {
    adopted(sessionId: string, session: object, labels: Record<string, unknown>, options: { graph: unknown }): void;
    /** 'working', 'waiting', 'idle' or 'unknown'; null for a session the app does not ask the service about. */
    state(sessionId: string): Promise<string | null> | null;
  };
  emit(channel: string, ...args: unknown[]): void;
  log: { warn(...args: unknown[]): void };
}

const REPORTED: Partial<Record<string, 'busy' | 'attention'>> = { working: 'busy', waiting: 'attention' };

/** What the service says the session does, applied as a record of its own would be; a record heard meanwhile is newer. */
async function showState(deps: KeptStateDeps, sessionId: string, session: KeptSession): Promise<void> {
  try {
    const state = REPORTED[await deps.opencodeTools.state(sessionId) ?? ''];
    if (!state || session._recordsHeard || session.exited || deps.activeSessions.get(sessionId) !== session) return;
    for (const [channel, ...args] of applyStatusReport(session, { state })) deps.emit(channel, sessionId, ...args);
  } catch (err) {
    deps.log.warn(`[hc] could not ask what ${sessionId} does:`, messageOf(err));
  }
}

/** Gives a kept OpenCode session its tools and code graph back, and shows what it does now. */
export function adoptOpencode(
  deps: KeptStateDeps,
  { sessionId, session, labels }: { sessionId: string; session: KeptSession; labels: Record<string, unknown> },
  graph: unknown,
): void {
  deps.opencodeTools.adopted(sessionId, session, labels, { graph });
  void showState(deps, sessionId, session);
}
