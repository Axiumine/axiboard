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

/** One entry of a folder opened in the disk legend (get-disk-folder-children). */
export type DiskEntry = { path: string; name: string; bytes: number | null; isDir: boolean; hasProjects?: boolean };

/** A folder of the disk legend: loading, or its largest entries. */
export type DiskDirState = {
  status: 'loading' | 'ready' | 'error';
  entries: DiskEntry[];
  /** The entries that are not listed. */
  others: { count: number; bytes: number };
  /** When the entries were read. */
  at: number;
};

/** Whose a code graph is (src/main/graph-usage.ts): a project's, of a folder in no project, or of a folder that is gone. */
export type GraphState = 'project' | 'loose' | 'gone';

/** One code graph of codebase-memory-mcp, as get-graph-usage gives it. */
export type Graph = {
  name: string;
  path: string;
  bytes: number;
  state: GraphState;
  projectId: string | null;
  projectName: string | null;
  /** The project's folder it is of; null when it is only inside one. */
  folder: string | null;
};

/** The answer of get-graph-usage. `graphs` is null until they were measured once. */
export type GraphUsage = {
  ok: boolean;
  measuring: boolean;
  measuredAt: number | null;
  graphs: Graph[] | null;
  totalBytes: number | null;
  error: { code: string | null; message: string } | null;
};

/** The answer of delete-graphs. */
export type GraphsDeleted =
  | { ok: true; deleted: string[]; freedBytes: number; failed: { name: string; error: string }[]; skipped: string[] }
  | { ok: false; error: string };

export type OwnerRef =
  | { kind: 'task'; projectPath: string | undefined; label: string | undefined }
  | { kind: 'session'; id: string };

export type SessionInfo = { name?: string; aiTitle?: string; summary?: string };

/** What the Task Manager needs from its window (window.taskManagerHost in task-manager.html). */
export interface TaskManagerHost {
  standalone: boolean;
  sessionFor(id: string): SessionInfo | null;
  openOwner(owner: OwnerRef): void;
  stopRequested(owner: Owner): void;
  stopped(owner: Owner): void;
  forceStopped(owner: Owner): void;
}
