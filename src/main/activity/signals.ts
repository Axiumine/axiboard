// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The signals: what the actions of some sessions say by themselves could go
// better, found by counting, with no model. An observation, not a verdict: a
// command that fails may be a test that was meant to.
import type Database from 'better-sqlite3';
import type { ActivitySignal, SignalKind } from '../../../shared/src/activity-types';
import type { Range } from './queries';
import { KINDS, SIGNAL_KINDS } from './signal-kinds';

/** How many of each kind are told, the most frequent first. */
const EACH = 3;
const SAMPLES = 5;

const IN_RANGE = 'a.sessionId IN (SELECT value FROM json_each(@ids)) AND a.at >= @since AND a.at < @until';
const COUNTS = `COUNT(*) AS count, COUNT(DISTINCT a.sessionId) AS sessions, SUM(a.state = 'error') AS errors`;

type Row = Omit<ActivitySignal, 'kind' | 'actions'> & { actions: string };

/** Finds the signals of some sessions, of every kind or of those asked for. */
export type FindSignals = (range: Range, kinds?: readonly SignalKind[]) => ActivitySignal[];

export function createSignals(db: Database.Database): FindSignals {
  const statements = SIGNAL_KINDS.map(kind => ({
    kind,
    find: db.prepare<[Record<string, unknown>], Row>(`
      SELECT ${KINDS[kind].subject} AS subject, ${COUNTS}, json_group_array(a.id) AS actions
      FROM activity_actions a WHERE ${IN_RANGE} AND ${KINDS[kind].where}
      GROUP BY subject HAVING ${KINDS[kind].having} ORDER BY sessions DESC, count DESC, subject LIMIT ${EACH}`),
  }));
  const newest = (ids: string): number[] => (JSON.parse(ids) as number[]).sort((a, b) => b - a).slice(0, SAMPLES);
  return ({ sessionIds, since = '', until = '9999' }, kinds = SIGNAL_KINDS) => statements.filter(({ kind }) => kinds.includes(kind)).flatMap(({ kind, find }) => (
    find.all({ ids: JSON.stringify(sessionIds), since, until }).map(row => ({ kind, ...row, actions: newest(row.actions) }))));
}
