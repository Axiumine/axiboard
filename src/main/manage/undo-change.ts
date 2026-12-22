// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// undo_change: a change of the caller's made the other way, with the rules of
// the tool that made it, and only while what it wrote is still there.

import type { Change, ChangeLog, Values } from './change-log';
import type { SessionOp } from './change-tools';
import type { ProjectChanges, Target } from './project-changes';
import { holds, type SessionChanges } from './session-changes';

export interface UndoDeps {
  log: () => ChangeLog;
  sessions: SessionChanges;
  projects: ProjectChanges;
  refuse: (message: string) => never;
}

const NONE = 'There is no change of yours to undo.';
const NOT_YOURS = 'There is no change of yours with this id.';
const DONE = 'That change is already undone.';
const CONFIRMED = 'That change was confirmed by the user: undo_change does not cover it.';
const CHANGED = 'It was changed since: undo_change leaves it as it is.';

const OPPOSITE: Partial<Record<SessionOp, SessionOp>> = { archive: 'unarchive', unarchive: 'archive', star: 'unstar', unstar: 'star' };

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

  private async ofSession(callerId: string, { targetId, op, before, after }: Change): Promise<{ error: string } | null> {
    const { sessions } = this.deps;
    const made = op as SessionOp;
    if (!holds(sessions.valuesOf(targetId, made), after)) return { error: CHANGED };
    const result = await sessions.set(callerId, targetId, OPPOSITE[made] ?? made, before);
    return 'error' in result ? result : null;
  }

  private async ofProject({ targetType, targetId, targetProjectId, op, before, after }: Change): Promise<{ error: string } | null> {
    const { projects } = this.deps;
    const target: Target = targetType === 'track' ? { projectId: String(targetProjectId), trackId: targetId } : { projectId: targetId, trackId: null };
    if (op === 'add_track') return projects.removeTrack(target, after);
    const current = projects.valuesOf(target);
    // One that is gone is told so by set.
    if (current && !holds(current, after)) return { error: CHANGED };
    const result = await projects.set(target, restored(before));
    return 'error' in result ? result : null;
  }

  async undo(callerId: string, id: number | undefined) {
    const change = this.find(callerId, id);
    if (change.confirmed) this.deps.refuse(CONFIRMED);
    const failed = change.targetType === 'session' ? await this.ofSession(callerId, change) : await this.ofProject(change);
    if (failed) this.deps.refuse(failed.error);
    this.deps.log().markUndone(change.id);
    const { id: changeId, tool, op, targetType, targetId } = change;
    return { undone: { changeId, tool, op, targetType, targetId } };
  }
}
