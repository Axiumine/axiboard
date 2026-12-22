// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tools with which a session puts Axiboard in order: its sessions, a
// project and its tracks, and the undo of both. Which of the app's channels
// each operation goes through is said here, and nowhere chosen by an agent.

import { CHANGES, choice, schema, text, type Tool, type ToolProperty } from '../tool-schema';

const SESSION_OPS = ['rename', 'archive', 'unarchive', 'star', 'unstar', 'move'] as const;
export type SessionOp = typeof SESSION_OPS[number];
const PROJECT_OPS = ['set', 'add_track', 'set_track'] as const;
export type ProjectOp = typeof PROJECT_OPS[number];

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
export const nameProblem = (name: string): string | null => (
  /[\p{Cc}\p{Zl}\p{Zp}]|<!--/u.test(name) ? '"name" must be one line of plain text, without "<!--".' : null
);

const sessionChange: ToolProperty = {
  type: 'object',
  properties: {
    sessionId: text('The session.'),
    op: choice('What to do.', [...SESSION_OPS]),
    name: text('rename: the new name; "" for its own title.', { maxLength: 200 }),
    project: text('move: the project, by name or id; "" for none.', { maxLength: 200 }),
    track: text('move: a track of that project.', { maxLength: 200 }),
  },
  required: ['sessionId', 'op'],
  additionalProperties: false,
};

export const CHANGE_TOOLS: Tool[] = [
  {
    name: 'update_sessions',
    description: 'Put sessions in order: rename, star, archive or move them to a project or track. Sessions of your project (of any, if the user lets sessions read every project). Not one still starting; no archive of a running one; you cannot archive or move yourself. Each change is answered on its own.',
    inputSchema: schema({ changes: { type: 'array', description: 'Made in this order.', items: sessionChange, minItems: 1, maxItems: 50 } }, ['changes']),
    annotations: CHANGES,
  },
  {
    name: 'update_project',
    description: 'Change a project: "set" its name or status, "add_track", or "set_track" (name or status of a track). Status "done" closes it and stops its scheduled tasks: refused while sessions or tasks run in it. Reopening what has scheduled tasks on is refused. Yours, unless the user lets sessions read every project.',
    inputSchema: schema({
      op: choice('What to do.', [...PROJECT_OPS]),
      project: text('The project, by name or id; yours if left out.', { maxLength: 200 }),
      track: text('set_track: the track, by name or id.', { maxLength: 200 }),
      name: text('The new name.', { minLength: 1, maxLength: 100 }),
      status: choice('The new status.', ['active', 'done']),
    }, ['op']),
    annotations: CHANGES,
  },
  {
    name: 'undo_change',
    description: 'Undo your last change of update_sessions or update_project, or the one with this changeId. Refused if the value was changed since.',
    inputSchema: schema({ id: { type: 'integer', description: 'The changeId.', minimum: 1, maximum: Number.MAX_SAFE_INTEGER } }),
    annotations: CHANGES,
  },
];
