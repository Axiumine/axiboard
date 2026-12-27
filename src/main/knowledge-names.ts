// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CBM name of each folder of the Node Knowledge tab (knowledge.ts): the one CBM has for it already, else
// one made from the folder, picked once and kept in the project's settings.

import path from 'node:path';
import { deps, memory } from './knowledge-state';
import { cleanName, saveSettings, settingsFor } from './knowledge-settings';
import { folderRow, PROJECT_MODE, samePath } from './knowledge-folders';
import { textOf, withoutTrailing } from './knowledge-text';
import type { CbmProject, FolderRow } from './knowledge-types';

// The names this module makes up are at most this long.
const NAME_MAX = 80;

function nameSafe(value: unknown): string {
  return withoutTrailing(
    textOf(value || '')
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^[^A-Za-z0-9]+/, ''),
    '-',
  );
}

function folderNameBase(folderPath: string): string {
  return (nameSafe(path.basename(folderPath)) || 'repo').slice(0, NAME_MAX - 4);
}

/**
 * A worktree's name says what it is in the Lens: its repository's name (the
 * one the main checkout has, else its folder's), -wt-, then its branch.
 */
function worktreeNameBase(folder: FolderRow, byFolder: Map<string, string>, listed: CbmProject[]): string {
  if (!folder.sourcePath) return folderNameBase(folder.path);
  const indexedSource = listed.find((p) => samePath(p.root_path, folder.sourcePath));
  const source = byFolder.get(folder.sourcePath) || (indexedSource && cleanName(indexedSource.name)) || folderNameBase(folder.sourcePath);
  const branch = nameSafe(folder.branch) || nameSafe(path.basename(folder.path)) || 'worktree';
  return withoutTrailing(`${source}-wt-${branch}`.slice(0, NAME_MAX - 4), '-.');
}

/** Every name the app has given, by folder, across projects: one folder keeps one name. */
export function assignedNames(): { byFolder: Map<string, string>; taken: Set<string> } {
  const byFolder = new Map<string, string>();
  const taken = new Set<string>();
  for (const project of deps.db.listProjects()) {
    const { names } = settingsFor(project.id);
    for (const [folder, name = ''] of Object.entries(names)) {
      // every folder held has a name
      if (!byFolder.has(folder)) byFolder.set(folder, name);
      taken.add(name);
    }
  }
  return { byFolder, taken };
}

export async function listProjects(): Promise<CbmProject[]> {
  const out: CbmProject[] = [];
  for (let offset = 0; offset < 5000; offset += 500) {
    const page = await deps.client.call('list_projects', { limit: 500, offset });
    const items = Array.isArray(page?.projects) ? page.projects : [];
    out.push(...items);
    if (!page?.has_more || !items.length) break;
  }
  return out;
}

/** The name of a folder no project has named yet; null for a project folder CBM is to name. */
async function newName(row: FolderRow | null, folderPath: string, { byFolder, taken, listed }: { byFolder: Map<string, string>; taken: Set<string>; listed: CbmProject[] | null }): Promise<string | null> {
  const indexed = listed || (await listProjects());
  const existing = indexed.find((p) => samePath(p.root_path, folderPath));
  if (existing && cleanName(existing.name)) return existing.name;
  // The project folder is named by CBM on its first index (index() reads the
  // name back), so an agent's session that starts there finds the same graph.
  if (row?.mode === PROJECT_MODE) return null;
  for (const p of indexed) taken.add(p.name);
  const base = row?.mode === 'worktree' ? worktreeNameBase(row, byFolder, indexed) : folderNameBase(folderPath);
  let name = base;
  let next = 2;
  while (taken.has(name)) {
    name = `${base}-${next}`;
    next += 1;
  }
  return name;
}

async function pickName(projectId: string, folderPath: string, listed: CbmProject[] | null): Promise<string | null> {
  const kept = settingsFor(projectId).names[folderPath];
  if (kept) return kept;
  const row = folderRow(projectId, folderPath);
  const worktree = row?.mode === 'worktree';
  const { byFolder, taken } = assignedNames();
  const name = byFolder.get(folderPath) || (await newName(row, folderPath, { byFolder, taken, listed }));
  if (name === null) return null;
  const fresh = settingsFor(projectId);
  fresh.names[folderPath] = name;
  if (worktree) fresh.worktrees[folderPath] = true;
  saveSettings(projectId, fresh);
  return name;
}

/** The CBM name of a folder, picked once (see the top of knowledge.ts). One at a time, so two folders never take the same name. */
export function nameFor(projectId: string, folderPath: string, listed: CbmProject[] | null = null): Promise<string | null> {
  const run = memory.naming.then(() => pickName(projectId, folderPath, listed));
  memory.naming = run.catch(() => {});
  return run;
}

export function knownName(projectId: string, folderPath: string): string {
  const name = settingsFor(projectId).names[folderPath];
  if (!name) {
    const err: Error & { code?: string } = new Error('This folder has no code graph yet: index it first');
    err.code = 'not-indexed';
    throw err;
  }
  return name;
}
