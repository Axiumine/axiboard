// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scheduled tasks, put together from what main.ts has: the clock that starts
// them (schedule-clock.ts) and the watch of their conditions (schedules/watch.ts),
// which reads the repositories and hears what the sessions do.
import { fieldsOf } from '../../common/unknown-values';
import type { Sink } from '../broadcast';
import { onConditionSaved } from '../project-schedules';
import type { ScheduleRow } from '../project-schedules';
import { createCheckStore } from '../schedules/check-store';
import type { CheckDatabase } from '../schedules/check-store';
import { readSignals, unseenCommits } from '../schedules/signals';
import { createWatch } from '../schedules/watch';
import type { Place, SessionNow, Watch } from '../schedules/watch';
import { createScheduleClock } from './schedule-clock';
import type { ScheduleClockDeps } from './schedule-clock';

/** What is read of a session of main.ts's activeSessions. */
interface ScheduledSession {
  exited?: boolean;
  _cliBusy?: boolean;
  _subagentsBusy?: boolean;
  _titleAttention?: boolean;
  _needsAttention?: boolean;
  _statusAttention?: boolean;
}

export interface ScheduleWiringDeps {
  activeSessions: ReadonlyMap<string, ScheduledSession>;
  addSink: (sink: Sink) => unknown;
  db: {
    database: CheckDatabase;
    getSchedule: (id: string) => ScheduleRow | null;
    getSetting: (key: 'global') => unknown;
    listProjectFolders: (projectId: string) => { path: string }[];
  };
  projects: ScheduleClockDeps['projects'] & {
    schedulePausedReason: (row: ScheduleRow) => string | null;
    resolveScheduleContext: (row: ScheduleRow) => { error: string; target?: undefined } | { error?: undefined; target: { projectPath: string } };
  };
  emit: ScheduleClockDeps['emit'];
  windowReady: () => boolean;
  log: ScheduleClockDeps['log'];
  /** The environment of the command of a condition. */
  env: NodeJS.ProcessEnv;
  /** The tasks changed: the pages read them again. */
  notify: () => void;
}

/** A session as the watch reads it; null when it is not alive here. */
function sessionNow(session: ScheduledSession | undefined): SessionNow | null {
  if (!session) return null;
  return {
    busy: !!(session._cliBusy || session._subagentsBusy),
    asking: !!(session._titleAttention || session._needsAttention || session._statusAttention),
    worked: session._cliBusy !== undefined,
    exited: !!session.exited,
  };
}

/** Where a task looks: the folder it runs in, and for a project's task the project's folders too. */
function placeOf({ db, projects }: ScheduleWiringDeps, scheduleId: string): Place | null {
  const row = db.getSchedule(scheduleId);
  const context = row && projects.resolveScheduleContext(row);
  if (!row || !context || context.error !== undefined) return null;
  const cwd = context.target.projectPath;
  const attached = row.projectId ? db.listProjectFolders(row.projectId).map(folder => folder.path) : [];
  return { cwd, folders: [cwd, ...attached] };
}

function watchOf(deps: ScheduleWiringDeps): Watch {
  const { activeSessions, db, env, notify, log } = deps;
  return createWatch({
    store: createCheckStore(db.database),
    session: id => sessionNow(activeSessions.get(id)),
    placeOf: id => placeOf(deps, id),
    lastSession: id => db.getSchedule(id)?.lastSessionId ?? null,
    off: () => fieldsOf(db.getSetting('global')).scheduleConditions === false,
    read: (condition, place) => readSignals(condition, place, env),
    unseen: unseenCommits,
    now: () => new Date(),
    notify,
    log,
  });
}

export function createSchedules(deps: ScheduleWiringDeps): ReturnType<typeof createScheduleClock> {
  const { activeSessions, addSink, db, projects, emit, windowReady, log } = deps;
  const watch = watchOf(deps);
  addSink((channel, args) => { watch.sessionEvent(channel, args); });
  onConditionSaved((id) => { watch.saved(id); });
  return createScheduleClock({
    projects, watch, emit, windowReady, log,
    pausedReason: (id) => {
      const row = db.getSchedule(id);
      return row ? projects.schedulePausedReason(row) : null;
    },
    // A task whose last run is still working is skipped (projects.dueSchedules): working, not merely open.
    isBusy: (sessionId) => {
      const session = activeSessions.get(sessionId);
      return !!session && !session.exited && !!session._cliBusy;
    },
  });
}
