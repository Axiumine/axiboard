// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Task Manager reads from window.api (get-process-usage,
// get-project-disk-usage) and what it needs from the window it is in.
import type { ProjectDiskUsage, UsageData } from '../../../../shared/src/usage-chart';

export type Proc = {
  pid: number;
  depth: number;
  name?: string;
  label?: string;
  command?: string;
  cpu?: number | null;
  rssBytes: number;
};

export type Owner = {
  kind: 'session' | 'task';
  id: string;
  type?: string;
  runtime?: string;
  projectPath?: string;
  label?: string;
  pid?: number;
  rssBytes: number;
  cpu?: number | null;
  processCount: number;
  found?: boolean;
  busy?: boolean;
  stopRequested?: boolean;
  startedAt?: number;
  processes: Proc[];
};

export type Disk = { name: string; mount: string; totalBytes: number; freeBytes: number; primary?: boolean };

export type ProcessUsage = Omit<UsageData, 'owners' | 'disks'> & {
  platform?: string;
  sampledAt: number;
  memoryMeasure?: string;
  owners: Owner[];
  disks?: Disk[];
};

export type ProjectDisk = ProjectDiskUsage;

export type OwnerRef =
  | { kind: 'task'; projectPath: string | undefined; label: string | undefined }
  | { kind: 'session'; id: string };

export type SessionInfo = { sessionId?: string; name?: string | null; aiTitle?: string | null; summary?: string | null };

/** What the Task Manager needs from its window (window.taskManagerHost in task-manager.html). */
export interface TaskManagerHost {
  standalone: boolean;
  sessionFor(id: string): SessionInfo | null;
  openOwner(owner: OwnerRef): void;
  stopRequested(owner: Owner): void;
  stopped(owner: Owner): void;
  forceStopped(owner: Owner): void;
}
