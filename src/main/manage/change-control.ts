// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What runs the tools of change-tools.ts. Every change that was made goes in
// the log, under the session that asked for it.

import type { UndoAnswer } from '../../common/ipc/session-changes-api';
import { fieldsOf, messageIn } from '../../common/unknown-values';
import type { Caller } from '../session-control-read';
import type { PlanTools } from '../session-control-tools';
import type { Project } from '../session-control-types';
import type { NewChange } from './change-log';
import { nameProblem, type ProjectOp } from './change-tools';
import { createAskUser, type AskUserDeps } from './ask-user';
import { confirmReopening } from './reopen-project';
import type { ManageSources, ScheduleInfo } from './manage-types';
import { ProjectChanges, type ProjectChangesDeps, type Target } from './project-changes';
import { NOT_YOURS, SessionChanges, type SessionChange, type SessionChangesDeps } from './session-changes';
import { UndoChange } from './undo-change';

export type UserUndo = (sessionId: string, id: number) => Promise<UndoAnswer>;

interface ProjectArgs {
  op: ProjectOp;
  project?: string;
  track?: string;
  name?: string;
  status?: string;
}

export interface ChangeControlDeps extends Omit<SessionChangesDeps, 'app' | 'reads' | 'projects' | 'db'>, Omit<ProjectChangesDeps, 'app' | 'reads' | 'projects' | 'db'>, Omit<AskUserDeps, 'app' | 'db'> {
  db: SessionChangesDeps['db'] & ProjectChangesDeps['db'] & AskUserDeps['db'];
  projects: SessionChangesDeps['projects'] & ProjectChangesDeps['projects'];
  reads: SessionChangesDeps['reads'] & ProjectChangesDeps['reads'];
  app: SessionChangesDeps['app'] & ProjectChangesDeps['app'] & AskUserDeps['app'] & Pick<ManageSources, 'changes' | 'offerUndo'>;
  /** Where a scheduled task runs, for the question of a reopening. */
  folderOfSchedule: (schedule: ScheduleInfo) => string;
  /** The projects' plans, for the undo of what the voice changed in one. */
  plans: PlanTools | undefined;
  /** The id a session has now, whatever it had before. */
  currentId: (id: string) => string;
  refuse: (message: string) => never;
}

const NO_PROJECT = 'This session is not in a project: name one with "project".';

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

type MadeChange = Omit<NewChange, 'sessionId' | 'projectId'>;

/** Null counts as left out, as it does for a tool's own arguments. */
function given(change: SessionChange): SessionChange;
function given(change: object): object {
  return Object.fromEntries(Object.entries(fieldsOf(change)).filter(([, value]) => value !== null));
}

class ChangeControl {
  private readonly deps: ChangeControlDeps;
  private readonly sessions: SessionChanges;
  private readonly projects: ProjectChanges;
  readonly undo: UndoChange;

  constructor(deps: ChangeControlDeps) {
    this.deps = deps;
    this.sessions = new SessionChanges(deps);
    this.projects = new ProjectChanges(deps);
    const { app, plans, refuse, scope, byUser } = deps;
    this.undo = new UndoChange({ app, log: () => app.changes(), sessions: this.sessions, projects: this.projects, plans, refuse, scope, byUser });
  }

  private record(callerId: string, change: MadeChange): number {
    const { app, reads } = this.deps;
    return app.changes().record({ sessionId: callerId, projectId: reads.projectOfSession(callerId)?.id ?? null, ...change });
  }

  async changeSession(callerId: string, asked: SessionChange) {
    const change = given(asked);
    const { op } = change;
    const id = this.deps.currentId(change.sessionId);
    const answer = { sessionId: id, op };
    const refusal = this.sessions.outOfReach(callerId, id);
    if (refusal) return { ...answer, error: refusal };
    const wanted = this.sessions.wanted(change, id);
    if ('error' in wanted) return { ...answer, ...wanted };
    const result = await this.sessions.set(callerId, id, op, wanted.values);
    if (!('after' in result)) return { ...answer, ...result };
    const changeId = this.record(callerId, { tool: 'update_sessions', op, targetType: 'session', targetId: id, ...result });
    return { ...answer, changeId, ...this.sessions.noteOf(op) };
  }

  /** The project an agent named, by its id or name, or its own; one it may change. */
  private chooseProject(callerId: string, wanted: string | undefined): Project {
    const { projects, reads, refuse, scope } = this.deps;
    if (wanted === undefined) return reads.projectOfSession(callerId) ?? refuse(NO_PROJECT);
    const rows = projects.listProjects();
    const project = rows.find((row) => row.id === wanted) ?? rows.find((row) => sameName(row.name, wanted)) ?? refuse(`No project named "${wanted}".`);
    return scope.mayLookInto(callerId, project.id) ? project : refuse(NOT_YOURS);
  }

  private chooseTrack(project: Project, wanted: string): string {
    const tracks = this.deps.projects.listTracks(project.id);
    const found = tracks.find((row) => row.id === wanted) ?? tracks.find((row) => sameName(row.name, wanted));
    return found?.id ?? this.deps.refuse(`No track named "${wanted}" in ${project.name}.`);
  }

  private async addTrack(callerId: string, project: Project, name: string) {
    const added = await this.projects.addTrack(project.id, name);
    if ('error' in added) return this.deps.refuse(added.error);
    const changeId = this.record(callerId, {
      tool: 'update_project',
      op: 'add_track',
      targetType: 'track',
      targetId: added.trackId,
      targetProjectId: project.id,
      before: {},
      after: { name },
    });
    return { project: { id: project.id, name: project.name }, track: { id: added.trackId, name }, changeId };
  }

  /** What "set" and "set_track" change, from what the agent gave. */
  private wantedOf({ op, track, name, status }: ProjectArgs): Record<string, unknown> {
    const { refuse } = this.deps;
    const wanted = { ...(name === undefined ? {} : { name: name.trim() }), ...(status === undefined ? {} : { status }) };
    if (!Object.keys(wanted).length || (op === 'set_track' && track === undefined)) {
      refuse(op === 'set' ? '"set" needs "name" or "status".' : '"set_track" needs "track", and "name" or "status".');
    }
    if (wanted.name === '') return refuse('"name" must not be blank.');
    return wanted.name === undefined ? wanted : { ...wanted, name: this.plain(wanted.name) };
  }

  private plain(name: string): string {
    const problem = nameProblem(name);
    return problem ? this.deps.refuse(problem) : name;
  }

  /** The project and, for a track, the track, under the names they have now. */
  private named(project: Project, target: Target) {
    const name = String(this.projects.valuesOf(target)?.name);
    if (!target.trackId) return { project: { id: project.id, name } };
    return { project: { id: project.id, name: project.name }, track: { id: target.trackId, name } };
  }

  /** Else "set" with a track would change the project. */
  private checkTrackGiven({ op, track }: ProjectArgs): void {
    if (track !== undefined && op !== 'set_track') this.deps.refuse('"track" goes with "set_track" only.');
  }

  /** True when what this does starts scheduled tasks again and the user said yes to it. */
  private async reopening(caller: Caller, target: Target, wanted: Record<string, unknown>, signal?: AbortSignal): Promise<boolean> {
    const current = this.projects.valuesOf(target);
    if (wanted.status !== 'active' || current?.status !== 'done') return false;
    const { folderOfSchedule: folderOf, refuse } = this.deps;
    const starting = () => this.projects.schedules(target);
    return confirmReopening({ askUser: createAskUser(this.deps), refuse }, caller, { what: String(current.name), starting, folderOf }, signal);
  }

  async updateProject(caller: Caller, args: ProjectArgs, signal?: AbortSignal) {
    const { refuse } = this.deps;
    this.checkTrackGiven(args);
    const project = this.chooseProject(caller.id, args.project);
    if (args.op === 'add_track') return this.addTrack(caller.id, project, this.plain(args.name?.trim() || refuse('"add_track" needs "name".')));
    const wanted = this.wantedOf(args);
    const target: Target = { projectId: project.id, trackId: args.op === 'set_track' ? this.chooseTrack(project, String(args.track)) : null };
    const confirmed = await this.reopening(caller, target, wanted, signal);
    const result = await this.projects.set(target, wanted, confirmed);
    if ('error' in result) return refuse(result.error);
    if ('unchanged' in result) return { ...this.named(project, target), unchanged: true };
    const { before, after, targetProjectId, pausedSchedules } = result;
    const changeId = this.record(caller.id, {
      tool: 'update_project',
      op: args.op,
      targetType: target.trackId ? 'track' : 'project',
      targetId: target.trackId ?? project.id,
      targetProjectId,
      before,
      after,
      confirmed,
    });
    return { ...this.named(project, target), changeId, ...(pausedSchedules === undefined ? {} : { pausedSchedules }) };
  }
}

/** The undo the window has for the user: the same one, saying why not to them. */
function userUndo(deps: ChangeControlDeps): UserUndo {
  const refuse = (message: string): never => {
    throw new Error(message);
  };
  const { undo } = new ChangeControl({ ...deps, refuse, byUser: true });
  return async (sessionId, id) => {
    try {
      await undo.undo(sessionId, id);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(messageIn(err)) };
    }
  };
}

export function createChangeControl(deps: ChangeControlDeps) {
  const control = new ChangeControl(deps);
  deps.app.offerUndo?.(userUndo(deps));
  return {
    update_sessions: async (caller: Caller, { changes }: { changes: SessionChange[] }) => {
      const results: Awaited<ReturnType<ChangeControl['changeSession']>>[] = [];
      for (const change of changes) results.push(await control.changeSession(caller.id, change));
      return { results };
    },
    update_project: (caller: Caller, args: ProjectArgs, signal?: AbortSignal) => control.updateProject(caller, args, signal),
    undo_change: (caller: Caller, { id }: { id?: number }) => control.undo.undo(caller.id, id),
  };
}
