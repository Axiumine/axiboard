// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window asks about the agent profiles (src/common/ipc/agents-api.d.ts). Every argument comes from a page and
// is checked here or by the service; a wrong one, or a failure, is answered with `{ error }`.

import { messageOf } from '../../common/unknown-values';
import type { IpcMainLike } from '../ipc/handler-types';
import type { AgentProfiles } from './service';

type Ipc = Pick<IpcMainLike, 'handle'>;
type Answer = (event: unknown, ...args: unknown[]) => unknown;

const MAX_ID = 200;

/** A handler that answers what was thrown. */
const answering =
  (run: (...args: unknown[]) => unknown): Answer =>
  (_event, ...args) => {
    try {
      return run(...args);
    } catch (err) {
      return { error: messageOf(err) };
    }
  };

function idOf(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > MAX_ID) throw new Error('This is not an id.');
  return value;
}

function countOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('This is not a number of the list.');
  return value;
}

function oneOf<T extends string>(value: unknown, known: readonly T[]): T {
  const found = known.find((one) => one === value);
  if (found === undefined) throw new Error('This is not a choice of the list.');
  return found;
}

function registerChanges(ipcMain: Ipc, agents: AgentProfiles): void {
  ipcMain.handle(
    'create-agent-profile',
    answering((draft) => agents.create(draft)),
  );
  ipcMain.handle(
    'update-agent-profile',
    answering((id, change) => agents.update(idOf(id), change)),
  );
  ipcMain.handle(
    'approve-agent-profile',
    answering((id) => agents.approve(idOf(id))),
  );
  ipcMain.handle(
    'duplicate-agent-profile',
    answering((id) => agents.duplicate(idOf(id))),
  );
  ipcMain.handle(
    'set-agent-profile-status',
    answering((id, status) => agents.setStatus(idOf(id), oneOf(status, ['active', 'archived'] as const))),
  );
  ipcMain.handle(
    'move-agent-profile',
    answering((id, toIndex) => {
      agents.move(idOf(id), countOf(toIndex));
      return { ok: true };
    }),
  );
  ipcMain.handle(
    'reset-agent-profile',
    answering((id) => agents.reset(idOf(id))),
  );
  ipcMain.handle(
    'delete-agent-profile',
    answering((id) => ({ ok: true, pausedSchedules: agents.remove(idOf(id)) })),
  );
  ipcMain.handle(
    'restore-agent-revision',
    answering((id, revision) => agents.restore(idOf(id), countOf(revision))),
  );
}

export function registerAgents(ipcMain: Ipc, agents: AgentProfiles): void {
  ipcMain.handle(
    'get-agent-profiles',
    answering(() => agents.rows()),
  );
  ipcMain.handle(
    'get-agent-profile',
    answering((id) => agents.store.get(idOf(id))),
  );
  ipcMain.handle(
    'get-agent-revisions',
    answering((id) => agents.revisions(idOf(id))),
  );
  ipcMain.handle(
    'get-agent-sessions',
    answering((id, offset) => agents.sessions(idOf(id), countOf(offset))),
  );
  ipcMain.handle(
    'get-agent-templates',
    answering(() => agents.templates()),
  );
  ipcMain.handle(
    'get-agent-defaults',
    answering((projectId) => agents.defaults(idOf(projectId))),
  );
  ipcMain.handle(
    'set-agent-default',
    answering((scope, scopeId, profileId) => {
      agents.setDefault(oneOf(scope, ['project', 'track'] as const), idOf(scopeId), profileId === null ? null : idOf(profileId));
      return { ok: true };
    }),
  );
  registerChanges(ipcMain, agents);
}
