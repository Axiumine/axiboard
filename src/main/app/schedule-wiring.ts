// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scheduled tasks, put together from what main.ts has: the clock that starts
// them (schedule-clock.ts) and the watch of their conditions (schedules/watch.ts),
// which reads the repositories and hears what the sessions do.
import { quotaReserve } from '../agents/quota-reserve';
import type { ScheduleCheckAnswer } from '../../common/ipc/p3-answers';
import { fieldsOf } from '../../common/unknown-values';
import type { Sink } from '../broadcast';
import { quoted } from '../manage/confirm-text';
import type { SentNotification } from '../notification-center-types';
import { onConditionSaved, onSchedulesImported } from '../project-schedules';
import type { PlaceRow, ScheduleRow } from '../project-schedules';
import { createCheckStore } from '../schedules/check-store';
import { stopPrograms } from '../schedules/command';
import type { CheckDatabase } from '../schedules/check-store';
import { normalizeCondition } from '../schedules/condition';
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
    resolveScheduleContext: (row: PlaceRow) => { error: string; target?: undefined } | { error?: undefined; target: { projectPath: string } };
  };
  emit: ScheduleClockDeps['emit'];
  windowReady: () => boolean;
  log: ScheduleClockDeps['log'];
  /** The environment of the command of a condition. */
  env: NodeJS.ProcessEnv;
  /** The tasks changed: the pages read them again. */
  notify: () => void;
  /** The notification center, for the tasks that schedule files bring. */
  notifications?: { send(sessionId: string, sent: SentNotification, options: { always: boolean }): unknown };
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
function lookIn({ db, projects }: ScheduleWiringDeps, row: PlaceRow): Place | { error: string } {
  const context = projects.resolveScheduleContext(row);
  if (context.error !== undefined) return { error: context.error };
  const cwd = context.target.projectPath;
  const attached = row.projectId ? db.listProjectFolders(row.projectId).map((folder) => folder.path) : [];
  return { cwd, folders: [cwd, ...attached] };
}

function placeOf(deps: ScheduleWiringDeps, scheduleId: string): Place | null {
  const row = deps.db.getSchedule(scheduleId);
  const place = row ? lookIn(deps, row) : null;
  return place && 'cwd' in place ? place : null;
}

const textOrNull = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/** "Test check": the dialog's task as it stands, saved or not. */
async function testCheck(deps: ScheduleWiringDeps, watch: Watch, spec: unknown): Promise<ScheduleCheckAnswer> {
  const given = fieldsOf(spec);
  const condition = normalizeCondition(given.condition);
  if (!condition) return { error: 'Choose what to wait for' };
  const place = lookIn(deps, {
    projectId: textOrNull(given.projectId),
    trackId: textOrNull(given.trackId),
    cwd: textOrNull(given.cwd),
    cli: textOrNull(given.cli),
  });
  if ('error' in place) return place;
  return watch.test(place, condition, textOrNull(given.scheduleId));
}

function watchOf(deps: ScheduleWiringDeps): Watch {
  const { activeSessions, db, env, notify, log } = deps;
  return createWatch({
    store: createCheckStore(db.database),
    session: (id) => sessionNow(activeSessions.get(id)),
    placeOf: (id) => placeOf(deps, id),
    lastSession: (id) => db.getSchedule(id)?.lastSessionId ?? null,
    off: () => fieldsOf(db.getSetting('global')).scheduleConditions === false,
    read: (condition, place) => readSignals(condition, place, env),
    unseen: unseenCommits,
    now: () => new Date(),
    notify,
    log,
  });
}

/** A scheduled start the reserve or the agent's limit holds: the reason goes with the task's skipped starts. */
function holdOf({ db }: ScheduleWiringDeps): (id: string) => Promise<string | null> | null {
  const checks = createCheckStore(db.database);
  return (id) => {
    const row = db.getSchedule(id);
    if (!row) return null;
    const asked = quotaReserve.holdStart({ cli: row.cli ?? 'claude', projectId: row.projectId ?? null, agentId: row.agentProfileId });
    return (
      asked?.then((why) => {
        if (why) checks.skip(id, new Date().toISOString(), why);
        return why;
      }) ?? null
    );
  };
}

/** Tells the user of tasks that arrived off, from no session. */
function tellImported({ notifications }: ScheduleWiringDeps, names: string[]): void {
  const one = names.length === 1;
  notifications?.send(
    '',
    {
      kind: 'agent',
      title: one ? 'A new scheduled task is off' : `${names.length} new scheduled tasks are off`,
      body: `Axiboard found ${names.map(quoted).join(', ')} in ${one ? 'a schedule file' : 'schedule files'}. Turn ${one ? 'it' : 'them'} on in the scheduled tasks to let ${one ? 'it' : 'them'} run.`,
    },
    { always: true },
  );
}

type Schedules = ReturnType<typeof createScheduleClock> & {
  testCheck: (spec: unknown) => Promise<ScheduleCheckAnswer>;
  /** At the quit: the programs a check still runs are ended. */
  stop: () => void;
};

export function createSchedules(deps: ScheduleWiringDeps): Schedules {
  const { activeSessions, addSink, db, projects, emit, windowReady, log } = deps;
  const watch = watchOf(deps);
  addSink((channel, args) => {
    watch.sessionEvent(channel, args);
  });
  onConditionSaved((id) => {
    watch.saved(id);
  });
  onSchedulesImported((names) => {
    tellImported(deps, names);
  });
  const clock = createScheduleClock({
    projects,
    watch,
    emit,
    windowReady,
    log,
    held: holdOf(deps),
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
  return Object.assign(clock, { testCheck: (spec: unknown) => testCheck(deps, watch, spec), stop: stopPrograms });
}
