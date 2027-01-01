// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window asks of the squads, of the agents of the catalog that go back to what they were, and of the JSON files
// (src/common/ipc/agents-squads-api.d.ts). Every argument comes from a page and is checked here or by what it is given
// to; a file is read or written only where the user chose in the system's dialog.

import { readFile, stat, writeFile } from 'node:fs/promises';
import type { AgentsFileKind } from '../../common/ipc/agents-squads-api';
import { messageOf } from '../../common/unknown-values';
import type { IpcMainLike } from '../ipc/handler-types';
import { Refusal } from '../session-control-messages';
import type { AgentsFiles } from './agents-file/service';
import { changedAgents, restoreDefaultAgents } from './catalog-defaults';
import type { AgentProfiles } from './service';

/** The whole catalog with its instructions takes about 2 MB. */
const MOST_FILE = 12 * 1024 * 1024;
const TOO_LARGE = 'This file is too large for a list of agents or of squads.';

export interface SquadsIpcDeps {
  ipcMain: Pick<IpcMainLike, 'handle'>;
  agents: AgentProfiles;
  files: AgentsFiles;
  /** The system's dialogs over the window that asked: the file chosen, or null. */
  chooseSave: (event: unknown, name: string) => Promise<string | null>;
  chooseOpen: (event: unknown) => Promise<string | null>;
}

type Run = (...args: unknown[]) => unknown;

function idOf(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 200) throw new Refusal('This is not one of the list.');
  return value;
}

function kindOf(value: unknown): AgentsFileKind {
  if (value !== 'agents' && value !== 'squads') throw new Refusal('Choose the agents or the squads.');
  return value;
}

function fileTextOf(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new Refusal('There is nothing to import.');
  if (value.length > MOST_FILE) throw new Refusal(TOO_LARGE);
  return value;
}

/** A refusal, or a failure, is answered as `{ error }`. */
function handle(ipcMain: SquadsIpcDeps['ipcMain'], channel: string, run: Run): void {
  ipcMain.handle(channel, async (...args: unknown[]) => {
    try {
      return await run(...args);
    } catch (err) {
      return { error: messageOf(err) };
    }
  });
}

async function save({ files, chooseSave }: SquadsIpcDeps, event: unknown, kind: AgentsFileKind): Promise<unknown> {
  const { text, count } = files.text(kind, null);
  const file = await chooseSave(event, `axiboard-${kind}.json`);
  if (file === null) return { canceled: true };
  await writeFile(file, text);
  return { ok: true, count };
}

async function pick({ files, chooseOpen }: SquadsIpcDeps, event: unknown): Promise<unknown> {
  const file = await chooseOpen(event);
  if (file === null) return { canceled: true };
  if ((await stat(file)).size > MOST_FILE) throw new Refusal(TOO_LARGE);
  return files.read(fileTextOf(await readFile(file, 'utf8')));
}

function done(run: () => void): { ok: true } {
  run();
  return { ok: true };
}

function handleSquads({ ipcMain, agents: { squads } }: SquadsIpcDeps): void {
  handle(ipcMain, 'get-agent-squads', () => squads.state());
  handle(ipcMain, 'save-agent-squad', (_event, id, fields) => ({ id: squads.save(id === null ? null : idOf(id), fields) }));
  handle(ipcMain, 'duplicate-agent-squad', (_event, id) => ({ id: squads.duplicate(idOf(id)) }));
  handle(ipcMain, 'delete-agent-squad', (_event, id) => done(() => squads.remove(idOf(id))));
  handle(ipcMain, 'restore-agent-squad', (_event, id) => done(() => squads.restore(idOf(id))));
  handle(ipcMain, 'restore-default-squads', () => done(() => squads.restoreDefaults()));
}

export function registerSquadsIpc(deps: SquadsIpcDeps): void {
  const { ipcMain, agents, files } = deps;
  handleSquads(deps);
  handle(ipcMain, 'get-changed-agents', () => changedAgents(agents));
  handle(ipcMain, 'restore-default-agent', (_event, id) => agents.restoreDefault(idOf(id)));
  handle(ipcMain, 'restore-default-agents', () => ({ restored: restoreDefaultAgents(agents) }));
  handle(ipcMain, 'export-agents-file', (event, kind) => save(deps, event, kindOf(kind)));
  handle(ipcMain, 'get-agents-file', (_event, kind, squadId) => files.text(kindOf(kind), squadId === null ? null : idOf(squadId)));
  handle(ipcMain, 'pick-agents-file', (event) => pick(deps, event));
  handle(ipcMain, 'read-agents-file', (_event, text) => files.read(fileTextOf(text)));
  handle(ipcMain, 'import-agents-file', (_event, token) => files.import(idOf(token)));
}
