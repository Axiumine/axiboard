// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions started from an item or a phase of the plan, by the links the app keeps when it starts one (plan_links):
// those at work first, then the others, the last started first.
import type { PlanSession, PlanSessionsSource, PlanSessionState } from '../../../../shared/src/overview/sources-plan';
import type { ProjectPlan } from '../../../../shared/src/remote/dto';
import type { SessionState } from '../../session-states';
import type { ProjectSessions } from '../project-sessions';
import type { SourceReader } from '../reading';
import { OPEN_EVENTS, openStates, type OpenSessionsDeps } from './sessions';

export interface PlanSessionsDeps {
  pendingDiffs: OpenSessionsDeps['pendingDiffs'];
  sessions: Pick<ProjectSessions, 'isSession' | 'idNow' | 'titleOf'>;
  isArchived: (sessionId: string) => boolean;
}

/** A link as get-project-plan gives it. `entryId` is null for one made while the plan was in files, or by an older version. */
interface Link {
  file: string;
  itemText: string;
  sessionId: string;
  kind: string;
  at: string;
  entryId?: string | null;
}

/** More than a card has room for. */
const LISTED = 50;
const placeOf = ({ state }: PlanSession): number => (state === 'working' ? 0 : 1);

function stateOf(live: SessionState | undefined, isAsking: boolean): PlanSessionState {
  if (!live || live.exited) return 'closed';
  if (isAsking) return 'waiting';
  return live.busy || live.subagents ? 'working' : 'open';
}

/** What a link was made from, by the text it has now: by its id, or by its text when it has none. Null when it is gone. */
function itemOf(plan: ProjectPlan): (link: Link) => string | null {
  const entries = plan.plan.phases.flatMap(({ id, title, items }) => [{ id, text: title }, ...items]);
  const byId = new Map(entries.map(({ id, text }) => [id, text]));
  const texts = new Set(entries.map(({ text }) => text));
  return ({ entryId, itemText }) => {
    if (entryId) return byId.get(entryId) ?? null;
    return texts.has(itemText) ? itemText : null;
  };
}

/** The last link of each session: a session may be started again from another item. */
function lastLinks(links: readonly Link[], idNow: ProjectSessions['idNow']): Link[] {
  const started = links.filter(({ kind, file }) => kind === 'started' && file === 'plan').map((link) => ({ ...link, sessionId: idNow(link.sessionId) }));
  return [...new Map(started.map((link) => [link.sessionId, link])).values()];
}

export function planSessionsReader({ pendingDiffs, sessions, isArchived }: PlanSessionsDeps): SourceReader<PlanSessionsSource, 'now'> {
  return {
    kind: 'now',
    events: ['project-plan-changed', 'projects-changed', 'session-awaiting', ...OPEN_EVENTS],
    async read({ id }, { ask }) {
      const [plan, { states, asking }] = await Promise.all([ask<ProjectPlan & { links?: Link[] }>('get-project-plan', id, { archive: true }), openStates(ask, { pendingDiffs, sessions })]);
      const textOf = itemOf(plan);
      const listed = lastLinks(plan.links ?? [], sessions.idNow)
        .filter(({ sessionId }) => sessions.isSession(sessionId) && !isArchived(sessionId))
        .map((link): PlanSession => {
          const live = states.get(link.sessionId);
          const state = stateOf(live, asking.has(link.sessionId));
          return { sessionId: link.sessionId, title: sessions.titleOf(link.sessionId), state, ...(state === 'open' && live?.awaiting && { isAwaiting: true }), item: textOf(link), startedAt: Date.parse(link.at) };
        })
        .sort((a, b) => placeOf(a) - placeOf(b) || b.startedAt - a.startedAt);
      return { value: { sessions: listed.slice(0, LISTED), total: listed.length } };
    },
  };
}
