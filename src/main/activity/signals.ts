// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The signals: what the actions of some sessions say by themselves could go
// better, found by counting, with no model. An observation, not a verdict: a
// command that fails may be a test that was meant to.
import type Database from 'better-sqlite3';
import type { ActivitySignal, SignalKind } from '../../../shared/src/activity-types';
import type { Range } from './queries';

/** How many of each kind are told, the most frequent first. */
const EACH = 3;
const SAMPLES = 5;
/** Commands that only look, or wait: run often, and worth no tool of their own. */
const LOOKING = ['ls', 'cat', 'echo', 'pwd', 'head', 'tail', 'which', 'grep', 'rg', 'find', 'sed -n', 'sleep', 'git status', 'git log', 'git diff', 'git show', 'git branch'];
const LOOKS = LOOKING.map(command => `a.gist = '${command}' OR a.gist LIKE '${command} %'`).join(' OR ');

const IN_RANGE = 'a.sessionId IN (SELECT value FROM json_each(@ids)) AND a.at >= @since AND a.at < @until';
const COUNTS = `COUNT(*) AS count, COUNT(DISTINCT a.sessionId) AS sessions, SUM(a.state = 'error') AS errors`;
const RUNNER = `CASE
  WHEN a.gist LIKE 'python3 -c%' OR a.gist LIKE 'python -c%' OR a.gist LIKE 'python3 - <<%' OR a.gist LIKE 'python - <<%' THEN 'python'
  WHEN a.gist LIKE 'node -e%' OR a.gist LIKE 'node --input-type%' OR a.gist LIKE 'node - <<%' THEN 'node'
  WHEN a.gist LIKE 'ruby -e%' THEN 'ruby'
  WHEN a.gist LIKE 'perl -e%' THEN 'perl' END`;

/** What makes a signal of each kind: its subject, the actions it is made of, and how many it takes. */
const KINDS: Record<SignalKind, { subject: string; where: string; having: string }> = {
  'repeated-command': {
    subject: 'a.gist',
    where: `a.tool IN ('Bash', 'PowerShell') AND a.gist <> '' AND NOT (${LOOKS}) AND ${RUNNER} IS NULL`,
    having: 'COUNT(DISTINCT a.sessionId) >= 3',
  },
  'failing-tool': { subject: 'a.tool', where: '1', having: "COUNT(*) >= 10 AND SUM(a.state = 'error') * 10 >= COUNT(*)" },
  // Failed, and the same tried again within ten minutes.
  'retried': {
    subject: "CASE WHEN COALESCE(a.gist, a.target) = '' THEN a.tool ELSE COALESCE(a.gist, a.target) END",
    where: `a.state = 'error' AND EXISTS (SELECT 1 FROM activity_actions n WHERE n.sessionId = a.sessionId AND n.tool = a.tool AND n.at > a.at
      AND n.at < strftime('%Y-%m-%dT%H:%M:%fZ', a.at, '+10 minutes') AND n.agent IS a.agent AND COALESCE(n.gist, n.target) = COALESCE(a.gist, a.target))`,
    having: 'COUNT(*) >= 3',
  },
  'throwaway-script': { subject: RUNNER, where: `a.tool IN ('Bash', 'PowerShell') AND ${RUNNER} IS NOT NULL`, having: 'COUNT(*) >= 3' },
  'reread-file': { subject: 'a.target', where: "a.tool = 'Read' AND a.target <> ''", having: 'COUNT(*) >= 10' },
};

/** The order they are told in: what is worth the most first. */
export const SIGNAL_KINDS: readonly SignalKind[] = ['repeated-command', 'throwaway-script', 'retried', 'failing-tool', 'reread-file'];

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
