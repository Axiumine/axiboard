// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What some sessions cost, told apart by CLI, as each CLI may be paid for in its own way: by week, by model, and the
// sessions that cost the most. queries.ts has the rest of what is asked of the activity.
import type Database from 'better-sqlite3';
import { daysOf, IN_DAYS, namesIn, type CliCost, type Range } from './queries';

/** `week` is its Monday, YYYY-MM-DD. */
export type CliWeek = CliCost & { week: string };
export type CliModel = CliCost & { model: string };
/** `title` is the one the session had when it was read. */
export type CliSession = CliCost & { sessionId: string; title: string | null };

type Row<T extends CliCost> = Omit<T, 'unpriced'> & { unpriced: string };
type CountedSession = CliSession & { total: number };

/** An answer with no known price adds nothing to `usd`, and its model is named. */
const COST = 's.cli, TOTAL(u.costUsd) AS usd, json_group_array(DISTINCT u.model) FILTER (WHERE u.costUsd IS NULL) AS unpriced';
const FROM = `FROM activity_usage u JOIN activity_sessions s USING (sessionId) WHERE ${IN_DAYS}`;
/** Some answers cost nothing, such as those of a model that runs on this computer: they are not listed. */
const COSTS = 'HAVING TOTAL(u.costUsd) > 0 OR COUNT(*) > COUNT(u.costUsd)';

const read = <R extends { unpriced: string }>({ unpriced, ...cost }: R): Omit<R, 'unpriced'> & { unpriced: string[] } => ({ ...cost, unpriced: namesIn(unpriced) });

export class CostQueries {
  readonly #db: Database.Database;

  /** The tables are the store's: it is built first. */
  constructor(db: Database.Database) {
    this.#db = db;
  }

  /** The weeks with some costs, the first one first. */
  weeks(range: Range): CliWeek[] {
    return this.#db
      .prepare<[Record<string, unknown>], Row<CliWeek>>(
        `
      SELECT date(u.day, 'weekday 0', '-6 days') AS week, ${COST} ${FROM} GROUP BY week, s.cli ${COSTS} ORDER BY week, s.cli`,
      )
      .all(daysOf(range))
      .map(read);
  }

  /** The models, the one that cost the most first. */
  models(range: Range): CliModel[] {
    return this.#db
      .prepare<[Record<string, unknown>], Row<CliModel>>(
        `
      SELECT u.model, ${COST} ${FROM} GROUP BY u.model, s.cli ${COSTS} ORDER BY usd DESC, u.model, s.cli`,
      )
      .all(daysOf(range))
      .map(read);
  }

  /** The sessions that cost the most, whenever they were in the range, and how many have a cost. */
  sessions(range: Range, limit: number): { sessions: CliSession[]; total: number } {
    const rows = this.#db
      .prepare<[Record<string, unknown>], Row<CountedSession>>(
        `
      SELECT sessionId, s.title, ${COST}, COUNT(*) OVER () AS total ${FROM} GROUP BY sessionId ${COSTS} ORDER BY usd DESC, sessionId LIMIT @limit`,
      )
      .all({ ...daysOf(range), limit });
    return { sessions: rows.map(({ sessionId, title, cli, usd, unpriced }) => read({ sessionId, title, cli, usd, unpriced })), total: rows.at(0)?.total ?? 0 };
  }
}
