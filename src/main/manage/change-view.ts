// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session's changes as the window shows them: the log's rows in words, with
// the names of today for what they were done to.

import type { SessionChangeRow } from '../../common/ipc/session-changes-api';
import type { UserUndo } from './change-control';
import type { Change, ChangeLog, Values } from './change-log';
import type { SessionOp } from './change-tools';
import { isFinal } from './undo-change';

/** How what was changed is called today. */
export interface Names {
  session(id: string): string;
  project(id: string): string | null | undefined;
  track(projectId: string, id: string): string | null | undefined;
}

export interface ChangeViewDeps {
  log: () => ChangeLog;
  names: Names;
  undo: UserUndo;
}

const DONE_TO_A_SESSION: Record<string, string> = {
  rename: 'Renamed',
  archive: 'Archived',
  unarchive: 'Unarchived',
  star: 'Pinned',
  unstar: 'Unpinned',
  move: 'Moved',
} satisfies Record<SessionOp, string>;

const projectName = (names: Names, id: string): string => names.project(id) ?? 'a deleted project';

function theTrack(names: Names, projectId: string, id: string): string {
  const name = names.track(projectId, id);
  return name ? `the track “${name}”` : 'a deleted track';
}

/** What was done with a yes of the user's, or to a task, in words. */
const DONE_WITH_A_NAME: Record<string, string> = {
  start_task: 'Started the task',
  restart_task: 'Restarted the task',
  stop_task: 'Stopped the task',
  create_schedule: 'Created the scheduled task',
  update_schedule: 'Changed the scheduled task',
  enable_schedule: 'Turned on the scheduled task',
  disable_schedule: 'Turned off the scheduled task',
  run_schedule: 'Ran the scheduled task',
};

const DONE_TO_A_PROJECT: Record<string, string> = {
  create_project: 'Created the project',
  attach_folder: 'Attached folders to',
  detach_folder: 'Detached folders from',
  add_track: 'Added a track to',
  change_plan: 'Changed the plan of',
  add_note: 'Added a note to',
};

/** What the voice did to a session (voice/tools/record.ts). */
const DONE_BY_VOICE: Record<string, string> = {
  put_draft: 'Wrote a draft in',
  send_to_session: 'Sent a message to',
  watch: 'Watched',
  stop_session: 'Stopped',
};

/** What the voice did on the screen (voice/voice-changes.ts), by the end of its op. */
const DONE_ON_SCREEN = {
  look: 'Looked at',
  open: 'Opened',
  click: 'Clicked in',
  drag: 'Dragged in',
  scroll: 'Scrolled in',
  type: 'Typed in',
  keys: 'Pressed keys in',
};
export type ScreenAction = keyof typeof DONE_ON_SCREEN;
const isScreenAction = (op: string): op is ScreenAction => Object.hasOwn(DONE_ON_SCREEN, op);

/** A session has no title before its first message: its id says nothing to the user. */
function started(names: Names, id: string, project: string): string {
  const name = names.session(id);
  return name === id ? `Started a session in ${projectName(names, project)}` : `Started the session “${name}”`;
}

function described(names: Names, { op, targetType, targetId, targetProjectId, after }: Change): string {
  const project = String(targetProjectId);
  if (targetType === 'screen') return `${isScreenAction(op) ? DONE_ON_SCREEN[op] : 'Did something in'} ${targetId}`;
  if (op === 'start_session') return started(names, targetId, project);
  if (Object.hasOwn(DONE_WITH_A_NAME, op)) return `${DONE_WITH_A_NAME[op]} “${[after.name].join('')}”`;
  if (Object.hasOwn(DONE_TO_A_PROJECT, op)) return `${DONE_TO_A_PROJECT[op]} ${projectName(names, project)}`;
  if (op === 'set') return names.project(targetId) ? `Changed the project ${names.project(targetId)}` : 'Changed a deleted project';
  if (op === 'set_track') return `Changed ${theTrack(names, project, targetId)} of ${projectName(names, project)}`;
  return `${DONE_TO_A_SESSION[op] ?? DONE_BY_VOICE[op]} the session “${names.session(targetId)}”`;
}

const yesNo = (value: unknown): string => (value ? 'yes' : 'no');

/** One value of a change, by its key; the values it is with say which project a track is of. */
const LINES = new Map<string, (names: Names, value: unknown, values: Values) => string>(
  Object.entries({
    name: (_names: Names, value: unknown) => `Name: ${typeof value === 'string' ? value : 'its own title'}`,
    archived: (_names: Names, value: unknown) => `Archived: ${yesNo(value)}`,
    enabled: (_names: Names, value: unknown) => `On: ${yesNo(value)}`,
    folders: (_names: Names, value: unknown) => `Folders: ${[value].flat().join(', ')}`,
    starred: (_names: Names, value: unknown) => `Pinned: ${yesNo(value)}`,
    status: (_names: Names, value: unknown) => `Status: ${String(value)}`,
    snoozedUntil: (_names: Names, value: unknown) => `Snoozed until: ${String(value)}`,
    projectId: (names: Names, value: unknown) => `Project: ${typeof value === 'string' ? projectName(names, value) : 'none'}`,
    step: (_names: Names, value: unknown) => `Step of the plan: ${String(value)}`,
    outcome: (_names: Names, value: unknown) => `How it ended: ${String(value)}`,
    trackId: (names: Names, value: unknown, { projectId }: Values) => (typeof value === 'string' ? `Track: ${names.track(String(projectId), value) ?? 'a deleted track'}` : 'Track: none'),
  }),
);

/** A pin's colour and place are kept for the undo only. */
const lines = (names: Names, values: Values): string[] => Object.entries(values).flatMap(([key, value]) => LINES.get(key)?.(names, value, values) ?? []);

const onBoard = (names: Names, { targetProjectId, after }: Change): string => `On the Workboard of ${projectName(names, String(targetProjectId))}: ${[after.done].join('')}`;

/** A change in words, and whether it can be undone. */
export const changeRow = (names: Names, change: Change): SessionChangeRow => ({
  id: change.id,
  at: change.at,
  what: change.targetType === 'workboard' ? onBoard(names, change) : described(names, change),
  before: lines(names, change.before),
  after: lines(names, change.after),
  canUndo: !isFinal(change) && change.targetType !== 'task' && change.undoneAt === null,
  undoneAt: change.undoneAt,
});

export function createChangeView({ log, names, undo }: ChangeViewDeps) {
  return {
    sessions: (): string[] => log().sessions(),
    list: (sessionId: string): SessionChangeRow[] =>
      log()
        .of(sessionId)
        .map((change) => changeRow(names, change)),
    undo,
  };
}
