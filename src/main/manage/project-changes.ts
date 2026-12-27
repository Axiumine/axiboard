// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What update_project does to a project and its tracks, and undo_change back.
// Closing one stops its scheduled tasks and reopening one starts them again, so
// neither is done while it would take work away or start some unasked: the
// user's yes comes first (reopen-project.ts).

import { fieldsOf } from '../../common/unknown-values';
import type { ControlLiveState, Project, ProjectSessionRow, SessionMeta, Track } from '../session-control-types';
import { refusedBy } from './channel-answer';
import type { Values } from './change-log';
import { CHANNELS } from './change-tools';
import type { Applied } from './change-types';
import type { ManageSources, ScheduleInfo } from './manage-types';
import { holds } from './session-changes';

export interface ProjectChangesDeps {
  db: { getMeta(id: string): SessionMeta | null | undefined };
  projects: {
    listProjects(): Project[];
    listTracks(projectId: string): Track[];
    isInside(folder: string, parent: string): boolean;
    listProjectSessions(projectId: string, archived?: boolean): ProjectSessionRow[];
  };
  liveStates: () => ControlLiveState[];
  reads: {
    projectOfSession(id: string): Project | null | undefined;
    projectHolding(folder: string): Project | null;
  };
  app: Pick<ManageSources, 'ask' | 'runningTasks' | 'schedules'>;
  /** The user's own undo, from the window: their scheduled tasks may start again. */
  byUser?: boolean;
}

/** A project, or one of its tracks. */
export interface Target {
  projectId: string;
  trackId: string | null;
}

/** A change that was made, with how many scheduled tasks it stopped. */
export type Outcome = Applied & { pausedSchedules?: number };

const GONE = 'It is not there any more.';
const IN_USE = 'That track is in use now, so it stays. Mark it done if it is not needed.';

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const statusOf = ({ status }: { status?: string | null }): string => (status === 'done' ? 'done' : 'active');
const counted = (count: number, what: string): string => `${count} ${what}${count === 1 ? '' : 's'}`;
const stillRunning = (count: number, kind: string, of: string, byUser: boolean): string => {
  const [are, them] = count === 1 ? ['is', 'it'] : ['are', 'them'];
  return `${counted(count, kind)} of ${of} ${are} running, so it stays open. Stop ${them}${byUser ? ' first' : ', or ask the user to close it'}.`;
};
const pick = (values: Values, keys: string[]): Values => Object.fromEntries(keys.map((key) => [key, values[key]]));

export class ProjectChanges {
  private readonly deps: ProjectChangesDeps;

  constructor(deps: ProjectChangesDeps) {
    this.deps = deps;
  }

  private projectOf(projectId: string): (Project & { snoozedUntil?: string | null }) | undefined {
    return this.deps.projects.listProjects().find((project) => project.id === projectId);
  }

  private trackOf({ projectId, trackId }: Target): Track | undefined {
    return this.deps.projects.listTracks(projectId).find((track) => track.id === trackId);
  }

  /** The name and status of a project or a track as they are, or null when it is gone. */
  valuesOf(target: Target): Values | null {
    const row = target.trackId ? this.trackOf(target) : this.projectOf(target.projectId);
    if (!row) return null;
    const snoozed = 'snoozedUntil' in row && row.snoozedUntil ? { snoozedUntil: row.snoozedUntil } : {};
    return { name: row.name, status: statusOf(row), ...snoozed };
  }

  private nameTaken({ projectId, trackId }: Target, name: string): string | null {
    const taken = this.deps.projects.listTracks(projectId).some((track) => track.id !== trackId && sameName(track.name, name));
    return taken ? `${this.projectOf(projectId)?.name} already has a track named "${name}".` : null;
  }

  /** The sessions and terminals running in it. */
  private runningSessions({ projectId, trackId }: Target): number {
    const { db, liveStates, reads } = this.deps;
    return liveStates().filter((session) => !session.exited && reads.projectOfSession(session.sessionId)?.id === projectId && (!trackId || (db.getMeta(session.sessionId) ?? session).trackId === trackId)).length;
  }

  /** The tasks running in its folders; a track has tasks of its own only when it has a folder of its own. */
  private runningTasks(target: Target): number {
    const { app, projects, reads } = this.deps;
    const tasks = app.runningTasks();
    if (!target.trackId) return tasks.filter((task) => reads.projectHolding(task.projectPath)?.id === target.projectId).length;
    const folder = this.trackOf(target)?.cwd;
    if (!folder || folder === this.projectOf(target.projectId)?.root) return 0;
    return tasks.filter((task) => projects.isInside(task.projectPath, folder)).length;
  }

  private busy(target: Target, name: string): string | null {
    const what = target.trackId ? `the track ${name}` : name;
    const byUser = !!this.deps.byUser;
    const sessions = this.runningSessions(target);
    if (sessions) return stillRunning(sessions, 'session', what, byUser);
    const tasks = this.runningTasks(target);
    return tasks ? stillRunning(tasks, 'task', what, byUser) : null;
  }

  /** The scheduled tasks that are on there and that closing stops, or reopening starts: not those a done track holds. */
  schedules({ projectId, trackId }: Target): ScheduleInfo[] {
    const done = new Set(
      this.deps.projects
        .listTracks(projectId)
        .filter((track) => track.status === 'done')
        .map((track) => track.id),
    );
    return this.deps.app.schedules().filter((schedule) => schedule.enabled && schedule.projectId === projectId && (trackId ? schedule.trackId === trackId : !done.has(schedule.trackId ?? '')));
  }

  /** What closing or reopening it would do: refused, or how many scheduled tasks stop. */
  private statusChange(target: Target, current: Values, status: unknown, confirmed: boolean): { error: string } | { pausedSchedules?: number } {
    if (status === undefined || status === current.status) return {};
    if (status === 'done') {
      const error = this.busy(target, String(current.name));
      return error ? { error } : { pausedSchedules: this.schedules(target).length };
    }
    const starting = this.schedules(target).length;
    if (!starting || confirmed || this.deps.byUser) return {};
    return { error: `It has ${counted(starting, 'scheduled task')} that would start again, so the user must say yes to it: use update_project.` };
  }

  /** Makes the name, the status or both of a project or a track the wanted ones. */
  async set(target: Target, wanted: Values, confirmed = false): Promise<Outcome> {
    const current = this.valuesOf(target);
    if (!current) return { error: GONE };
    if (holds(current, wanted)) return { unchanged: true };
    const taken = target.trackId && typeof wanted.name === 'string' ? this.nameTaken(target, wanted.name) : null;
    if (taken) return { error: taken };
    const effect = this.statusChange(target, current, wanted.status, confirmed);
    if ('error' in effect) return effect;
    const made = await this.apply(target, current, wanted);
    return 'error' in made ? made : { ...made, ...effect };
  }

  /** Through the window's handler, with what was there before and is there after. */
  private async apply(target: Target, current: Values, wanted: Values): Promise<Applied> {
    const channel = CHANNELS[target.trackId ? 'set_track' : 'set'];
    const error = await refusedBy(this.deps.app.ask, channel, target.trackId ?? target.projectId, wanted);
    if (error) return { error };
    const keys = Object.keys(wanted).filter((key) => key !== 'snoozedUntil');
    // Closing a project ends its snooze: kept, so that the undo gives it back.
    const before = pick(current, wanted.status === 'done' && current.snoozedUntil ? [...keys, 'snoozedUntil'] : keys);
    return { before, after: pick(fieldsOf(this.valuesOf(target)), keys), targetProjectId: target.projectId };
  }

  /** A new track; returns its id with the change. */
  async addTrack(projectId: string, name: string): Promise<{ error: string } | { trackId: string }> {
    const taken = this.nameTaken({ projectId, trackId: null }, name);
    if (taken) return { error: taken };
    const error = await refusedBy(this.deps.app.ask, CHANNELS.add_track, projectId, { name });
    if (error) return { error };
    const added = this.deps.projects.listTracks(projectId).find((track) => sameName(track.name, name));
    return { trackId: String(added?.id) };
  }

  private inUse(target: Target, track: Track): boolean {
    const { app, db, liveStates, projects } = this.deps;
    const inIt = (row: { trackId?: string | null }): boolean => row.trackId === target.trackId;
    return track.status === 'done' || !!track.cwd || !!track.cli || projects.listProjectSessions(target.projectId, true).some(inIt) || liveStates().some((session) => inIt(db.getMeta(session.sessionId) ?? session)) || app.schedules().some(inIt);
  }

  /** Takes back an add_track: only while the track is as it was added and nothing is in it. */
  async removeTrack(target: Target, added: Values): Promise<{ error: string } | null> {
    const track = this.trackOf(target);
    if (!track) return { error: GONE };
    if (!holds({ name: track.name }, added) || this.inUse(target, track)) return { error: IN_USE };
    const error = await refusedBy(this.deps.app.ask, CHANNELS.remove_track, target.trackId);
    return error ? { error } : null;
  }
}
