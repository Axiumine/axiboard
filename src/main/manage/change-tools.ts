// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tools with which a session puts Axiboard in order: its sessions, a
// project and its tracks, and the undo of both. Which of the app's channels
// each operation goes through is said here, and nowhere chosen by an agent.

import { CHANGES, choice, schema, text, type Tool, type ToolProperty } from '../tool-schema';

const SESSION_OPS = ['rename', 'archive', 'unarchive', 'star', 'unstar', 'move'] as const;
export type SessionOp = (typeof SESSION_OPS)[number];
export const isSessionOp = (op: string): op is SessionOp => SESSION_OPS.some((one) => one === op);
const PROJECT_OPS = ['set', 'add_track', 'set_track'] as const;
export type ProjectOp = (typeof PROJECT_OPS)[number];

/** The channel, as a window calls it, of each operation; remove_track is undo_change's, of an add_track. */
export const CHANNELS: Record<SessionOp | ProjectOp | 'remove_track', string> = {
  rename: 'rename-session',
  archive: 'archive-session',
  unarchive: 'archive-session',
  star: 'toggle-star',
  unstar: 'toggle-star',
  move: 'set-session-assignment',
  set: 'update-project',
  add_track: 'create-track',
  set_track: 'update-track',
  remove_track: 'delete-track',
};

/** Why a name an agent gives is not taken, or null: it goes into lists and into the brief every session reads. */
export const nameProblem = (name: string): string | null => (/[\p{Cc}\p{Zl}\p{Zp}]|<!--/u.test(name) ? '"name" must be one line of plain text, without "<!--".' : null);

const sessionChange: ToolProperty = {
  type: 'object',
  properties: {
    sessionId: text('Which.'),
    op: choice('Do.', [...SESSION_OPS]),
    name: text('rename: "" for its own title.', { maxLength: 200 }),
    project: text('move: the project, by name or id; "" for none.', { maxLength: 200 }),
    track: text('move: a track of that project.', { maxLength: 200 }),
  },
  required: ['sessionId', 'op'],
  additionalProperties: false,
};

export const CHANGE_TOOLS: Tool[] = [
  {
    name: 'update_sessions',
    description: 'Rename, star, archive or move sessions of your project (any, if sessions read all). No archive of a running one; not one starting.',
    inputSchema: schema({ changes: { type: 'array', description: 'In order.', items: sessionChange, minItems: 1, maxItems: 50 } }, ['changes']),
    annotations: CHANGES,
  },
  {
    name: 'update_project',
    description: 'A project: "done" closes it and stops its schedules, not while anything runs. Reopening with schedules asks the user.',
    inputSchema: schema(
      {
        op: choice('Do.', [...PROJECT_OPS]),
        project: text('The project, by name or id; yours if left out.', { maxLength: 200 }),
        track: text('set_track: the track, by name or id.', { maxLength: 200 }),
        name: text('New.', { minLength: 1, maxLength: 100 }),
        status: choice('New.', ['active', 'done']),
      },
      ['op'],
    ),
    annotations: CHANGES,
  },
  {
    name: 'undo_change',
    description: 'Undo your last change of update_sessions or update_project, or the one with this changeId. Refused if the value was changed since.',
    inputSchema: schema({ id: { type: 'integer', description: 'The changeId.', minimum: 1, maximum: Number.MAX_SAFE_INTEGER } }),
    annotations: CHANGES,
  },
];
