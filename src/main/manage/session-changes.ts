// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One change of update_sessions, and the same change back for undo_change:
// what is refused, what is there now, and the window's handler that makes it.

import { realOrResolved } from '../real-path';
import type { CachedSession, ControlLiveState, Project, SessionMeta, Track } from '../session-control-types';
import { refusedBy } from './channel-answer';
import type { Values } from './change-log';
import { CHANNELS, nameProblem, type SessionOp } from './change-tools';
import type { Applied } from './change-types';
import type { ManageSources } from './manage-types';
import type { ScopeRules } from './read-scope';

/** A change as the agent asks for it (update_sessions). */
export interface SessionChange {
  sessionId: string;
  op: SessionOp;
  name?: string;
  project?: string;
  track?: string;
}

export interface SessionChangesDeps {
  db: {
    getMeta(id: string): SessionMeta | null | undefined;
    readonly getCachedSessionInfo: (id: string) => CachedSession | null | undefined;
  };
  projects: {
    listProjects(): Project[];
    listTracks(projectId: string): Track[];
    isInside(folder: string, parent: string): boolean;
  };
  liveState: (id: string) => ControlLiveState | null | undefined;
  reads: {
    rowOf(id: string): { projectPath?: string | null };
    projectOfSession(id: string): Project | null | undefined;
  };
  scope: ScopeRules;
  app: Pick<ManageSources, 'ask' | 'restoreStar'>;
}

export const NOT_YOURS = 'Sessions can change their own project only. The user decides what sessions can read in Settings › CLIs & sessions.';
const UNKNOWN = 'There is no session with this id.';
const TERMINAL = 'That is a terminal, not a session of an agent.';
const STARTING = 'That session is still starting: try again once it has started.';
const OWN = 'This is your own session: you cannot archive or move it.';
const RUNNING = 'That session is running: stop it first.';
const MOVED = 'When it is resumed it gets the folders and local.sh of its new project.';

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const named = <T extends { id: string; name: string }>(rows: T[], given: string): T | undefined => rows.find((row) => row.id === given) ?? rows.find((row) => sameName(row.name, given));

const numberIn = (value: unknown): number | null => (typeof value === 'number' ? value : null);

export const holds = (current: Values, wanted: Values): boolean => Object.entries(wanted).every(([key, value]) => current[key] === value);

/** What an operation reads of a session's saved values. */
const READ: Record<SessionOp, (meta: SessionMeta) => Values> = {
  rename: ({ name = null }) => ({ name }),
  archive: ({ archived }) => ({ archived: !!archived }),
  unarchive: ({ archived }) => ({ archived: !!archived }),
  star: ({ starred }) => ({ starred: !!starred }),
  unstar: ({ starred }) => ({ starred: !!starred }),
  move: ({ projectId = null, trackId = null }) => ({ projectId, trackId }),
};

/** What the handler of an operation takes after the session's id. */
const ARGUMENTS: Record<SessionOp, (wanted: Values) => unknown[]> = {
  rename: ({ name }) => [name],
  archive: () => [true],
  unarchive: () => [false],
  star: () => [],
  unstar: () => [],
  move: ({ projectId, trackId }) => [projectId, trackId],
};

export class SessionChanges {
  private readonly deps: SessionChangesDeps;

  constructor(deps: SessionChangesDeps) {
    this.deps = deps;
  }

  /** Why the caller may not change this session at all, or null. */
  outOfReach(callerId: string, id: string): string | null {
    const { db, liveState, reads, scope } = this.deps;
    const live = liveState(id);
    if (live?.type === 'terminal') return TERMINAL;
    if (!live && !db.getCachedSessionInfo(id)) return UNKNOWN;
    return id === callerId || scope.mayLookInto(callerId, reads.projectOfSession(id)?.id) ? null : NOT_YOURS;
  }

  /** What an operation would change, as it is now. */
  valuesOf(id: string, op: SessionOp): Values {
    return READ[op](this.deps.db.getMeta(id) ?? {});
  }

  /** The values an agent asks for, or why it cannot have them. */
  wanted(change: SessionChange, id: string): { values: Values } | { error: string } {
    const { op } = change;
    if (op === 'rename') return this.newName(change.name);
    if (op === 'move') return this.destination(change, id);
    return { values: op === 'archive' || op === 'unarchive' ? { archived: op === 'archive' } : { starred: op === 'star' } };
  }

  private newName(given: string | undefined): { values: Values } | { error: string } {
    if (given === undefined) return { error: '"rename" needs "name".' };
    const name = given.trim();
    const problem = nameProblem(name);
    return problem ? { error: problem } : { values: { name: name || null } };
  }

  private destination({ project: given, track }: SessionChange, id: string): { values: Values } | { error: string } {
    if (given === undefined) return { error: '"move" needs "project": a name or an id, or "" for no project.' };
    if (given === '') return track ? { error: 'With no project there is no track.' } : this.noProject(id);
    const { projects } = this.deps;
    const project = named(projects.listProjects(), given);
    if (!project) return { error: `No project named "${given}".` };
    const found = track ? named(projects.listTracks(project.id), track) : null;
    if (found === undefined) return { error: `No track named "${track}" in ${project.name}.` };
    return { values: { projectId: project.id, trackId: found?.id ?? null } };
  }

  /** The app files a session that has no project by its folder, following links: such a move would not stay. */
  private noProject(id: string): { values: Values } | { error: string } {
    const { projects, reads } = this.deps;
    const folder = reads.rowOf(id).projectPath;
    const holder = folder && projects.listProjects().find((project) => projects.isInside(realOrResolved(folder), realOrResolved(project.root)));
    if (holder) return { error: `Its folder is in ${holder.name}, so it would go back there by itself.` };
    return { values: { projectId: null, trackId: null } };
  }

  private blocked(callerId: string, id: string, op: SessionOp): string | null {
    const live = this.deps.liveState(id);
    if (live?.starting) return STARTING;
    if (op !== 'archive' && op !== 'move') return null;
    if (id === callerId) return OWN;
    return op === 'archive' && live && !live.exited ? RUNNING : null;
  }

  /** What taking a star away drops, for the undo to give back. */
  private placeOf(id: string): Values {
    const { starTint = null, pinRank = null } = { ...this.deps.db.getMeta(id) };
    return { starTint, pinRank };
  }

  /** Makes the session's values the wanted ones, for update_sessions and undo_change alike. */
  async set(callerId: string, id: string, op: SessionOp, wanted: Values): Promise<Applied> {
    const refusal = this.blocked(callerId, id, op);
    if (refusal) return { error: refusal };
    const before = this.valuesOf(id, op);
    if (holds(before, wanted)) return { unchanged: true };
    const dropped = op === 'unstar' ? this.placeOf(id) : {};
    const error = await refusedBy(this.deps.app.ask, CHANNELS[op], id, ...ARGUMENTS[op](wanted));
    if (error) return { error };
    // Only an undo of an unstar wants these.
    if ('pinRank' in wanted) {
      this.deps.app.restoreStar(id, { starTint: numberIn(wanted.starTint), pinRank: numberIn(wanted.pinRank) });
    }
    return { before: { ...before, ...dropped }, after: this.valuesOf(id, op), targetProjectId: this.deps.reads.projectOfSession(id)?.id ?? null };
  }

  /** What an answer adds for an operation. */
  noteOf(op: SessionOp): { note?: string } {
    return op === 'move' ? { note: MOVED } : {};
  }
}
