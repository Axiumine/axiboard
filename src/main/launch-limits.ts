// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How many sessions a session may start: how many it has started, how deep it
// is below the user's own, how many started ones run at once, and how full the
// account's usage may be. The limits are settings (Settings › CLIs & sessions); these are
// what they are held against. They never hold back a session the user starts.
import { starterIdOf } from '../../shared/src/session-origin';
import type { ReadUsage, UsageReading } from './launch-quota';

/** The limits that apply in a folder (effectiveSettings). */
export interface LimitSettings {
  agentSessionsMaxChildren: number;
  agentSessionsMaxDepth: number;
  agentSessionsMaxRunning: number;
  /** Percent of the usage limit at which no more are started; 0, or none, for no such limit. */
  agentSessionsQuotaPercent?: number;
}

interface LaunchLimitsDeps {
  db: {
    getMeta(id: string): { launchedBy?: string | null } | null | undefined;
    countLaunchedBy(id: string): number;
  };
  liveStates: () => { sessionId: string; exited?: boolean }[];
  /** launch-quota.ts; none leaves the usage out. */
  usage: ReadUsage | undefined;
}

/** The fullest of the two windows of a reading that is at `limit` or over, in words; null when neither is. */
function fullWindow({ sessionPercent, weekPercent, resetsAt }: UsageReading, limit: number): string | null {
  if (sessionPercent !== null && sessionPercent >= limit) {
    const reset = resetsAt ? ' (it resets at ' + resetsAt + ')' : '';
    return `${Math.round(sessionPercent)}% of the 5-hour limit${reset}`;
  }
  return weekPercent !== null && weekPercent >= limit ? `${Math.round(weekPercent)}% of the weekly limit` : null;
}

export class LaunchLimits {
  private readonly deps: LaunchLimitsDeps;

  constructor(deps: LaunchLimitsDeps) {
    this.deps = deps;
  }

  /** Who started a session, who started that one, and so on, each once even if the links go round in a circle. */
  launchersOf(id: string): string[] {
    const { db } = this.deps;
    const starterOf = (sessionId: string): string | null => starterIdOf(db.getMeta(sessionId)?.launchedBy);
    const found = new Set([id]);
    let launcherId = starterOf(id);
    while (launcherId && !found.has(launcherId)) {
      found.add(launcherId);
      launcherId = starterOf(launcherId);
    }
    found.delete(id);
    return [...found];
  }

  /** Why the usage of the account a new session would run on allows none now, or null. */
  async quotaRefusal(cli: string, projectId: string | null, settings: LimitSettings): Promise<string | null> {
    const limit = settings.agentSessionsQuotaPercent;
    if (!limit || !this.deps.usage) return null;
    const full = fullWindow(await this.deps.usage(cli, projectId), limit);
    return full && `The account's usage is at ${full}, and sessions start no other sessions from ${limit}%. Wait, or ask the user to start it from Axiboard.`;
  }

  /** Why a session may start none now, or null. */
  refusalFor(callerId: string, settings: LimitSettings, again = false): string | null {
    const room = this.roomFor(callerId, settings, again);
    return 'refusal' in room ? room.refusal : null;
  }

  /**
   * How many more a session may start now, or why none, in words for the agent.
   * `again` is for a session of its squad that goes on: not one more it started.
   */
  roomFor(callerId: string, settings: LimitSettings, again = false): { more: number } | { refusal: string } {
    const { agentSessionsMaxChildren: maxChildren, agentSessionsMaxDepth: maxDepth, agentSessionsMaxRunning: maxRunning } = settings;
    const { db } = this.deps;
    const children = db.countLaunchedBy(callerId);
    if (!again && children >= maxChildren) return { refusal: `This session has already started ${children} sessions (limit ${maxChildren}).` };
    // The user's own sessions are at level 0, and the new one is a level below its caller.
    if (this.launchersOf(callerId).length + 1 > maxDepth) return { refusal: `Sessions started this deep cannot start more (limit ${maxDepth}).` };
    const { running, refusal } = this.runningNow(maxRunning);
    return refusal === null ? { more: Math.min(maxChildren - children, maxRunning - running) } : { refusal };
  }

  /** How many started sessions run now, whoever asked for them, and why that leaves no room for one more, or null. */
  runningNow(maxRunning: number): { running: number; refusal: string | null } {
    const { db, liveStates } = this.deps;
    const running = liveStates().filter((session) => !session.exited && starterIdOf(db.getMeta(session.sessionId)?.launchedBy)).length;
    return { running, refusal: running >= maxRunning ? `${running} sessions started by sessions are already running (limit ${maxRunning}).` : null };
  }
}
