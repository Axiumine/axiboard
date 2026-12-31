// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions the start page offers, and what each of them waits for.
import { sessionEventTime } from '../../app/shell/activity';
import { app, attentionSessions, responseReadySessions, sessionBusyState, sessionSubagentState } from '../../app/shell/state';
import { cleanDisplayName, formatDate } from '../../ui/utils';
import { projectHelpers } from '../projects/helpers-island';
import { isSessionRunning } from '../sidebar/sessions/model';
import type { SidebarSession } from '../sidebar/types';

export type LatestAction = 'Answer' | 'Read' | 'Open' | 'Resume';

export interface Latest {
  session: SidebarSession;
  title: string;
  project: string;
  state: 'attention' | 'ready' | 'busy' | 'open' | 'closed';
  says: string;
  action: LatestAction;
}

/** How many are offered. */
const SHOWN = 4;

function stateOf(id: string): Latest['state'] {
  if (attentionSessions.has(id)) return 'attention';
  if (responseReadySessions.has(id)) return 'ready';
  if (sessionBusyState.get(id) || sessionSubagentState.get(id)) return 'busy';
  return isSessionRunning(id) ? 'open' : 'closed';
}

const WORDS: Record<Latest['state'], (when: string) => string> = {
  attention: () => 'waits for your answer',
  ready: (when) => `finished ${when}`,
  busy: () => 'working',
  open: (when) => `open, ${when}`,
  closed: (when) => `closed, ${when}`,
};

const ACTIONS: Record<Latest['state'], LatestAction> = { attention: 'Answer', ready: 'Read', busy: 'Open', open: 'Open', closed: 'Resume' };

function projectName(session: SidebarSession): string {
  const found = projectHelpers().projectForSession(session as never) as { project?: { name: string } } | null | undefined;
  return found?.project?.name ?? (session.projectPath ?? '').split(/[\\/]/).filter(Boolean).pop() ?? '';
}

function latestOf(session: SidebarSession): Latest {
  const state = stateOf(session.sessionId);
  // A terminal that ended has nothing to resume: it is opened again.
  const action = state === 'closed' && session.type === 'terminal' ? 'Open' : ACTIONS[state];
  return {
    session,
    title: cleanDisplayName(session.name || session.aiTitle || session.summary) ?? '',
    project: projectName(session),
    state,
    says: WORDS[state](formatDate(new Date(sessionEventTime(session as never)))),
    action,
  };
}

/** Those that wait for an answer first, then the latest ones. */
export function latestSessions(): Latest[] {
  const all = new Map<string, SidebarSession>();
  for (const folder of app.cachedAllProjects) for (const session of folder.sessions as SidebarSession[]) if (!session.archived) all.set(session.sessionId, session);
  const asks = (session: SidebarSession): number => (attentionSessions.has(session.sessionId) ? 1 : 0);
  return [...all.values()]
    .sort((a, b) => asks(b) - asks(a) || sessionEventTime(b as never) - sessionEventTime(a as never))
    .slice(0, SHOWN)
    .map(latestOf);
}
