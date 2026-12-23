// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a session is stopped for a tool (session-control.ts, external/): one that
// runs, and one whose terminal has closed. Who may stop which is asked before.

import type { FollowedSession } from '../session-control-live';
import { STOP_NOT_CONFIRMED } from '../session-control-messages';

export interface StopResult {
  ok: boolean;
  error?: string;
  automations?: unknown;
  unconfirmed?: boolean;
}

export interface StopSessionDeps {
  stopSession: (id: string) => Promise<StopResult>;
  stopEnded: (id: string, folder?: string | null) => Promise<{ stopped: boolean; automations?: unknown } | null> | null;
  live: { isRunning(id: string): boolean; follow(id: string): FollowedSession };
  rowOf: (id: string) => { runtime: string | null; projectPath: string | null };
  log: { error: (...args: unknown[]) => void };
  refuse: (message: string) => never;
}

export type Stopped = { stopped: true; automations?: unknown };

export function createStopSession({ stopSession, stopEnded, live, rowOf, log, refuse }: StopSessionDeps): (id: string) => Promise<Stopped> {
  /** stopSession, where an error is one more way to fail. */
  async function tryToStop(id: string): Promise<StopResult> {
    try {
      return await stopSession(id);
    } catch (err) {
      log.error('[session-control] could not stop a session', err);
      return { ok: false };
    }
  }

  /**
   * A session whose terminal has closed. An OpenCode agent may go on in
   * OpenCode's service: it is stopped there as the Stop button does (R83), and
   * stopped only if the service confirms it. Where there is no service to ask,
   * and for the other CLIs, it is over.
   */
  async function stopEndedOne(id: string): Promise<Stopped> {
    const { runtime, projectPath } = rowOf(id);
    if (runtime !== 'opencode') return { stopped: true };
    let result: Awaited<ReturnType<typeof stopEnded>>;
    try {
      result = await stopEnded(id, projectPath);
    } catch (err) {
      log.error('[session-control] could not stop a session in its service', err);
      return refuse(STOP_NOT_CONFIRMED);
    }
    if (!result) return { stopped: true };
    return result.stopped ? { stopped: true, automations: result.automations } : refuse(STOP_NOT_CONFIRMED);
  }

  return async (id) => {
    if (!live.isRunning(id)) return stopEndedOne(id);
    const session = live.follow(id); // its id may change while it stops
    try {
      const { ok, automations, unconfirmed } = await tryToStop(id);
      if (!ok && (unconfirmed || live.isRunning(session.id))) refuse(STOP_NOT_CONFIRMED);
      // Its terminal closed before this stop could close it: as for one that had.
      if (!ok) return await stopEndedOne(session.id);
      return automations === undefined ? { stopped: true } : { stopped: true, automations };
    } finally {
      session.release();
    }
  };
}
