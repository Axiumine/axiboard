// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions the start page offers, and what each of them waits for.
import { latestFirst, startAction, startSays, type StartAction, type StartState } from '../../../../shared/src/start-page';
import { textOr } from '../../../common/unknown-values';
import { sessionEventTime } from '../../app/shell/activity';
import { type AppSession, app, attentionSessions, responseReadySessions, sessionBusyState, sessionSubagentState } from '../../app/shell/state';
import { isAwaiting } from '../../state/session-awaiting';
import { cleanDisplayName, formatDate } from '../../ui/utils';
import { projectHelpers } from '../projects/helpers-island';
import { isSessionRunning } from '../sidebar/sessions/model';

export type LatestAction = StartAction;

export interface Latest {
  session: AppSession;
  title: string;
  project: string;
  state: StartState;
  says: string;
  action: LatestAction;
}

function stateOf(id: string): StartState {
  if (attentionSessions.has(id)) return 'attention';
  if (responseReadySessions.has(id)) return 'ready';
  if (sessionBusyState.get(id) || sessionSubagentState.get(id)) return 'busy';
  if (!isSessionRunning(id)) return 'closed';
  return isAwaiting(id) ? 'awaiting' : 'open';
}

function projectName(session: AppSession): string {
  const found = projectHelpers().projectForSession(session);
  return found?.project.name ?? textOr(session.projectPath, '').split(/[\\/]/).filter(Boolean).pop() ?? '';
}

function latestOf(session: AppSession): Latest {
  const state = stateOf(session.sessionId);
  const action = startAction(state, session.type === 'terminal');
  return {
    session,
    title: cleanDisplayName(session.name || session.aiTitle || session.summary) ?? '',
    project: projectName(session),
    state,
    says: startSays(state, formatDate(new Date(sessionEventTime(session)))),
    action,
  };
}

/** Those that wait for an answer first, then the latest ones. */
export function latestSessions(): Latest[] {
  const all = new Map<string, AppSession>();
  for (const folder of app.cachedAllProjects) for (const session of folder.sessions) if (!session.archived) all.set(session.sessionId, session);
  const asks = (session: AppSession): boolean => attentionSessions.has(session.sessionId);
  return latestFirst([...all.values()], asks, sessionEventTime).map(latestOf);
}
