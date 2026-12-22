// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How many sessions a session may start: how many it has started, how deep it
// is below the user's own, and how many started ones run at once. The limits
// are settings (Settings › Agents); these are the counts they are held against.

/** The limits that apply in a folder (effectiveSettings). */
export interface LimitSettings {
  agentSessionsMaxChildren: number;
  agentSessionsMaxDepth: number;
  agentSessionsMaxRunning: number;
}

interface LaunchLimitsDeps {
  db: {
    getMeta(id: string): { launchedBy?: string | null } | null | undefined;
    countLaunchedBy(id: string): number;
  };
  liveStates: () => { sessionId: string; exited?: boolean }[];
}

export class LaunchLimits {
  private readonly deps: LaunchLimitsDeps;

  constructor(deps: LaunchLimitsDeps) {
    this.deps = deps;
  }

  /** Who started a session, who started that one, and so on, each once even if the links go round in a circle. */
  launchersOf(id: string): string[] {
    const { db } = this.deps;
    const found = new Set([id]);
    let launcherId = db.getMeta(id)?.launchedBy;
    while (launcherId && !found.has(launcherId)) {
      found.add(launcherId);
      launcherId = db.getMeta(launcherId)?.launchedBy;
    }
    found.delete(id);
    return [...found];
  }

  /**
   * How many more a session may start now, or why none, in words for the agent.
   * `again` is for a session of its squad that goes on: not one more it started.
   */
  roomFor(callerId: string, settings: LimitSettings, again = false): { more: number } | { refusal: string } {
    const { agentSessionsMaxChildren: maxChildren, agentSessionsMaxDepth: maxDepth, agentSessionsMaxRunning: maxRunning } = settings;
    const { db, liveStates } = this.deps;
    const children = db.countLaunchedBy(callerId);
    if (!again && children >= maxChildren) return { refusal: `This session has already started ${children} sessions (limit ${maxChildren}).` };
    // The user's own sessions are at level 0, and the new one is a level below its caller.
    if (this.launchersOf(callerId).length + 1 > maxDepth) return { refusal: `Sessions started this deep cannot start more (limit ${maxDepth}).` };
    const running = liveStates().filter(session => !session.exited && db.getMeta(session.sessionId)?.launchedBy).length;
    if (running >= maxRunning) return { refusal: `${running} sessions started by sessions are already running (limit ${maxRunning}).` };
    return { more: Math.min(maxChildren - children, maxRunning - running) };
  }
}
