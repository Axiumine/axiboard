// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager window's actions on what runs: a session or a task shown
// in the main window, stopped with nothing of its process tree left behind,
// one process of the tree killed, or the whole tree killed when Stop is not
// enough (process-monitor.js). Moved from main.js unchanged; register() is
// called where main.js registered the handlers, and main.js's state is read
// through `get` when the window asks.

import type { BrowserWindow } from 'electron';
import type { Checked, IpcMainLike } from './handler-types';
import { saidBy, present } from '../../common/unknown-values';

interface Owner {
  kind: string;
  id: string;
  type: string;
  projectPath?: string | null;
  label?: string;
}

interface OwnedSession {
  stopRequested?: boolean;
  pty: { kill(): unknown };
}

export interface TaskManagerDeps {
  isProcessOwner: Checked<(owner: unknown) => boolean>;
  mainWindow: BrowserWindow | null;
  ownerRootPid: Checked<(owner: Owner) => number | null | undefined>;
  processMonitor: {
    stopTree(rootPid: number, stop: () => unknown): unknown;
    killInTree(rootPid: number, pid: number, signal: string): Promise<unknown>;
    killTree(rootPid: number): Promise<unknown>;
  };
  taskManager: { stopTask(projectPath: unknown, label: unknown): unknown };
  ownedSession: Checked<(id: string) => OwnedSession | null>;
}

/**
 * The Task Manager's Stop: the usual stop, then nothing of the tree left behind,
 * not even a child that ignored the hangup (see stopTree).
 */
async function stopOwner({ ownerRootPid, processMonitor, taskManager, ownedSession }: TaskManagerDeps, owner: Owner): Promise<unknown> {
  const rootPid = ownerRootPid(owner);
  if (!rootPid) return { ok: false, error: 'Not running' };
  try {
    return await processMonitor.stopTree(rootPid, () => {
      if (owner.kind === 'task') return taskManager.stopTask(owner.projectPath, owner.label);
      const session = ownedSession(owner.id);
      if (!session) return null;
      session.stopRequested = true;
      return session.pty.kill();
    });
  } catch (err) {
    // The window shows it: a Stop that did nothing must not look as if it had worked.
    return { ok: false, error: `Could not stop it: ${saidBy(err)}` };
  }
}

export function register(ipcMain: IpcMainLike, get: () => TaskManagerDeps): void {
  // Open from the Task Manager's window: the main window comes forward and shows
  // the session or the task's output (process-viewer.js onTaskManagerOpenOwner).
  ipcMain.handle('task-manager-open-owner', (_event: unknown, owner: unknown) => {
    const { isProcessOwner, mainWindow } = get();
    if (!isProcessOwner(owner) || !mainWindow || mainWindow.isDestroyed()) return false;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('task-manager-open-owner', owner);
    return true;
  });

  ipcMain.handle('stop-owner', (_event: unknown, owner: Owner) => stopOwner(get(), owner));

  // One process inside a session's or task's tree: SIGTERM, or SIGKILL when forced.
  ipcMain.handle('kill-owned-process', async (_event: unknown, owner: Owner, pid: unknown, force: unknown) => {
    const { ownerRootPid, processMonitor } = get();
    const rootPid = ownerRootPid(owner);
    if (!rootPid) return { ok: false, error: 'Not running' };
    return processMonitor.killInTree(rootPid, Number(pid), force ? 'SIGKILL' : 'SIGTERM');
  });

  // The way out when Stop is not enough: SIGKILL the whole tree, still counted as stopped by the user.
  ipcMain.handle('force-stop-owner', async (_event: unknown, owner: Owner) => {
    const { ownerRootPid, ownedSession, taskManager, processMonitor } = get();
    const rootPid = ownerRootPid(owner);
    if (!rootPid) return { ok: false, error: 'Not running' };
    if (owner.kind === 'session') present(ownedSession(owner.id), 'running session').stopRequested = true;
    else taskManager.stopTask(owner.projectPath, owner.label);
    return processMonitor.killTree(rootPid);
  });
}
