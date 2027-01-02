// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window asks of the agents and the squads of a repository (src/common/ipc/agents-repository-api.d.ts). Every
// argument comes from a page and is checked here; no path does, as only what a list gave is read or written. No phone has
// these.

import type { RepositoryItemKind } from '../../../common/ipc/agents-repository-api';
import { messageOf } from '../../../common/unknown-values';
import type { IpcMainLike } from '../../ipc/handler-types';
import { Refusal } from '../../session-control-messages';
import type { Asked } from './look';
import type { RepositoryTeams } from './service';

const TEXT_MAX = 4096;

type Run = (event: unknown, ...args: unknown[]) => unknown;

function textOf(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > TEXT_MAX) throw new Refusal('This is not one of the list.');
  return value;
}

function kindOf(value: unknown): RepositoryItemKind {
  if (value !== 'agent' && value !== 'squad') throw new Refusal('Choose an agent or a squad.');
  return value;
}

const askedOf = ([what, id, replace]: unknown[]): Asked => ({ what: kindOf(what), id: textOf(id), replace: replace === true });

/** A refusal, or a failure, is answered as `{ error }`. */
function handle(ipcMain: Pick<IpcMainLike, 'handle'>, channel: string, run: Run): void {
  ipcMain.handle(channel, async (event: unknown, ...args: unknown[]) => {
    try {
      return await run(event, ...args);
    } catch (err) {
      return { error: messageOf(err) };
    }
  });
}

export function registerRepositoryAgents(ipcMain: Pick<IpcMainLike, 'handle'>, teams: RepositoryTeams): void {
  handle(ipcMain, 'get-repository-agents', () => teams.list());
  handle(ipcMain, 'look-at-repository-item', (_event, repository, ...asked) => teams.look(textOf(repository), askedOf(asked)));
  handle(ipcMain, 'import-repository-item', (_event, token) => teams.import(textOf(token)));
  handle(ipcMain, 'preview-repository-write', (_event, repository, what, id) => teams.preview(textOf(repository), kindOf(what), textOf(id)));
  handle(ipcMain, 'write-repository-files', async (_event, token) => ({ ok: true, ...(await teams.write(textOf(token))) }));
  handle(ipcMain, 'stop-following-repository', (_event, what, id) => {
    teams.stop(kindOf(what), textOf(id));
    return { ok: true };
  });
}
