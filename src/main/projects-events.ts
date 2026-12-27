// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The modules that are told what happens to the projects (projects.ts).

import { state } from './projects-state';

// Modules told when a folder joins a project or leaves it (knowledge.js
// indexes a folder that joins a project with the code graph on, and gives a
// worktree a graph of its own while it is there):
// fn({ projectId, folder: { path, mode, sourcePath, branch }, change: 'attached' | 'detached' }).
// A folder that moves leaves from its old path and joins at the new one.
interface FolderChangeEvent {
  projectId: string;
  folder: { path: string; mode: string; sourcePath: string | null; branch: string | null };
  change: string;
}

const folderListeners: Array<(event: FolderChangeEvent) => void> = [];

export function onFolderChange(fn: (event: FolderChangeEvent) => void): void {
  if (typeof fn === 'function') folderListeners.push(fn);
}

// Modules told when a project is made, before its folders join it (knowledge.js
// turns the code graph on): fn({ projectId }).
const createdListeners: Array<(event: { projectId: string }) => void> = [];

export function onProjectCreated(fn: (event: { projectId: string }) => void): void {
  if (typeof fn === 'function') createdListeners.push(fn);
}

// Modules told when a project is deleted, after its folders were reported
// detached (knowledge.js deletes its project folder's graph): fn({ projectId, root }).
const deletedListeners: Array<(event: { projectId: string; root: string }) => void> = [];

export function onProjectDeleted(fn: (event: { projectId: string; root: string }) => void): void {
  if (typeof fn === 'function') deletedListeners.push(fn);
}

export function projectDeleted(projectId: string, root: string): void {
  for (const fn of deletedListeners) {
    try {
      fn({ projectId, root });
    } catch (err) {
      state.log.error?.('[projects] a project listener failed', err);
    }
  }
}

export function projectCreated(projectId: string): void {
  for (const fn of createdListeners) {
    try {
      fn({ projectId });
    } catch (err) {
      state.log.error?.('[projects] a project listener failed', err);
    }
  }
}

export function folderChanged(projectId: string, folder: { path: string; mode?: string | null; sourcePath?: string | null; branch?: string | null }, change: string): void {
  const event = {
    projectId,
    folder: { path: folder.path, mode: folder.mode || 'in-place', sourcePath: folder.sourcePath || null, branch: folder.branch || null },
    change,
  };
  for (const fn of folderListeners) {
    try {
      fn(event);
    } catch (err) {
      state.log.error?.('[projects] a folder listener failed', err);
    }
  }
}
