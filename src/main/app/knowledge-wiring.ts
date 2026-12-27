// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Node Knowledge (codebase-memory-mcp). knowledge.ts checks every folder against the project and
// fills in the CBM project name itself; cbm-client.ts is the app's one MCP session with CBM. What
// follows the projects and their repositories, and the tab's handlers (ipc/knowledge.ts). Moved
// from main.ts unchanged.

import { app } from 'electron';
import type { BrowserWindow } from 'electron';
import os from 'os';
import path from 'path';
import { messageIn } from '../../common/unknown-values';
import { register as registerKnowledge } from '../ipc/knowledge';
import { buildPtyEnv } from '../pty-env';
import type { CbmClientModule, CbmLocatorModule, DbModule, ElectronMain, KnowledgeModule } from '../main-types';

interface FolderChange {
  projectId: string;
  folder?: { path?: string } | null;
  change?: string;
}

export interface KnowledgeWiringDeps {
  ipcMain: ElectronMain['ipcMain'];
  dialog: ElectronMain['dialog'];
  dbModule: DbModule;
  log: NonNullable<Parameters<CbmClientModule['createCbmClient']>[0]['log']> & { warn: (...args: unknown[]) => void };
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: (channel: string, args: unknown[]) => void) => unknown;
  /** main.ts's modules that stay CommonJS, so it requires them. */
  cbmLocator: CbmLocatorModule;
  createCbmClient: CbmClientModule['createCbmClient'];
  knowledge: KnowledgeModule;
  projects: {
    syncProjectBrief: (id: string) => unknown;
    addBriefSection: (section: (id: string) => string | null) => unknown;
    onProjectCreated: (listener: (event: { projectId: string }) => void) => unknown;
    onFolderChange: (listener: (event: FolderChange) => void) => unknown;
    onProjectDeleted: (listener: (event: { projectId: string }) => void) => unknown;
  };
  watchRepo: (dir: string) => unknown;
  graphOff: (folders: string[], kept: string[]) => unknown;
  mainWindow: () => BrowserWindow | null;
}

/** What follows a project made, a folder attached or left, a project deleted and a repository moved. */
function followProjects({ projects, knowledge, log, addSink }: KnowledgeWiringDeps): void {
  // Projects with the code graph on get a "Code graph" section in their managed block.
  projects.addBriefSection((id) => knowledge.briefSection(id));
  // A new project starts with the graph on; a folder that joins such a project is indexed (a worktree
  // as a graph of its own, which it loses when it leaves).
  projects.onProjectCreated((event) => knowledge.projectCreated(event));
  projects.onFolderChange((event) => knowledge.folderChanged(event));
  // A deleted project's folder keeps its files but loses its graph (when no other project has it).
  projects.onProjectDeleted((event) => {
    knowledge.projectDeleted(event).catch((err: unknown) => log.warn('[knowledge] project deleted', messageIn(err)));
  });
  addSink((channel, args) => {
    if (channel === 'git-graph-repo-changed' && typeof args[0] === 'string') knowledge.scheduleRefresh(args[0]);
  });
}

export function createKnowledge(deps: KnowledgeWiringDeps) {
  const { ipcMain, dialog, dbModule, log, emit, cbmLocator, createCbmClient, knowledge, projects, watchRepo, graphOff, mainWindow } = deps;
  const configuredCbm = () => knowledge.globalSettings().binaryPath;
  const cbmClient = createCbmClient({
    locate: cbmLocator.createCbmLocate({ configured: configuredCbm }),
    env: () => buildPtyEnv(process.env),
    // CBM indexes the folder an MCP session starts in (auto_index). The app's own
    // session starts in the home folder, which CBM never indexes, so no graph of
    // an app folder is made (sessionLaunch still writes its configs in userData/cbm).
    cwd: () => os.homedir(),
    log,
    clientInfo: { name: 'axiboard', version: app.getVersion() },
  });
  knowledge.init({
    db: dbModule,
    log,
    projects,
    client: cbmClient,
    emit,
    watchRepo,
    syncBrief: (id) => projects.syncProjectBrief(id),
    cbmDir: () => path.join(app.getPath('userData'), 'cbm'),
    // What the app added to OpenCode's service for those folders goes (opencode-tools.ts).
    onGraphOff: (_projectId, folders, kept) => graphOff(folders, kept),
  });
  followProjects(deps);
  // The Node Knowledge tab's handlers.
  registerKnowledge(ipcMain, () => ({ knowledge, dialog, mainWindow: mainWindow(), log }));
  return { cbmClient, configuredCbm };
}
