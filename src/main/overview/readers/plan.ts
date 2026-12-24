// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project's plan, with its archive, as the Plan tab asks for it; who closed what is done, by name; and the weeks its
// widgets count by, which are those of this computer, whatever time a phone that shows them has.
import type { ProjectPlan } from '../../../../shared/src/remote/dto';
import type { PlanCloser, PlanSource, PlanWeek } from '../../../../shared/src/overview/sources-plan';
import { dateText, monthOf } from '../../../../shared/src/overview/when';
import type { ProjectSessions } from '../project-sessions';
import type { SourceReader } from '../reading';

export interface PlanReaderDeps {
  sessions: Pick<ProjectSessions, 'ownerOf' | 'titleOf'>;
  /** The name of an app outside Axiboard, null for the id of anything else. */
  clientName: (id: string) => string | null;
}

/** How many weeks before this one there are: with this one, those a chart shows. */
const WEEKS_BEFORE = 7;

function closerOf(id: string, { sessions, clientName }: PlanReaderDeps): PlanCloser {
  const app = id === 'factory' ? 'Factory' : clientName(id);
  if (app !== null) return { name: app, hasSession: false };
  const isThere = sessions.ownerOf(id) !== undefined;
  return { name: isThere ? sessions.titleOf(id) || 'New session' : 'a session now gone', hasSession: isThere };
}

function closersOf({ plan, todos }: ProjectPlan, deps: PlanReaderDeps): Record<string, PlanCloser> {
  const entries = [...plan.phases.flatMap(phase => [phase, ...phase.items]), ...todos];
  const ids = new Set(entries.flatMap(({ doneBy }) => doneBy ?? []));
  return Object.fromEntries([...ids].map(id => [id, closerOf(id, deps)]));
}

/** The Mondays from `WEEKS_BEFORE` weeks ago to the next one. By the calendar: a week is not always as long as another. */
function weeksAt(now: number): PlanWeek[] {
  const today = new Date(now);
  const sinceMonday = (today.getDay() + 6) % 7;
  return Array.from({ length: WEEKS_BEFORE + 2 }, (_, index) => {
    const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - sinceMonday + (index - WEEKS_BEFORE) * 7);
    return { at: monday.getTime(), day: monday.getDate(), month: monthOf(monday) };
  });
}

function sinceOf({ datesSince }: ProjectPlan, now: number): PlanSource['since'] {
  const at = Date.parse(datesSince ?? '');
  return Number.isNaN(at) ? null : { at, day: dateText(at, now) };
}

export const planReader = (deps: PlanReaderDeps): SourceReader<PlanSource, 'now'> => ({
  kind: 'now',
  events: ['project-plan-changed'],
  async read({ id }, { ask, now }) {
    const plan = await ask<ProjectPlan>('get-project-plan', id, { archive: true });
    const time = now();
    return { value: { ...plan, closers: closersOf(plan, deps), weeks: weeksAt(time), since: sinceOf(plan, time) } };
  },
});
