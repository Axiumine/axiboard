// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app already knows of the work of each version of an agent's instructions: its sessions, the files they
// wrote (activity), their pull requests and what GitHub said of them (session-pull-requests.ts), and their cost.

import type Database from 'better-sqlite3';
import type { VersionResults } from '../../../../shared/src/agent-trials';
import { WRITES } from '../../activity/targets';

interface Count {
  revision: number;
  n: number;
}

const OF_AGENT = 'FROM agent_profile_sessions l';

function counts(db: Database.Database, query: string, profileId: string): Map<number, number> {
  return new Map(
    db
      .prepare<[string], Count>(query)
      .all(profileId)
      .map(({ revision, n }) => [revision, n]),
  );
}

const pullRequests = (db: Database.Database, profileId: string, state: 'MERGED' | 'CLOSED'): Map<number, number> =>
  counts(
    db,
    `SELECT l.revision, COUNT(DISTINCT p.url) AS n ${OF_AGENT}
     JOIN session_pull_requests p ON p.sessionId = l.sessionId AND p.isRemoved = 0
     JOIN session_pull_request_states s ON s.url = p.url AND s.state = '${state}'
     WHERE l.profileId = ? GROUP BY l.revision`,
    profileId,
  );

const written = (db: Database.Database, profileId: string): Map<number, number> =>
  counts(
    db,
    `SELECT l.revision, COUNT(DISTINCT a.target) AS n ${OF_AGENT}
     JOIN activity_actions a ON a.sessionId = l.sessionId AND a.tool IN (${[...WRITES, 'apply_patch'].map((tool) => `'${tool}'`).join(', ')})
     WHERE l.profileId = ? GROUP BY l.revision`,
    profileId,
  );

interface Cost {
  revision: number;
  cost: number | null;
  unpriced: number;
}

function costs(db: Database.Database, profileId: string): Map<number, Cost> {
  const rows = db.prepare<[string], Cost>(`SELECT l.revision, SUM(u.costUsd) AS cost, COUNT(*) - COUNT(u.costUsd) AS unpriced ${OF_AGENT} JOIN activity_usage u ON u.sessionId = l.sessionId WHERE l.profileId = ? GROUP BY l.revision`).all(profileId);
  return new Map(rows.map((row) => [row.revision, row]));
}

/** One row for each version that has had a session, the newest first. */
export function versionResults(db: Database.Database, profileId: string): VersionResults[] {
  const sessions = counts(db, `SELECT l.revision, COUNT(*) AS n ${OF_AGENT} WHERE l.profileId = ? GROUP BY l.revision`, profileId);
  const files = written(db, profileId);
  const merged = pullRequests(db, profileId, 'MERGED');
  const closed = pullRequests(db, profileId, 'CLOSED');
  const cost = costs(db, profileId);
  return [...sessions]
    .sort(([a], [b]) => b - a)
    .map(([revision, n]) => ({
      revision,
      sessions: n,
      files: files.get(revision) ?? 0,
      merged: merged.get(revision) ?? 0,
      closed: closed.get(revision) ?? 0,
      cost: cost.get(revision)?.cost ?? null,
      unpriced: (cost.get(revision)?.unpriced ?? 0) > 0,
    }));
}
