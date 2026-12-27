// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Since when the user was away from the project, and the sessions that finished meanwhile. The mark of a session says when
// it did, whatever the settings of the alerts are (marks-recorder.ts); one that finished while the app was closed has none,
// and is told by its last message. To read it marks nothing as seen.
import type { FinishedItem, VisitsSource } from '../../../../shared/src/overview/sources-sessions';
import { countsFrom } from '../../../../shared/src/overview/visit';
import type { SessionState } from '../../session-states';
import type { ListedRow, ListedSessions } from '../listed-sessions';
import type { SourceReader } from '../reading';
import { MARKS_CHANGED, VISIT_STARTED, type SessionMark, type SessionMarks, type Visits } from '../visits';
import { OPEN_EVENTS, openStates, type OpenSessionsDeps } from './sessions';

/** More than a card has room for. */
const LISTED = 50;

export interface VisitsDeps {
  visits: Pick<Visits, 'of'>;
  marks: Pick<SessionMarks, 'of'>;
  listed: ListedSessions;
  pendingDiffs: OpenSessionsDeps['pendingDiffs'];
  sessions: Pick<OpenSessionsDeps['sessions'], 'idNow'>;
}

const isAtWork = (state: SessionState | undefined): boolean => !!state && !state.exited && (state.busy || state.subagents);

/** One with no conversation on disk yet has said nothing: its time is that of its terminal. */
const lastMessageOf = ({ at, isOnlyTerminal }: ListedRow): number => (isOnlyTerminal ? 0 : (at ?? 0));

const finishedAt = (row: ListedRow, mark: SessionMark | undefined): number => Math.max(mark?.finishedAt ? Date.parse(mark.finishedAt) : 0, lastMessageOf(row));

export function visitsReader({ visits, marks, listed, pendingDiffs, sessions }: VisitsDeps): SourceReader<VisitsSource, 'now'> {
  return {
    kind: 'now',
    events: [...OPEN_EVENTS, MARKS_CHANGED, VISIT_STARTED, 'projects-changed'],
    async read({ id }, { ask, now }) {
      const { states, asking } = await openStates(ask, { pendingDiffs, sessions });
      const sinceAt = visits.of(id);
      const from = countsFrom(sinceAt, now());
      // One that works again did not finish, nor did one that asks: that is told where it waits.
      const still = listed(id).filter((row) => !row.isArchived && !asking.has(row.id) && !isAtWork(states.get(row.id)));
      const known = marks.of(new Set(still.map((row) => row.id)));
      const finished = still
        .map((row): FinishedItem => ({ sessionId: row.id, title: row.title, at: finishedAt(row, known.get(row.id)) }))
        .filter(({ at }) => at > from)
        .sort((a, b) => b.at - a.at);
      return { value: { sinceAt, finished: finished.slice(0, LISTED) } };
    },
  };
}
