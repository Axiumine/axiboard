// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's language servers (lsp/). Started for a file inside a project's folders, when that
// project has the server on (its Settings tab) and the server is installed on this computer:
// nothing is downloaded. One process per window, folder and server (lsp/manager.ts), spoken to by
// the window's editors over lsp-send / lsp-message. Their handlers, the editor's Format Document
// and Go to Definition (ipc/lsp.ts). Moved from main.ts unchanged.

import { app, BrowserWindow, webContents } from 'electron';
import type { WebContents } from 'electron';
import fs from 'fs';
import path from 'path';
import { emit } from '../broadcast';
import { createFormatter } from '../formatter';
import { register as registerLsp } from '../ipc/lsp';
import type { LspDeps } from '../ipc/lsp';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import { textsOf, writeFileEdits } from '../lsp/apply-edits';
import { findDefinitionInGraph } from '../lsp/graph-definition';
import { locateServer, loginPath, serverPath } from '../lsp/locate';
import { createLspManager } from '../lsp/manager';
import { createProjectServers } from '../lsp/project-servers';
import { DEVICE_OWNER } from '../lsp/headless';
import { DeviceSessions } from '../lsp/device-sessions';
import { readSourceText } from '../ipc/editor-navigation';
import type { CodeHost } from '../lsp/device-code';
import { buildPtyEnv } from '../pty-env';
import { saidBy } from '../../common/unknown-values';
import type { DbModule, GlobalSettings } from '../main-types';

interface FolderChange {
  projectId: string;
  folder?: { path?: string } | null;
  change?: string;
}

export interface LspWiringDeps {
  ipcMain: IpcMainLike;
  db: DbModule;
  log: LspDeps['log'] & { warn: (...args: unknown[]) => void; info: (...args: unknown[]) => void };
  getSetting: (key: 'global') => GlobalSettings | null | undefined;
  projects: { onFolderChange: (listener: (event: FolderChange) => void) => unknown };
  wrappers: Wrappers;
  /** main.ts's state made after this, read when an editor asks. */
  late: () => Pick<LspDeps, 'settingsPatcher' | 'knowledge' | 'mainWindow' | 'dialog'>;
}

function lspDataDir(): string {
  const dir = path.join(app.getPath('userData'), 'lsp');
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* a server says so when it needs the folder */
  }
  return dir;
}

/** The servers of each project, and the processes that run them. */
function createServers({ db, log, getSetting }: LspWiringDeps) {
  // The app's switch (Settings › Editor, "Language servers"): off, no server starts anywhere.
  const languageServersOn = () => (getSetting('global') || {}).languageServers !== false;
  const lspProjects = createProjectServers({
    db,
    log,
    locate: (server) => locateServer(server, { root: '', dataDir: lspDataDir() }),
  });
  // What a paired device asks of a server goes through a client with no window, one for each device (lsp/device-sessions.ts).
  const sessions = new DeviceSessions(() => lspManager);
  const lspManager = createLspManager({
    projectServers: lspProjects,
    locate: (server, context) => locateServer(server, context),
    send: (ownerId, channel, ...args) => {
      if (ownerId <= DEVICE_OWNER) {
        sessions.receive(ownerId, channel, ...args);
        return;
      }
      // Below it are the windows of Axiboard Server's interface, which hear the engine as a client does (broadcast.ts).
      if (ownerId < DEVICE_OWNER) {
        emit(channel, ...args);
        return;
      }
      const target = webContents.fromId(ownerId);
      if (target && !target.isDestroyed()) target.send(channel, ...args);
    },
    log,
    dataDir: lspDataDir(),
    env: async () => ({ ...buildPtyEnv(process.env), PATH: serverPath({ login: await loginPath() }) }),
    isOn: languageServersOn,
  });
  return { lspProjects, lspManager, languageServersOn, sessions };
}

/** A window's servers stop with it. */
function createOwnerWatch(lspManager: { closeOwner: (ownerId: number) => unknown }) {
  const lspOwners = new Set<number>();
  return (sender: WebContents | null | undefined): void => {
    if (!sender || lspOwners.has(sender.id)) return;
    const id = sender.id;
    lspOwners.add(id);
    sender.once('destroyed', () => {
      lspOwners.delete(id);
      void lspManager.closeOwner(id);
    });
  };
}

export function createLspWiring(deps: LspWiringDeps) {
  const { ipcMain, log, projects, wrappers, late } = deps;
  const { lspProjects, lspManager, languageServersOn, sessions } = createServers(deps);
  const watchLspOwner = createOwnerWatch(lspManager);
  // A folder that joins a project turns on the servers of the languages it has
  // (with the switch off it is looked at later, the first time a server is needed).
  projects.onFolderChange((event) => {
    if (event.change !== 'attached' || !event.folder?.path || !languageServersOn()) return;
    lspProjects.ensureDetected(event.projectId, [event.folder.path]).catch((err: unknown) => log.warn(`[lsp] detection failed: ${saidBy(err)}`));
  });
  // Format Document and Format Selection (formatter.ts): the project's Prettier, else the app's.
  const formatter = createFormatter({ folderOf: (f) => lspProjects.folderOf(f), log });
  registerLsp(ipcMain, wrappers, () => ({
    ...late(),
    lspManager,
    lspProjects,
    watchLspOwner,
    languageServersOn,
    lspEdits: { textsOf, writeFileEdits },
    formatter,
    findDefinitionInGraph,
    BrowserWindow,
    log,
  }));
  const codeHost: CodeHost = {
    sessions,
    formatter,
    graph: {
      folderOf: (f) => lspProjects.folderOf(f),
      query: (projectId, folder, tool, args) => Promise.resolve(late().knowledge.query(projectId, folder, tool, args)),
      readText: readSourceText,
    },
  };
  return { lspManager, codeHost };
}
