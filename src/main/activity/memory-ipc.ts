// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Activity tab asks about memory.md (memory-update.ts). Every argument
// comes from a page and is checked by hand, and nothing of the disk is touched
// for a project that did not turn the memory updates on.
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { ActivityIpcDeps } from './ipc';
import { memoryState, restoreMemory, startMemoryUpdate } from './memory-update';

type Bad = { error: string };

const NO_PROJECT: Bad = { error: 'There is no such project.' };
const OFF: Bad = { error: "Turn on Project memory updates in the project's settings first." };
const BAD_COPY: Bad = { error: 'That copy of memory.md cannot be read.' };

export function registerMemory(ipcMain: IpcMainLike, { guarded }: Pick<Wrappers, 'guarded'>, { service, projectOf, review }: Pick<ActivityIpcDeps, 'service' | 'projectOf' | 'review'>): void {
  /** The project that has the memory updates on: its own folder is where its memory.md is. */
  const projectIn = (projectId: unknown): { id: string; root: string } | Bad => {
    const project = typeof projectId === 'string' ? projectOf(projectId) : null;
    const root = project?.folders.at(0);
    if (!project || !root) return NO_PROJECT;
    const settings = service.settings(project.id);
    return settings.memory && settings.index ? { id: project.id, root } : OFF;
  };
  const forMemory = <T>(projectId: unknown, answer: (project: { id: string; root: string }) => T): T | Bad => {
    const found = projectIn(projectId);
    return 'error' in found ? found : answer(found);
  };

  ipcMain.handle(
    'get-activity-memory',
    guarded((projectId: unknown) => forMemory(projectId, ({ root }) => memoryState(root))),
  );
  ipcMain.handle(
    'start-memory-update',
    guarded((projectId: unknown) => forMemory(projectId, (project) => startMemoryUpdate(review, project))),
  );
  ipcMain.handle(
    'restore-memory',
    guarded((projectId: unknown, name: unknown, seen: unknown) => forMemory(projectId, ({ root }) => (typeof name === 'string' && typeof seen === 'string' ? restoreMemory({ root, now: review.now }, name, seen) : BAD_COPY))),
  );
}
