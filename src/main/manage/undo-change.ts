// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// undo_change: a change of the caller's made the other way, with the rules of
// the tool that made it, only while what it wrote is still there and, for an
// agent, only where it may still make changes.

import { originOf } from '../../../shared/src/session-origin';
import type { PlanTools } from '../session-control-tools';
import type { Change, ChangeLog, Values } from './change-log';
import { isSessionOp, type SessionOp } from './change-tools';
import { refusedBy } from './channel-answer';
import type { ManageSources } from './manage-types';
import { undoPlan } from './plan-undo';
import type { ProjectChanges, Target } from './project-changes';
import type { ScopeRules } from './read-scope';
import { holds, NOT_YOURS as NOT_YOUR_PROJECT, type SessionChanges } from './session-changes';
import { workboard } from '../workboard/current';

export interface UndoDeps {
  app: Pick<ManageSources, 'ask' | 'schedules'>;
  log: () => ChangeLog;
  sessions: SessionChanges;
  projects: ProjectChanges;
  plans: PlanTools | undefined;
  refuse: (message: string) => never;
  scope: ScopeRules;
  /** The user's own undo, from the window: no project is out of their reach. */
  byUser: boolean | undefined;
}

const NONE = 'There is no change of yours to undo.';
const NOT_YOURS = 'There is no change of yours with this id.';
const DONE = 'That change is already undone.';
const CONFIRMED = 'That change was confirmed by the user: undo_change does not cover it.';
const CHANGED = 'It was changed since, so it is left as it is.';
const NO_BOARD = 'Axiboard cannot reach the Workboard now.';
const NEEDS_YES = 'Turning a scheduled task on needs the user: use update_schedules with "enable".';

const OPPOSITE: Partial<Record<SessionOp, SessionOp>> = { archive: 'unarchive', unarchive: 'archive', star: 'unstar', unstar: 'star' };

/** What is not of a session and has an opposite below; what was done to one has always. */
const HAS_OPPOSITE = new Set(['set', 'set_track', 'add_track', 'disable_schedule', 'change_plan']);

/**
 * Whether a change stays as it is: one the user said yes to, unless it is the
 * voice's and there is a way back. An agent may not undo what the user wanted;
 * of the voice it is the user who says "undo the last thing".
 */
export const isFinal = ({ sessionId, op, confirmed }: Pick<Change, 'sessionId' | 'op' | 'confirmed'>): boolean => confirmed && !(originOf(sessionId) === 'voice' && (isSessionOp(op) || HAS_OPPOSITE.has(op)));

/** A snooze whose time has passed is not given back: the app takes only one to come. */
function restored({ snoozedUntil, ...values }: Values): Values {
  return typeof snoozedUntil === 'string' && Date.parse(snoozedUntil) > Date.now() ? { ...values, snoozedUntil } : values;
}

export class UndoChange {
  private readonly deps: UndoDeps;

  constructor(deps: UndoDeps) {
    this.deps = deps;
  }

  /** The change to undo: the one with the id, or the caller's last. */
  private find(callerId: string, id: number | undefined): Change {
    const { log, refuse } = this.deps;
    if (id === undefined) return log().last(callerId) ?? refuse(NONE);
    const change = log().get(id);
    if (!change || change.sessionId !== callerId) return refuse(NOT_YOURS);
    return change.undoneAt === null ? change : refuse(DONE);
  }

  /** Why the agent may no longer make this change, or null. */
  private outOfReach(callerId: string, { targetType, targetId, targetProjectId, op, before }: Change): string | null {
    const { byUser, scope, sessions } = this.deps;
    if (byUser) return null;
    if (targetType !== 'session') return scope.mayLookInto(callerId, targetProjectId) ? null : NOT_YOUR_PROJECT;
    // A move is also taken back when it returns the session to a project of the caller's.
    if (op === 'move' && scope.mayLookInto(callerId, typeof before.projectId === 'string' ? before.projectId : null)) return null;
    return sessions.outOfReach(callerId, targetId);
  }

  private async ofSession(callerId: string, { targetId, op, before, after }: Change): Promise<{ error: string } | null> {
    const { sessions } = this.deps;
    if (!isSessionOp(op) || !holds(sessions.valuesOf(targetId, op), after)) return { error: CHANGED };
    const result = await sessions.set(callerId, targetId, OPPOSITE[op] ?? op, before);
    return 'error' in result ? result : null;
  }

  /** A task turned off: on again by the user only, as turning it on starts commands. */
  private async ofSchedule({ targetId }: Change): Promise<{ error: string } | null> {
    const { app, byUser } = this.deps;
    if (!byUser) return { error: NEEDS_YES };
    if (app.schedules().find((row) => row.id === targetId)?.enabled !== false) return { error: CHANGED };
    const error = await refusedBy(app.ask, 'update-schedule', targetId, { enabled: true });
    return error ? { error } : null;
  }

  private async ofProject({ sessionId, targetType, targetId, targetProjectId, op, before, after }: Change): Promise<{ error: string } | null> {
    const { plans, projects } = this.deps;
    if (op === 'change_plan') return undoPlan(plans, { projectId: targetId, before, after, by: sessionId });
    const target: Target = targetType === 'track' ? { projectId: String(targetProjectId), trackId: targetId } : { projectId: targetId, trackId: null };
    if (op === 'add_track') return projects.removeTrack(target, after);
    const current = projects.valuesOf(target);
    // One that is gone is told so by set.
    if (current && !holds(current, after)) return { error: CHANGED };
    const result = await projects.set(target, restored(before));
    return 'error' in result ? result : null;
  }

  /** A change of a board, taken back there but for what was changed again since. */
  private ofBoard({ targetId, targetProjectId }: Change): { error: string } | null {
    const answer = workboard.service?.revert(String(targetProjectId), targetId, { asAuthor: !this.deps.byUser });
    if (!answer) return { error: NO_BOARD };
    return answer.ok ? null : { error: answer.error };
  }

  private async opposite(callerId: string, change: Change): Promise<{ error: string } | null> {
    if (change.targetType === 'schedule') return this.ofSchedule(change);
    if (change.targetType === 'workboard') return this.ofBoard(change);
    return change.targetType === 'session' ? this.ofSession(callerId, change) : this.ofProject(change);
  }

  async undo(callerId: string, id: number | undefined) {
    const change = this.find(callerId, id);
    if (isFinal(change)) this.deps.refuse(CONFIRMED);
    const why = this.outOfReach(callerId, change);
    if (why) this.deps.refuse(why);
    const failed = await this.opposite(callerId, change);
    if (failed) this.deps.refuse(failed.error);
    this.deps.log().markUndone(change.id);
    const { id: changeId, tool, op, targetType, targetId } = change;
    return { undone: { changeId, tool, op, targetType, targetId } };
  }
}
