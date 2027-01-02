// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scheduled tasks, put together from what main.ts has: the clock that starts
// them (schedule-clock.ts) and the watch of their conditions (schedules/watch.ts),
// which reads the repositories and hears what the sessions do.
import { asksNothing, WAITS_FOR_YES, writtenByOthers } from '../../../shared/src/schedule-bypass';
import { resolveOptions } from '../../../shared/src/session-config';
import { agentLaunches } from '../agents/agent-launch';
import { quotaReserve } from '../agents/quota-reserve';
import type { ScheduleCheckAnswer } from '../../common/ipc/p3-answers';
import { fieldsOf } from '../../common/unknown-values';
import { AGENT_CLIS } from '../../../shared/src/agent-profile';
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
  _awaiting?: unknown;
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
    resolveScheduleContext: (row: PlaceRow) => { error: string; target?: undefined } | { error?: undefined; target: { projectPath: string }; runtime?: string };
  };
  /** The settings that apply in a folder, where its Claude account may be chosen. */
  effectiveSettings?: (projectPath: string) => unknown;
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
    // One that waits for other sessions, a time, checks or a file goes on by itself (session-awaiting.ts): its run is not over.
    busy: !!(session._cliBusy || session._subagentsBusy || session._awaiting),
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

/** The Claude account the task's settings or its folder's name, if any: the start runs on it. */
function chosenAccount({ effectiveSettings }: ScheduleWiringDeps, projectPath: string, own: Record<string, unknown>): string | undefined {
  return textOrNull(resolveOptions('claude', fieldsOf(effectiveSettings?.(projectPath)), own)['claudeConfigDir']) ?? undefined;
}

/** How a scheduled task would start: what its launch uses (project-schedules.ts, the window's schedules-model.ts). */
function startOf(deps: ScheduleWiringDeps, id: string) {
  const { db, projects } = deps;
  const row = db.getSchedule(id);
  if (!row) return null;
  const context = projects.resolveScheduleContext(row);
  if (context.error !== undefined) return null;
  const { projectPath } = context.target;
  const cli = context.runtime ?? row.cli ?? 'claude';
  const agent = row.agentProfileId ? agentLaunches.scheduled(id) : null;
  const own = fieldsOf(agent?.config[cli] ?? fieldsOf(row.sessionConfig)[cli]);
  return { cli, projectPath, projectId: row.projectId ?? null, agent, own, account: cli === 'claude' ? chosenAccount(deps, projectPath, own) : undefined };
}

type ScheduleStart = NonNullable<ReturnType<typeof startOf>>;

/** The preflight of an agent's task, asked here: nobody is there to read it when the window starts the session. */
function refusalOf({ cli, projectId, projectPath, agent, account }: ScheduleStart): Promise<string | null> | null {
  const on = AGENT_CLIS.find((one) => one === cli);
  if (!agent) return null;
  return agentLaunches.startRefusal({ profileId: agent.profileId, projectId, projectPath, bySession: agent.bySession, ...(on && { cli: on }), ...(account && { claudeConfigDir: account }) });
}

/**
 * A task that starts from what others can write waits for the user's yes, when its session would ask nothing. The
 * condition is not read: what it waits for is still news after the yes.
 */
function bypassHold({ effectiveSettings }: ScheduleWiringDeps, id: string, { cli, projectPath, own }: ScheduleStart, saved: ReturnType<ReturnType<typeof createCheckStore>['get']>): string | null {
  if (!writtenByOthers(saved?.condition) || saved?.bypassAllowed) return null;
  const options = agentLaunches.scheduledOptions(id, cli, resolveOptions(cli, fieldsOf(effectiveSettings?.(projectPath)), own));
  return asksNothing(cli, options) ? WAITS_FOR_YES : null;
}

/**
 * A scheduled start that must wait (Bypass, the reserve, the agent's limit, the preflight): the reason goes with the
 * task's skipped starts, once for a start that is tried again and told the same.
 */
function holdOf(deps: ScheduleWiringDeps): (id: string, isRetry: boolean) => Promise<string | null> | null {
  const checks = createCheckStore(deps.db.database);
  return (id, isRetry) => {
    const start = startOf(deps, id);
    if (!start) return null;
    const { cli, projectId, agent, account } = start;
    const hold = bypassHold(deps, id, start, checks.get(id)) ?? quotaReserve.holdStart({ cli, projectId, agentId: agent?.profileId, account, bySession: agent?.bySession });
    if (!hold && !agent) return null;
    return Promise.resolve(hold)
      .then((why) => why ?? refusalOf(start))
      .then((why) => {
        if (why && !(isRetry && checks.get(id)?.skips?.[0]?.text === why)) checks.skip(id, new Date().toISOString(), why, true);
        return why;
      });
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
