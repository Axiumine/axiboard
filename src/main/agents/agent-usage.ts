// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the sessions of an agent used since Monday, summed from the usage the activity index counts for each session,
// and the most tokens a week the user allows it. Over that, no start the user did not ask for.

import type Database from 'better-sqlite3';
import type { AgentUsage } from '../../common/ipc/agents-unattended-api';

/** The most a limit can say. */
const MOST_TOKENS = 1_000_000_000_000;

/** The Monday of the week of `now`, YYYY-MM-DD, by the computer's own calendar. */
export function weekStart(now: Date): string {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}

interface Summed {
  tokens: number;
  costUsd: number | null;
  unpriced: number;
  sessions: number;
}

const SUM = `SELECT TOTAL(u.input + u.output + u.cacheWrite) AS tokens, SUM(u.costUsd) AS costUsd, COUNT(*) - COUNT(u.costUsd) AS unpriced, COUNT(DISTINCT u.sessionId) AS sessions
  FROM activity_usage u WHERE u.day >= ? AND u.sessionId IN (SELECT sessionId FROM agent_profile_sessions WHERE profileId = ?)`;

export function weeklyLimit(db: Database.Database, profileId: string): number {
  return db.prepare<[string], { weeklyTokens: number }>('SELECT weeklyTokens FROM agent_profile_limits WHERE profileId = ?').get(profileId)?.weeklyTokens ?? 0;
}

/** 0 takes the limit away; false for a number that cannot be one. */
export function setWeeklyLimit(db: Database.Database, profileId: string, tokens: unknown): boolean {
  if (typeof tokens !== 'number' || !Number.isInteger(tokens) || tokens < 0 || tokens > MOST_TOKENS) return false;
  if (tokens === 0) db.prepare<[string]>('DELETE FROM agent_profile_limits WHERE profileId = ?').run(profileId);
  else db.prepare<[string, number]>('INSERT OR REPLACE INTO agent_profile_limits (profileId, weeklyTokens) VALUES (?, ?)').run(profileId, tokens);
  return true;
}

const NOTHING: Summed = { tokens: 0, costUsd: null, unpriced: 0, sessions: 0 };

export function agentUsage(db: Database.Database, profileId: string, now: Date): AgentUsage {
  const { tokens, costUsd, unpriced, sessions } = { ...NOTHING, ...db.prepare<[string, string], Summed>(SUM).get(weekStart(now), profileId) };
  return { tokens, costUsd, isPartial: unpriced > 0, sessions, weeklyTokens: weeklyLimit(db, profileId) };
}

/** Why the agent is over its limit of the week, or null. */
export function overWeeklyLimit(db: Database.Database, profile: { id: string; name: string }, now: Date): string | null {
  const limit = weeklyLimit(db, profile.id);
  if (!limit) return null;
  const { tokens } = agentUsage(db, profile.id, now);
  return tokens >= limit ? `${profile.name} has used ${tokens.toLocaleString('en-US')} tokens this week, over its limit of ${limit.toLocaleString('en-US')} (its Settings, Weekly limit).` : null;
}
