// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The warning about a project's agent setup (agent-setup/service.ts), put
// together from the database, the sessions' projects, the settings and the
// notification centre, for session-alert-wiring.ts.
import type { Database } from 'better-sqlite3';
import { setOwnWriteWatch } from '../agent-setup/own-writes';
import { AgentSetup } from '../agent-setup/service';
import type { AgentSetupDeps, SetupProject } from '../agent-setup/service';
import { registerAgentSetup } from '../ipc/agent-setup';
import type { IpcMainLike } from '../ipc/handler-types';
import type { NotificationCenterLike } from '../notification-center-types';

/** How many files the warning names. */
const NAMED = 4;

/** What it needs of db.ts. */
export interface AgentSetupDb {
  database: Database;
  DATA_DIR: string;
  listProjectFolders(projectId: string): { path: string }[];
}

export interface AgentSetupWiringDeps extends Pick<AgentSetupDeps, 'isOn' | 'projectOf' | 'log'> {
  db: AgentSetupDb;
  byId: AgentSetupDeps['projects']['byId'];
  addSink: (sink: (channel: string, args: unknown[]) => void) => unknown;
  notifications: Pick<NotificationCenterLike, 'send'>;
  /** Where the dialog of the differences asks. */
  ipcMain: IpcMainLike | undefined;
}

/** The names of the files alone: what is in them stays on the computer. */
function bodyOf(files: readonly string[]): string {
  const more = files.length > NAMED ? ` and ${files.length - NAMED} more` : '';
  return `Changed: ${files.slice(0, NAMED).join(', ')}${more}. See the differences on the computer.`;
}

export function wireAgentSetup({ db, byId, addSink, notifications, ipcMain, ...deps }: AgentSetupWiringDeps): void {
  const tell = (sessionId: string, project: SetupProject, files: string[]): void => {
    const warning = { kind: 'agent', title: `Agent setup changed: ${project.name}`, body: bodyOf(files), setup: project.id } as const;
    // Whatever was chosen for agents, and with the session in front too: at its first output it usually is.
    notifications.send(sessionId, warning, { always: true, evenSeen: true });
  };
  const agentSetup = new AgentSetup({
    ...deps, tell, database: db.database, dataDir: db.DATA_DIR,
    projects: { byId, folders: projectId => db.listProjectFolders(projectId).map(folder => folder.path) },
  });
  addSink((channel, args) => { agentSetup.hear(channel, args); });
  setOwnWriteWatch(files => agentSetup.watch(files));
  if (ipcMain) registerAgentSetup(ipcMain, agentSetup);
}
