// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The projects' tasks (task-manager.ts, ipc/tasks.ts) and what the Task Manager window shows of
// them and of the sessions: what each live session and running task costs, measured over its whole
// process tree (the CLI, its MCP servers, whatever it started), so the heavy ones can be found and
// stopped, the disk each project and code graph takes, and the window's actions on them. Root pids
// are always looked up here, never taken from the renderer. Moved from main.ts unchanged.

import { app } from 'electron';
import os from 'node:os';
import type { BrowserWindow } from 'electron';
import { commandEnvFiles } from '../command-env-files';
import { createCpuShare } from '../cpu-share';
import { createDiskUsage } from '../disk-usage';
import { register as registerProcessUsage } from '../ipc/process-usage';
import { register as registerSessionMap } from '../ipc/session-map';
import { SessionPages } from '../session-map/pages';
import { register as registerTaskManager } from '../ipc/task-manager';
import type { TaskManagerDeps } from '../ipc/task-manager';
import { register as registerTasks } from '../ipc/tasks';
import { createProcessMonitor } from '../process-monitor';
import { createTaskManager } from '../task-manager';
import type { GraphUsageModule } from '../graph-usage-types';
import type { CbmClient, DbModule, ElectronMain, KnowledgeModule, ProcessOwner } from '../main-types';

interface MeasuredSession {
  exited?: boolean;
  realSessionId?: string | null;
  isPlainTerminal?: boolean;
  runtime?: string | null;
  projectPath?: string | null;
  pty?: { pid?: number } | null;
  _openedAt?: number;
  _cliBusy?: boolean;
  stopRequested?: boolean;
}

export interface ProcessUsageWiringDeps {
  ipcMain: ElectronMain['ipcMain'];
  dbModule: DbModule;
  log: NonNullable<Parameters<typeof createDiskUsage>[0]['log']> & NonNullable<Parameters<typeof createTaskManager>[0]['log']>;
  emit: (channel: string, ...args: unknown[]) => void;
  getSetting: DbModule['getSetting'];
  cleanPtyEnv: Record<string, string | undefined>;
  resolveShell: (profileId: string | undefined) => ReturnType<NonNullable<Parameters<typeof createTaskManager>[0]['getShellProfile']>>;
  effectiveSettings: (projectPath: string) => { shellProfile?: string };
  projects: { worktreeParentFor: (projectPath: string) => string | null | undefined };
  activeSessions: ReadonlyMap<string, MeasuredSession>;
  ownedSession: (id: string) => (MeasuredSession & NonNullable<ReturnType<TaskManagerDeps['ownedSession']>>) | null;
  cbmClient: CbmClient;
  knowledge: KnowledgeModule;
  registerGraphUsage: GraphUsageModule['registerGraphUsage'];
  isProcessOwner: TaskManagerDeps['isProcessOwner'];
  mainWindow: () => BrowserWindow | null;
}

// Programs that host sessions outside the app's own process tree: their own
// memory is Axiboard's too (process-monitor.ts usage()).
const TERMINAL_HOSTS = ['herdr-core', 'herdr-core.exe'];

// Free disk space changes slowly, and Windows reads it through PowerShell.
const DISKS_MAX_AGE_MS = 15000;

type Monitor = ReturnType<typeof createProcessMonitor>;
type Tasks = ReturnType<typeof createTaskManager>;

// Task processes deliberately live outside activeSessions. A server can be
// stopped, restarted, or reattached without changing an AI session lifecycle.
function createTasks({ ipcMain, dbModule, log, emit, cleanPtyEnv, resolveShell, effectiveSettings, projects }: ProcessUsageWiringDeps, processMonitor: Monitor): Tasks {
  const taskManager = createTaskManager({
    killTree: processMonitor.killTree,
    baseEnv: cleanPtyEnv,
    getShellProfile: (projectPath) => resolveShell(effectiveSettings(projectPath).shellProfile),
    // A project worktree inherits its source repo's tasks.json.
    resolveWorktreeParent: (projectPath) => projects.worktreeParentFor(projectPath),
    log,
    envFiles: (projectPath) => commandEnvFiles(dbModule, projectPath, projects.worktreeParentFor(projectPath)),
    send: emit,
  });
  registerTasks(ipcMain, () => ({ taskManager }));
  return taskManager;
}

function sessionOwner(key: string, session: MeasuredSession): ProcessOwner {
  return {
    kind: 'session',
    id: session.realSessionId || key,
    pid: session.pty?.pid || null,
    type: session.isPlainTerminal ? 'terminal' : 'cli',
    runtime: session.isPlainTerminal ? null : session.runtime || null,
    projectPath: session.projectPath || null,
    startedAt: session._openedAt || null,
    busy: !!session._cliBusy,
    stopRequested: !!session.stopRequested,
  };
}

/** One entry per live session and per running task, each with the pid its tree hangs from. */
function processOwners({ activeSessions }: ProcessUsageWiringDeps, taskManager: Tasks): ProcessOwner[] {
  const owners: ProcessOwner[] = [];
  const seen = new Set();
  for (const [key, session] of activeSessions) {
    if (seen.has(session) || session.exited) continue;
    seen.add(session);
    owners.push(sessionOwner(key, session));
  }
  for (const task of taskManager.listProcesses()) {
    owners.push({ kind: 'task', id: `${task.projectPath}\0${task.label}`, type: 'task', ...task });
  }
  return owners;
}

function ownerRootPidOf({ ownedSession }: ProcessUsageWiringDeps, taskManager: Tasks) {
  return (owner: ProcessOwner | null | undefined) => {
    if (owner?.kind === 'session') return (ownedSession(owner.id) as MeasuredSession | null)?.pty?.pid || null;
    if (owner?.kind === 'task') {
      return taskManager.listProcesses().find((t) => t.projectPath === owner.projectPath && t.label === owner.label)?.pid || null;
    }
    return null;
  };
}

function createDiskReader({ getSetting }: ProcessUsageWiringDeps, processMonitor: Monitor) {
  let diskSpace: { at: number; promise: ReturnType<Monitor['disks']> } | null = null;
  return function readDisks() {
    if (diskSpace && Date.now() - diskSpace.at < DISKS_MAX_AGE_MS) return diskSpace.promise;
    // On Linux, the filesystems of the projects and of the app, besides home.
    const paths = [getSetting('global')?.projectsRoot, app.getAppPath()].filter((p): p is string => Boolean(p));
    const promise = processMonitor.disks({ paths }).catch(() => []);
    diskSpace = { at: Date.now(), promise };
    return promise;
  };
}

/**
 * Everything the Task Manager shows: the memory installed and in use on the
 * computer, what Axiboard uses (the app, its terminal host, every session
 * and task), the free space on the disks, and each session and task.
 */
function createUsageMeasure(deps: ProcessUsageWiringDeps, processMonitor: Monitor, taskManager: Tasks, readDisks: ReturnType<typeof createDiskReader>) {
  const cpu = createCpuShare(() => os.cpus(), Date.now);
  return async function measureProcessUsage() {
    const cpuPercent = cpu.begin();
    const [usage, memory, disks] = await Promise.all([processMonitor.usage(processOwners(deps, taskManager), { appPid: process.pid, hostNames: TERMINAL_HOSTS }), processMonitor.systemMemory(), readDisks()]);
    return {
      platform: process.platform,
      totalMemBytes: memory.totalBytes,
      usedMemBytes: memory.usedBytes,
      cpuPercent: cpuPercent(),
      // What each memory number is: 'footprint' (macOS), 'rss' or 'working-set'.
      memoryMeasure: usage.measure,
      app: usage.app,
      axiboard: usage.total,
      // { name, mount, totalBytes, freeBytes, primary }, the disk of home and projects first.
      disks,
      owners: usage.owners,
      sampledAt: Date.now(),
    };
  };
}

// How much disk each project takes with its attached folders (disk-usage.ts), and each code graph
// (graph-usage.ts): measured in the background and kept; the Task Manager asks while it is open, and
// "Measure again" forces a new one. listMounts: what "Other files" opens.
function createProjectUsage({ ipcMain, dbModule, log, cbmClient, knowledge, registerGraphUsage }: ProcessUsageWiringDeps, readDisks: ReturnType<typeof createDiskReader>) {
  const measuredProjects = () =>
    dbModule.listProjects().map((p) => ({
      id: p.id,
      name: p.name,
      root: p.root,
      status: p.status,
      folders: dbModule.listProjectFolders(p.id).map((f) => f.path),
    }));
  const diskUsage = createDiskUsage({ listProjects: measuredProjects, listMounts: async () => (await readDisks()).map((disk: { mount: string }) => disk.mount), log });
  registerGraphUsage(ipcMain, { listProjects: measuredProjects, client: cbmClient, knowledge, log });
  return diskUsage;
}

/** The pages of the sessions that run, for their map (ipc/session-map.ts). */
function createSessionPages(deps: ProcessUsageWiringDeps, processMonitor: Monitor, taskManager: Tasks): SessionPages {
  return new SessionPages({
    running: () => processOwners(deps, taskManager).flatMap(({ kind, id, pid }) => (kind === 'session' && pid ? [{ id, pid }] : [])),
    snapshot: () => processMonitor.snapshot(),
    openPorts: () => processMonitor.openPorts(),
    fetch: (address, options) => fetch(address, options),
  });
}

export function createProcessUsage(deps: ProcessUsageWiringDeps) {
  const { ipcMain, isProcessOwner, mainWindow, ownedSession } = deps;
  const processMonitor = createProcessMonitor();
  const taskManager = createTasks(deps, processMonitor);
  const readDisks = createDiskReader(deps, processMonitor);
  const measureProcessUsage = createUsageMeasure(deps, processMonitor, taskManager, readDisks);
  const diskUsage = createProjectUsage(deps, readDisks);
  // The processes', the projects' and the code graphs' usage (ipc/process-usage.ts).
  registerProcessUsage(ipcMain, () => ({ measureProcessUsage, diskUsage }));
  registerSessionMap(ipcMain, { database: deps.dbModule.database, pages: createSessionPages(deps, processMonitor, taskManager) });
  // The window's actions on sessions and tasks (ipc/task-manager.ts).
  const ownerRootPid = ownerRootPidOf(deps, taskManager);
  registerTaskManager(ipcMain, () => ({ isProcessOwner, mainWindow: mainWindow(), ownerRootPid, processMonitor, taskManager, ownedSession }));
  return { taskManager, processMonitor };
}
