// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window asks of the facts about the agents' knowledge (AgentFactsApi in src/common/ipc/agents-facts-api.d.ts):
// repositories, the check of what memories cite, the move of one to the repository, the notes proposed from what is
// counted and the references that are gone. Every argument is checked; a refusal is answered with `{ error }`.

import { fieldsOf, messageOf } from '../../common/unknown-values';
import type { IpcMainLike } from '../ipc/handler-types';
import { Refusal } from '../session-control-messages';
import type { AgentKnowledgeHub } from './knowledge';
import { learningsOf, proposeNote } from './learnings';
import { moveMemory, movePreview } from './memory-move';
import { invalidReferences } from './reference-report';

const MAX_ID = 200;
const MAX_PATH = 4096;

function textOfArg(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length > max) throw new Refusal('This is not a text.');
  return value;
}

function idOf(value: unknown): string {
  const id = textOfArg(value, MAX_ID);
  if (!id) throw new Refusal('This is not an id.');
  return id;
}

function handle(ipcMain: Pick<IpcMainLike, 'handle'>, channel: string, run: (...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, async (_event: unknown, ...args: unknown[]) => {
    try {
      return await run(...args);
    } catch (err) {
      return { error: messageOf(err) };
    }
  });
}

const DONE = { ok: true } as const;

function registerChecks(ipcMain: Pick<IpcMainLike, 'handle'>, knowledge: AgentKnowledgeHub): void {
  handle(ipcMain, 'get-agent-repositories', () => knowledge.repositories.all().map(({ key, name, projectIds }) => ({ key, name, projectIds })));
  handle(ipcMain, 'check-agent-memory', async (id) => {
    const profileId = knowledge.profile(idOf(id)).id;
    const changed = await knowledge.checks.all(profileId);
    if (changed) knowledge.changed(profileId);
    return { changed };
  });
  handle(ipcMain, 'verify-agent-memory', async (entryId, keep) => {
    const { id, profileId } = knowledge.memories.get(idOf(entryId));
    const stale = await knowledge.checks.verify(id, keep === true);
    knowledge.changed(profileId);
    return { ok: true, stale };
  });
}

function registerMove(ipcMain: Pick<IpcMainLike, 'handle'>, knowledge: AgentKnowledgeHub): void {
  handle(ipcMain, 'get-agent-memory-move', (entryId, file) => movePreview(knowledge.moves, idOf(entryId), file === null || file === undefined ? null : textOfArg(file, MAX_PATH)));
  handle(ipcMain, 'move-agent-memory', (entryId, file, before) => {
    const moved = moveMemory(knowledge.moves, idOf(entryId), textOfArg(file, MAX_PATH), textOfArg(before, Number.MAX_SAFE_INTEGER));
    knowledge.changed(moved.profileId);
    return DONE;
  });
}

export function registerAgentFacts(ipcMain: Pick<IpcMainLike, 'handle'>, knowledge: AgentKnowledgeHub): void {
  registerChecks(ipcMain, knowledge);
  registerMove(ipcMain, knowledge);
  handle(ipcMain, 'get-agent-learnings', (id) => learningsOf(knowledge.learning, knowledge.profile(idOf(id)).id));
  handle(ipcMain, 'propose-agent-note', (id, asked) => {
    const profileId = knowledge.profile(idOf(id)).id;
    const { projectId, kind, subject } = fieldsOf(asked);
    proposeNote(knowledge.learning, profileId, { projectId, kind, subject });
    knowledge.changed(profileId);
    return DONE;
  });
  handle(ipcMain, 'get-invalid-references', (projectId) => invalidReferences(knowledge.report, idOf(projectId)));
}
