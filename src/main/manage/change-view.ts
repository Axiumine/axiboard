// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session's changes as the window shows them: the log's rows in words, with
// the names of today for what they were done to.

import type { SessionChangeRow } from '../../common/ipc/session-changes-api';
import type { UserUndo } from './change-control';
import type { Change, ChangeLog, Values } from './change-log';
import type { ProjectOp, SessionOp } from './change-tools';

export interface ChangeViewDeps {
  log: () => ChangeLog;
  names: {
    session(id: string): string;
    project(id: string): string | null | undefined;
    track(projectId: string, id: string): string | null | undefined;
  };
  undo: UserUndo;
}

type Names = ChangeViewDeps['names'];

const DONE_TO_A_SESSION: Record<SessionOp, string> = {
  rename: 'Renamed', archive: 'Archived', unarchive: 'Unarchived', star: 'Starred', unstar: 'Removed the star from', move: 'Moved',
};

const projectName = (names: Names, id: string): string => names.project(id) ?? 'a deleted project';

function theTrack(names: Names, projectId: string, id: string): string {
  const name = names.track(projectId, id);
  return name ? `the track “${name}”` : 'a deleted track';
}

/** What was done with a yes of the user's, or to a task, in words. */
const DONE_WITH_A_NAME: Record<string, string> = {
  start_task: 'Started the task', restart_task: 'Restarted the task', stop_task: 'Stopped the task',
  create_schedule: 'Created the scheduled task', update_schedule: 'Changed the scheduled task', enable_schedule: 'Turned on the scheduled task',
  disable_schedule: 'Turned off the scheduled task', run_schedule: 'Ran the scheduled task',
};

function described(names: Names, { op, targetId, targetProjectId, after }: Change): string {
  const made = op as SessionOp | ProjectOp;
  const project = String(targetProjectId);
  if (Object.hasOwn(DONE_WITH_A_NAME, op)) return `${DONE_WITH_A_NAME[op]} “${[after.name].join('')}”`;
  if (op === 'create_project') return `Created the project ${projectName(names, project)}`;
  if (op === 'attach_folder') return `Attached folders to ${projectName(names, project)}`;
  if (made === 'set') return names.project(targetId) ? `Changed the project ${names.project(targetId)}` : 'Changed a deleted project';
  if (made === 'add_track') return `Added a track to ${projectName(names, project)}`;
  if (made === 'set_track') return `Changed ${theTrack(names, project, targetId)} of ${projectName(names, project)}`;
  return `${DONE_TO_A_SESSION[made]} the session “${names.session(targetId)}”`;
}

const yesNo = (value: unknown): string => (value ? 'yes' : 'no');

/** One value of a change, by its key; the values it is with say which project a track is of. */
const LINES = {
  name: (_names: Names, value: unknown) => `Name: ${value === null ? 'its own title' : value as string}`,
  archived: (_names: Names, value: unknown) => `Archived: ${yesNo(value)}`,
  enabled: (_names: Names, value: unknown) => `On: ${yesNo(value)}`,
  folders: (_names: Names, value: unknown) => `Folders: ${[value].flat().join(', ')}`,
  starred: (_names: Names, value: unknown) => `Starred: ${yesNo(value)}`,
  status: (_names: Names, value: unknown) => `Status: ${value as string}`,
  snoozedUntil: (_names: Names, value: unknown) => `Snoozed until: ${value as string}`,
  projectId: (names: Names, value: unknown) => `Project: ${typeof value === 'string' ? projectName(names, value) : 'none'}`,
  trackId: (names: Names, value: unknown, { projectId }: Values) => (typeof value === 'string'
    ? `Track: ${names.track(String(projectId), value) ?? 'a deleted track'}`
    : 'Track: none'),
} satisfies Record<string, (names: Names, value: unknown, values: Values) => string>;

/** A star's colour and place are kept for the undo only. */
const lines = (names: Names, values: Values): string[] => Object.entries(values)
  .filter(([key]) => key in LINES)
  .map(([key, value]) => LINES[key as keyof typeof LINES](names, value, values));

export function createChangeView({ log, names, undo }: ChangeViewDeps) {
  const rowOf = (change: Change): SessionChangeRow => ({
    id: change.id, at: change.at, what: described(names, change), before: lines(names, change.before), after: lines(names, change.after),
    canUndo: !change.confirmed && change.targetType !== 'task' && change.undoneAt === null, undoneAt: change.undoneAt,
  });
  return {
    sessions: (): string[] => log().sessions(),
    list: (sessionId: string): SessionChangeRow[] => log().of(sessionId).map(rowOf),
    undo,
  };
}
