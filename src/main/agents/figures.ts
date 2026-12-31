// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the lists show of the agents and of their sessions: what is counted in the database, and which sessions are open now.

import type { AgentProfile, AgentProfileRow, AgentSessionRow } from '../../../shared/src/agent-profile';
import { noCounts } from './knowledge-store';
import type { AgentStore } from './store';

export interface OpenSession {
  sessionId: string;
  /** It asks something of the user. */
  attention: boolean;
}

/** How many of each agent's sessions are open, and how many of those ask something. */
function openCounts(store: AgentStore, open: readonly OpenSession[]): Map<string, { running: number; attention: number }> {
  const all = new Map<string, { running: number; attention: number }>();
  for (const { sessionId, attention } of open) {
    const profileId = store.links.linkOf(sessionId)?.profileId;
    if (profileId === undefined) continue;
    const counts = all.get(profileId) ?? { running: 0, attention: 0 };
    counts.running += 1;
    counts.attention += Number(attention);
    all.set(profileId, counts);
  }
  return all;
}

function withoutInstructions(profile: AgentProfile): Omit<AgentProfile, 'instructions'> {
  const row: Omit<AgentProfile, 'instructions'> & { instructions?: string } = { ...profile };
  delete row.instructions;
  return row;
}

export function profileRows(store: AgentStore, open: readonly OpenSession[]): AgentProfileRow[] {
  const knowledge = store.knowledgeCounts();
  const sessions = store.links.counts();
  const live = openCounts(store, open);
  const scheduled = store.scheduled();
  return store.list().map((profile) => ({
    ...withoutInstructions(profile),
    figures: { ...(knowledge.get(profile.id) ?? noCounts()), sessions: sessions.get(profile.id) ?? 0, ...(live.get(profile.id) ?? { running: 0, attention: 0 }) },
    scheduled: scheduled.has(profile.id),
  }));
}

export interface SessionPage {
  rows: AgentSessionRow[];
  total: number;
}

export function sessionRows(store: AgentStore, profileId: string, offset: number, { open, titleOf }: { open: readonly OpenSession[]; titleOf: (sessionId: string) => string }): SessionPage {
  const { rows, total } = store.links.sessionsOf(profileId, offset);
  const live = new Map(open.map((session) => [session.sessionId, session.attention]));
  return {
    total,
    rows: rows.map(({ sessionId, choices, revision, how, fromSessionId, projectId, startedAt }) => ({
      ...{ sessionId, revision, how, fromSessionId, projectId, startedAt },
      title: titleOf(sessionId),
      cli: choices?.cli ?? null,
      model: choices?.model ?? '',
      running: live.has(sessionId),
      attention: live.get(sessionId) === true,
    })),
  };
}
