// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// lsp/project-servers.js — which language servers each project uses.
//
// A project's choice is kept on its row (db.js, column lspServers):
//   { enabled: { [serverId]: true|false }, found: { [serverId]: { files, extensions } }, scanned: [folders] }
// When a folder joins the project (and the first time a project without a
// choice needs one) its languages are detected (lsp/detect.js) and the
// servers for them are turned on. A detection only turns servers on that
// have no choice yet: one the user turned off stays off. The project's
// Settings tab shows every server and changes the choice.
//
// Language servers run code of the project (build scripts, Gradle, MSBuild,
// the project's TypeScript), so they only start for files inside a project's
// folders: the folders the user attached, which the app also marks as
// trusted for Claude Code (claude-trust.js).

import path from 'path';
import { serverById } from './servers';
import { detectLanguages } from './detect';
import type { Found } from './detect';
import { createServerChoices, emptyChoice, savedFor } from './project-servers-choices';
import type { LspConfig, ProjectServersDb } from './project-servers-choices';
import { serverSummaries } from './project-servers-summary';
import type { Locate, LocatedServer, ServerSummary } from './project-servers-summary';

export type { LspConfig, ProjectServersDb, LocatedServer, ServerSummary };

export interface ProjectServersOptions {
  db: ProjectServersDb;
  detect?: (folder: string) => Promise<Found>;
  locate?: Locate | null;
  log?: { warn?: (message: string) => void };
}

export function within(folder: string, file: string): boolean {
  const rel = path.relative(folder, file);
  return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}

export function createProjectServers({ db, detect = detectLanguages, locate = null, log = console }: ProjectServersOptions) {
  const { config, save, projectFolders, ensureDetected, redetect } = createServerChoices(db, detect, log);

  /**
   * The project folder a file is in, the deepest one when folders nest:
   * { projectId, folder } or null for a file outside every project.
   */
  function folderOf(filePath: string): { projectId: string; folder: string } | null {
    if (!filePath || !path.isAbsolute(filePath)) return null;
    let best: { projectId: string; folder: string } | null = null;
    const consider = (projectId: string, folder: string): void => {
      if (folder && within(folder, filePath) && (!best || folder.length > best.folder.length)) best = { projectId, folder };
    };
    for (const project of db.listProjects()) consider(project.id, project.root);
    for (const row of db.listAllProjectFolders()) consider(row.projectId, row.path);
    return best;
  }

  /**
   * Whether the project uses `serverId`. Looks first at the folders not seen
   * yet (all of them for a project without a choice, a folder attached while
   * the language servers were switched off).
   */
  async function isEnabled(projectId: string, serverId: string): Promise<boolean> {
    const current = await ensureDetected(projectId);
    return savedFor(current.enabled, serverId) ?? false;
  }

  function setEnabled(projectId: string, serverId: string, on: unknown): { ok: true } | { error: string } {
    if (!serverById(serverId)) return { error: `Unknown language server: ${serverId}` };
    if (!db.getProject(projectId)) return { error: 'Project not found' };
    const current = config(projectId) || emptyChoice();
    save(projectId, { ...current, enabled: { ...current.enabled, [serverId]: !!on } });
    return { ok: true };
  }

  /**
   * Every server for the project's Settings: the ones found in its folders
   * first. Each: { id, label, languages, enabled, found, installed, path,
   * install, runsProjectCode, weight }.
   */
  async function summary(projectId: string, { detect = true }: { detect?: boolean } = {}): Promise<ServerSummary[]> {
    const current = detect ? await ensureDetected(projectId) : (config(projectId) || emptyChoice());
    return serverSummaries(current, locate);
  }

  return { config, ensureDetected, redetect, isEnabled, setEnabled, summary, folderOf, projectFolders };
}
