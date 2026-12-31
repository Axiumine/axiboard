// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window asks of the catalog of ready agents (src/common/ipc/agents-catalog-api.d.ts), and of the files the
// skills bring. Every argument comes from a page and is checked here; a refusal is answered with `{ error }`.

import { messageOf } from '../../common/unknown-values';
import type { IpcMainLike } from '../ipc/handler-types';
import { Refusal } from '../session-control-messages';
import type { AgentProfiles } from './service';

type Ipc = Pick<IpcMainLike, 'handle'>;

const MAX_TEXT = 200;

function textOf(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > MAX_TEXT) throw new Refusal('This is not a text of the list.');
  return value;
}

function handle(ipcMain: Ipc, channel: string, run: (...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, (_event: unknown, ...args: unknown[]) => {
    try {
      return run(...args);
    } catch (err) {
      return { error: messageOf(err) };
    }
  });
}

export function registerAgentCatalog(ipcMain: Ipc, agents: AgentProfiles): void {
  const { catalog } = agents;
  handle(ipcMain, 'get-agent-catalog', () => catalog.list());
  handle(ipcMain, 'get-catalog-agent', (id) => catalog.agent(textOf(id)));
  handle(ipcMain, 'get-catalog-skill', (name) => {
    const { words, ...skill } = catalog.skill(textOf(name));
    return { ...skill, body: words.body };
  });
  handle(ipcMain, 'get-catalog-skill-file', (name, path) => ({ text: catalog.fileText(textOf(name), textOf(path)) }));
  handle(ipcMain, 'adopt-catalog-agent', (id) => agents.adopt(textOf(id)));
  handle(ipcMain, 'get-agent-skill-file', (skillId, path, isWaiting) => ({ text: agents.knowledge.skillBook.fileText(textOf(skillId), textOf(path), isWaiting === true) }));
}
