// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The export and import of agents (agents/agent-package*.ts), put together from what main.ts has: the folders that
// must not leave the computer, and the system's dialogs.

import { randomUUID } from 'node:crypto';
import os from 'node:os';
import type { BrowserWindow, Dialog, IpcMainInvokeEvent, OpenDialogOptions } from 'electron';
import { fieldsOf, isList } from '../../common/unknown-values';
import { registerAgentPackageIpc, type PackageIpcDeps } from '../agents/agent-package-ipc';
import type { KnownFolder } from '../agents/agent-package-mask';
import { AgentPackages } from '../agents/agent-package-service';
import type { AgentProfiles } from '../agents/service';
import type { IpcMainLike } from '../ipc/handler-types';
import type { DbModule } from '../main-types';
import { bindRemoteAgentPackages } from '../remote-agents-package';
import { defaultCliOf, type AgentsWiringDeps } from './agents-wiring';

export interface AgentPackageWiringDeps {
  ipcMain: Pick<IpcMainLike, 'handle'>;
  agents: AgentProfiles;
  db: AgentsWiringDeps['db'] & Pick<DbModule, 'listProjects'>;
  dialog: Pick<Dialog, 'showOpenDialog'>;
  windowOf: (sender: IpcMainInvokeEvent['sender']) => BrowserWindow | null;
  isCliEnabled: (cli: string) => boolean;
  /** Codex's harness, which reads the models it has. */
  codexHarness: () => unknown;
}

const DIALOGS: Record<Parameters<PackageIpcDeps['choose']>[1], OpenDialogOptions> = {
  destination: { title: 'Export the agent', message: 'A new folder is made in the one you choose.', buttonLabel: 'Export here', properties: ['openDirectory', 'createDirectory'] },
  folder: { title: 'Import an agent', buttonLabel: 'Look', properties: ['openDirectory'] },
  file: { title: 'Import a subagent', buttonLabel: 'Look', filters: [{ name: 'Markdown', extensions: ['md'] }], properties: ['openFile', 'showHiddenFiles'] },
};

function foldersOf(db: AgentPackageWiringDeps['db'], projectId: string): string[] {
  const project = db.getProject(projectId);
  return project ? [...new Set([project.root, ...db.listProjectFolders(projectId).map((folder) => folder.path)])] : [];
}

function knownFolders(db: AgentPackageWiringDeps['db']): KnownFolder[] {
  const projects = db.listProjects().flatMap(({ id }) => foldersOf(db, id));
  return [{ path: os.homedir(), as: '~' }, ...projects.map((path) => ({ path, as: '<project folder>' }))];
}

/** The event of a window's request: it says which window asked. */
const isInvoke = (event: unknown): event is IpcMainInvokeEvent => fieldsOf(event).sender !== undefined;

const isReader = (value: unknown): value is () => unknown => typeof value === 'function';

function modelsOf(harness: unknown): string[] {
  const { readModelCatalog } = fieldsOf(harness);
  const models = isReader(readModelCatalog) ? readModelCatalog() : [];
  return isList(models) ? models.map((model: unknown) => fieldsOf(model).slug).filter((slug) => typeof slug === 'string') : [];
}

export function registerAgentPackages(deps: AgentPackageWiringDeps): void {
  const { db, dialog, windowOf, isCliEnabled } = deps;
  const packages = new AgentPackages({
    agents: deps.agents,
    defaultCli: () => defaultCliOf(deps),
    isCliEnabled,
    codexModels: () => modelsOf(deps.codexHarness()),
    knownFolders: () => knownFolders(db),
    foldersOf: (projectId) => foldersOf(db, projectId),
    projects: () => db.listProjects().map(({ id, name }) => ({ id, name })),
    now: () => new Date().toISOString(),
    newId: () => randomUUID(),
  });
  bindRemoteAgentPackages(packages);
  registerAgentPackageIpc({
    ipcMain: deps.ipcMain,
    packages,
    choose: async (event, what) => {
      const win = isInvoke(event) ? windowOf(event.sender) : null;
      if (!win) return null;
      const { canceled, filePaths } = await dialog.showOpenDialog(win, DIALOGS[what]);
      return canceled ? null : (filePaths[0] ?? null);
    },
  });
}
