// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The choice of language servers saved for each project (project-servers.ts): read, saved, and filled in by looking at
// its folders.

import { mergeFound } from './detect';
import type { Found } from './detect';
import { saidBy } from '../../common/unknown-values';

/** A project's saved choice (column lspServers). */
export interface LspConfig {
  enabled: Record<string, boolean>;
  found: Found;
  scanned: string[];
}

/** The parts of db.js these functions use. */
export interface ProjectServersDb {
  getProjectLspServers(projectId: string): unknown;
  setProjectLspServers(projectId: string, value: LspConfig): unknown;
  getProject(projectId: string): { root: string } | null | undefined;
  listProjectFolders(projectId: string): Array<{ path: string }>;
  listProjects(): Array<{ id: string; root: string }>;
  listAllProjectFolders(): Array<{ projectId: string; path: string }>;
}

type Detect = (folder: string) => Promise<Found>;
interface Log {
  warn?: (message: string) => void;
}

export const emptyChoice = (): LspConfig => ({ enabled: {}, found: {}, scanned: [] });

/** What is saved for a server, if anything is. */
export const savedFor = <T>(record: Record<string, T>, serverId: string): T | undefined => record[serverId];

/** `current` with the folders of `todo` looked at, and the servers for what they hold turned on. */
async function lookAt(current: LspConfig, todo: string[], detect: Detect, log: Log): Promise<LspConfig> {
  let found = current.found;
  for (const folder of todo) {
    try {
      found = mergeFound(found, await detect(folder));
    } catch (err) {
      log.warn?.(`[lsp] could not look at ${folder}: ${saidBy(err)}`);
    }
  }
  const enabled = { ...current.enabled };
  for (const id of Object.keys(found)) if (savedFor(enabled, id) === undefined) enabled[id] = true;
  return { enabled, found, scanned: [...current.scanned, ...todo] };
}

export function createServerChoices(db: ProjectServersDb, detect: Detect, log: Log) {
  const pending = new Map<string, Promise<unknown>>(); // projectId → the detection running for it

  function config(projectId: string): LspConfig | null {
    const saved = db.getProjectLspServers(projectId);
    return saved && typeof saved === 'object' ? { ...emptyChoice(), ...saved } : null;
  }

  function save(projectId: string, value: LspConfig): void {
    db.setProjectLspServers(projectId, value);
  }

  /** The folders of a project: its own folder and the ones attached to it. */
  function projectFolders(projectId: string): string[] {
    const project = db.getProject(projectId);
    if (!project) return [];
    return [project.root, ...db.listProjectFolders(projectId).map((f) => f.path)].filter(Boolean);
  }

  /** Detect the folders not looked at yet and turn on the servers they need. */
  function ensureDetected(projectId: string, folders: string[] = projectFolders(projectId)): Promise<LspConfig> {
    const run = (pending.get(projectId) || Promise.resolve()).then(async (): Promise<LspConfig> => {
      const current = config(projectId) || emptyChoice();
      const todo = folders.filter((f) => !current.scanned.includes(f));
      if (!todo.length && config(projectId)) return current;
      const next = await lookAt(current, todo, detect, log);
      save(projectId, next);
      return next;
    });
    pending.set(
      projectId,
      run.catch(() => {}),
    );
    return run;
  }

  /** Look at every folder again ("Detect again"): the counts are new; choices made stay. */
  async function redetect(projectId: string): Promise<LspConfig> {
    const current = config(projectId) || emptyChoice();
    save(projectId, { ...current, found: {}, scanned: [] });
    return ensureDetected(projectId);
  }

  return { config, save, projectFolders, ensureDetected, redetect };
}
