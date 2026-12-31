// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window asks of the agents' memory, skills and actions (AgentKnowledgeApi in
// src/common/ipc/agents-api.d.ts). Every argument comes from a page and is checked here or by the book that takes
// it; a refusal is answered with `{ error }`. Only a window of this computer comes this way.

import { isList, messageOf } from '../../common/unknown-values';
import type { IpcMainLike } from '../ipc/handler-types';
import { Refusal } from '../session-control-messages';
import type { AgentKnowledgeHub } from './knowledge';

type Ipc = Pick<IpcMainLike, 'handle'>;
type Run = (...args: unknown[]) => unknown;

const MAX_ID = 200;
/** How many skills one import takes. */
export const MOST_IMPORTED = 100;

function idOf(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > MAX_ID) throw new Refusal('This is not an id.');
  return value;
}

const orNull = (value: unknown): string | null => (value === null || value === undefined ? null : idOf(value));

function yesOrNo(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Refusal('This is not a yes or a no.');
  return value;
}

function placeOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Refusal('This is not a place of the list.');
  return value;
}

function handle(ipcMain: Ipc, channel: string, run: Run): void {
  ipcMain.handle(channel, (_event: unknown, ...args: unknown[]) => {
    try {
      return run(...args);
    } catch (err) {
      return { error: messageOf(err) };
    }
  });
}

/** Tells the windows of the agent of what was changed. */
function told<T extends { profileId: string }>(knowledge: AgentKnowledgeHub, changed: T): T {
  knowledge.changed(changed.profileId);
  return changed;
}

const DONE = { ok: true } as const;

function registerMemory(ipcMain: Ipc, knowledge: AgentKnowledgeHub): void {
  const { memories } = knowledge;
  handle(ipcMain, 'get-agent-memory', (id) => {
    const entries = memories.list(idOf(id));
    return { entries, used: memories.used(entries), budget: memories.budget };
  });
  handle(ipcMain, 'add-agent-memory', (id, draft) => told(knowledge, memories.add(knowledge.profile(idOf(id)).id, draft)));
  handle(ipcMain, 'change-agent-memory', (entryId, change) => told(knowledge, memories.change(idOf(entryId), change)));
  handle(ipcMain, 'decide-agent-memory', (entryId, accept) => {
    told(knowledge, memories.decide(idOf(entryId), yesOrNo(accept)));
    return DONE;
  });
  handle(ipcMain, 'remove-agent-memory', (entryId) => {
    told(knowledge, memories.remove(idOf(entryId)));
    return DONE;
  });
}

function importAll(knowledge: AgentKnowledgeHub, profileId: string, paths: unknown): { ok: true; imported: number } {
  if (!isList(paths) || paths.length > MOST_IMPORTED) throw new Refusal('This is not a list of skills.');
  // All are read before one is copied.
  const read = paths.map((file: unknown) => knowledge.imports.read(file));
  for (const { words, source } of read) knowledge.skillBook.importOne(profileId, words, source);
  knowledge.changed(profileId);
  return { ok: true, imported: read.length };
}

function registerSkills(ipcMain: Ipc, knowledge: AgentKnowledgeHub): void {
  const { skillBook } = knowledge;
  handle(ipcMain, 'get-agent-skills', (id) => knowledge.skillList(idOf(id)));
  handle(ipcMain, 'save-agent-skill', (id, draft) => told(knowledge, skillBook.save(knowledge.profile(idOf(id)).id, draft)));
  handle(ipcMain, 'decide-agent-skill', (skillId, accept, seen) => {
    told(knowledge, skillBook.decide(idOf(skillId), yesOrNo(accept), seen));
    return DONE;
  });
  handle(ipcMain, 'set-agent-skill-on', (skillId, on) => {
    told(knowledge, skillBook.setOn(idOf(skillId), yesOrNo(on)));
    return DONE;
  });
  handle(ipcMain, 'remove-agent-skill', (skillId) => {
    told(knowledge, skillBook.remove(idOf(skillId)));
    return DONE;
  });
  handle(ipcMain, 'get-importable-skills', (projectId) => knowledge.imports.list(orNull(projectId)));
  handle(ipcMain, 'import-agent-skills', (id, paths) => importAll(knowledge, knowledge.profile(idOf(id)).id, paths));
}

function registerActions(ipcMain: Ipc, knowledge: AgentKnowledgeHub): void {
  const { actions } = knowledge;
  handle(ipcMain, 'get-agent-actions', (id) => actions.list(orNull(id)));
  handle(ipcMain, 'save-agent-action', (id, draft) => told(knowledge, actions.save(knowledge.profile(idOf(id)).id, draft)));
  handle(ipcMain, 'remove-agent-action', (actionId) => {
    told(knowledge, actions.remove(idOf(actionId)));
    return DONE;
  });
  handle(ipcMain, 'move-agent-action', (actionId, toIndex) => {
    told(knowledge, actions.move(idOf(actionId), placeOf(toIndex)));
    return DONE;
  });
}

export function registerAgentKnowledge(ipcMain: Ipc, knowledge: AgentKnowledgeHub): void {
  registerMemory(ipcMain, knowledge);
  registerSkills(ipcMain, knowledge);
  registerActions(ipcMain, knowledge);
}
