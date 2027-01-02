// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the session map shows, from the lists this window has (shared/src/session-map/from-lists.ts).
import { factsFromLists, missingStarters } from '../../../../shared/src/session-map/from-lists';
import type { MapFacts } from '../../../../shared/src/session-map/tree';
import type { SessionMapAnswer } from '../../../../shared/src/session-map/types';
import { app, sessionMap } from '../../app/shell/state';
import type { AppSession } from '../../app/shell/state';
import { contextTokensOf } from '../../state/session-context';
import { pullRequestsOf } from '../../state/session-pull-requests';
import { rowStateOf } from '../../ui/SessionStateMark';
import { projectHelpers } from '../projects/helpers-island';
import { scheduleById } from '../schedules/schedules-model';

/** The sessions of the map: the archived ones are out of the lists, and of it. */
const mapSessions = (): AppSession[] => [...sessionMap().values()].filter(({ archived }) => !archived);

function trackOf(session: AppSession): string | null {
  const { tracks = [] } = projectHelpers().projectForSession(session)?.project ?? {};
  return tracks.find(({ id }) => id === session.trackId)?.name ?? null;
}

export function mapFacts(answer: SessionMapAnswer | null): MapFacts {
  const helpers = projectHelpers();
  return factsFromLists<AppSession>(
    {
      sessions: mapSessions(),
      titleOf: (session) => helpers.sessionTitle(session),
      stateOf: (session) => rowStateOf(helpers.sessionActivity(session)),
      projectOf: (session) => helpers.projectForSession(session)?.project ?? null,
      trackOf,
      scheduleName: (id) => scheduleById(id)?.name ?? null,
      memoryOf: (id) => app.sessionMemoryById.get(id) ?? null,
      contextOf: contextTokensOf,
      pullRequestOf: (id) => pullRequestsOf(id)[0]?.number ?? null,
    },
    answer,
  );
}

/** Asks the main process what the lists do not say. A session that came from one that is in no list is known only by its answer: it is asked again with that one. */
export async function readMapAnswer(known: SessionMapAnswer | null): Promise<SessionMapAnswer> {
  const sessions = mapSessions();
  const answer = await window.api.getSessionMap(
    sessions.map(({ sessionId }) => sessionId),
    missingStarters(sessions, known?.from),
  );
  return answer;
}
