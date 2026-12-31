// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the lists of the agents count of their memory, skills and actions, and what goes when an agent is deleted.

import type Database from 'better-sqlite3';
import type { AgentFigures } from '../../../shared/src/agent-profile';

export type KnowledgeCounts = Pick<AgentFigures, 'memory' | 'proposals' | 'skills' | 'actions'>;

/** What each table adds to which figure. A skill with a change that waits is a proposal too. */
const COUNTED: ReadonlyArray<readonly [keyof KnowledgeCounts, string]> = [
  ['memory', "agent_profile_memory WHERE state = 'active'"],
  ['proposals', "agent_profile_memory WHERE state = 'proposed'"],
  ['proposals', 'agent_profile_skills WHERE proposal IS NOT NULL'],
  ['proposals', 'agent_instruction_proposals'],
  // Only the approved ones: one that waits is counted with the proposals.
  ['skills', "agent_profile_skills WHERE approvedHash <> ''"],
  ['actions', 'agent_profile_actions'],
];
const OF_PROFILE = ['agent_profile_memory', 'agent_profile_skills', 'agent_profile_actions'];

export const noCounts = (): KnowledgeCounts => ({ memory: 0, proposals: 0, skills: 0, actions: 0 });

/** The figures of every agent that has any. */
export function knowledgeCounts(db: Database.Database): Map<string, KnowledgeCounts> {
  const all = new Map<string, KnowledgeCounts>();
  for (const [figure, from] of COUNTED) {
    for (const { profileId, n } of db.prepare<[], { profileId: string; n: number }>(`SELECT profileId, COUNT(*) AS n FROM ${from} GROUP BY profileId`).all()) {
      const counts = all.get(profileId) ?? noCounts();
      counts[figure] += n;
      all.set(profileId, counts);
    }
  }
  return all;
}

export function deleteKnowledge(db: Database.Database, profileId: string): void {
  for (const table of OF_PROFILE) db.prepare<[string]>(`DELETE FROM ${table} WHERE profileId = ?`).run(profileId);
}
