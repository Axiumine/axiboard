// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The readers of the Overview's widgets on the sessions (overview/readers/sessions.ts, session-lists.ts, session-signs.ts),
// put together from what main.ts has. overview-wiring.ts gives them to the hub with the others.
import { fieldsOf, isList } from '../../common/unknown-values';
import type { Sink } from '../broadcast';
import type { DbModule, HarnessesModule } from '../main-types';
import { changesAbout } from '../manage/change-log';
import type { Names } from '../manage/change-view';
import { listPendingDiffs } from '../mcp-bridge';
import { createListedSessions, type ListedSessionsDeps } from '../overview/listed-sessions';
import type { ProjectSessions } from '../overview/project-sessions';
import { changesReader, laterReader, sessionPullsReader, treeReader } from '../overview/readers/session-lists';
import { createLastAction, marksReader, signsReader } from '../overview/readers/session-signs';
import { sessionsReader, waitingReader } from '../overview/readers/sessions';
import { visitsReader } from '../overview/readers/visits';
import type { SourceReaders } from '../overview/reading';
import type { SessionMarks, Visits } from '../overview/visits';
import { createWorkSigns } from '../work-signs';

export interface SessionReadersDeps {
  db: Pick<DbModule, 'database' | 'getProject' | 'listTracks' | 'getCachedSessionInfo'> & ListedSessionsDeps['db'];
  addSink: (sink: Sink) => unknown;
}

type SourceNames = 'sessions' | 'tree' | 'waiting' | 'sessionPulls' | 'later' | 'changes' | 'marks' | 'signs' | 'visits';

/** The sessions marked as unread, as the main window last said them (session-notices.ts); one that needs the user is not one of them. */
function followUnread(addSink: SessionReadersDeps['addSink']): () => readonly string[] {
  let unread: readonly string[] = [];
  addSink((channel, [notices]) => {
    if (channel !== 'session-notices-changed') return;
    const { ready, attention } = fieldsOf(notices);
    const asking = new Set(isList(attention) ? attention : []);
    unread = isList(ready) ? ready.filter((id): id is string => typeof id === 'string' && !asking.has(id)) : [];
  });
  return () => unread;
}

export function sessionReaders({ db, addSink }: SessionReadersDeps, { sessions, marks, visits }: { sessions: ProjectSessions; marks: SessionMarks; visits: Visits }): Pick<SourceReaders, SourceNames> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- harnesses/index.ts has no export to import: it answers through module.exports
  const harnesses = require('../harnesses') as HarnessesModule;
  const { titleOf } = sessions;
  const listed = createListedSessions({ db, sessions });
  const inLists = { ...sessions, isArchived: (sessionId: string): boolean => !!db.getMeta(sessionId)?.archived };
  const isOn = (key: 'agentTextComputer' | 'agentTextPhone' | 'sessionPullRequests'): boolean => fieldsOf(db.getSetting('global'))[key] !== false;
  const names: Names = {
    session: (id) => titleOf(id) || 'New session',
    project: (id) => db.getProject(id)?.name,
    track: (projectId, id) => db.listTracks(projectId).find((track) => track.id === id)?.name,
  };
  return {
    sessions: sessionsReader({ pendingDiffs: listPendingDiffs, sessions }),
    waiting: waitingReader({ pendingDiffs: listPendingDiffs, sessions, marks }),
    tree: treeReader({ listed, tracksOf: (projectId) => db.listTracks(projectId), titleOf }),
    sessionPulls: sessionPullsReader(inLists, () => isOn('sessionPullRequests')),
    later: laterReader(inLists),
    changes: changesReader({ changesAbout: (projectId, limit) => changesAbout(db.database, projectId, limit), names, titleOf }),
    visits: visitsReader({ visits, marks, listed, pendingDiffs: listPendingDiffs, sessions }),
    marks: marksReader({ unread: followUnread(addSink), marks, sessions: inLists, mayQuote: () => isOn('agentTextComputer') || isOn('agentTextPhone') }),
    signs: signsReader({ sessions, row: db.getCachedSessionInfo, signsOf: createWorkSigns(db.database, (id) => harnesses.getHarness(id)), lastActionOf: createLastAction(db.database) }),
  };
}
