// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How much memory each live session (and each running task) costs.
//
// A session is a PTY whose pid is a shell or the CLI itself; what it really
// costs is that process plus everything under it: the CLI, its MCP servers,
// the dev servers and builds it starts. So each owner is measured as the sum
// over its whole process tree, from one process-table snapshot per refresh.
//
// On macOS a process's memory is its footprint, what Activity Monitor's Memory
// column shows: the resident size (RSS) leaves out memory the system has
// compressed, and on a Mac short of RAM that is most of it. Elsewhere it is the
// resident size (Linux) or the working set (Windows).

import childProcess from 'child_process';
import type { ExecFileOptions } from 'child_process';
import fs from 'fs';
import os from 'os';
import { readDisks } from './process-disks';
import type { DfRow, Disk } from './process-disks';
import type { Exec, MeasuredOwner, MonitorContext } from './process-monitor-context';
import { group, textOf } from './process-monitor-parsers';
import { claudeConfigDir, snapshot, systemMemory } from './process-monitor-read';
import { usage } from './process-monitor-usage';
import { openPorts } from './process-ports';
import { killInTree, killTree, stopTree } from './process-monitor-stop';

export * from './process-monitor-parsers';
export * from './process-monitor-tree';
export type * from './process-monitor-context';

export interface ProcessMonitorOptions {
  /** process.platform by default */
  platform?: string;
  /** (file, args, options) → Promise<stdout>, for tests */
  exec?: Exec;
  /** (pid, signal) → void, for tests */
  kill?: (pid: number, signal: string) => void;
  /** ms → Promise, for tests */
  sleep?: (ms: number) => Promise<unknown>;
  now?: () => number;
  readFile?: (file: string) => Promise<string>;
  totalmem?: () => number;
  freemem?: () => number;
}

/** The blocks of a `df -kP` line (all, used, free) and its capacity, with the mount point after them. */
const DF_NUMBERS = /\s(\d+)\s+(\d+)\s+(\d+)\s+(?:\d+%|-)\s+(?=\/)/g;

/** What a filesystem's name and a mount point do not hold. */
const LINE_END = /[\n\r\u2028\u2029]/;

/** One line of `df -kP`, from the first numbers that leave a name before them and a mount point after; null without them. */
function dfRow(line: string): DfRow | null {
  for (const numbers of line.matchAll(DF_NUMBERS)) {
    // The name ends before the blanks that lead the numbers, and has a character, were it a blank.
    const end = line.slice(0, numbers.index + 1).trimEnd().length || 1;
    const filesystem = line.slice(0, end);
    const mount = line.slice(numbers.index + numbers[0].length).trimEnd();
    if (end > numbers.index || LINE_END.test(filesystem) || LINE_END.test(mount)) continue;
    return { filesystem, totalBytes: Number(numbers[1]) * 1024, freeBytes: Number(numbers[3]) * 1024, mount };
  }
  return null;
}

/**
 * `df -kP` output: one entry per filesystem, sizes in bytes. The filesystem
 * name and the mount point may hold spaces, so the numbers are what anchors a line.
 */
function parseDf(stdout: unknown): DfRow[] {
  const rows: DfRow[] = [];
  for (const line of textOf(stdout).split('\n')) {
    const row = dfRow(line);
    if (row) rows.push(row);
  }
  return rows;
}

/** `mount` output on macOS, as mount point → its flags (apfs, local, read-only, nobrowse…). */
function parseMountFlags(stdout: unknown): Map<string, string[]> {
  const flags = new Map<string, string[]>();
  for (const line of textOf(stdout).split('\n')) {
    const match = /^.+? on (\/.*?) \(([^)]*)\)\s*$/.exec(line);
    if (match)
      flags.set(
        group(match, 1),
        group(match, 2)
          .split(',')
          .map((flag) => flag.trim()),
      );
  }
  return flags;
}

/**
 * The disks a Mac user would name: the startup disk ("/", whose free space
 * is its whole APFS container's) and every disk under /Volumes the Finder
 * shows. Left out: the system's own volumes, read-only images (installers,
 * simulator runtimes) and what the Finder hides.
 */
function macDisks(dfRows: DfRow[], mountFlags: Map<string, string[]>, rootName = 'Macintosh HD'): Disk[] {
  const disks: Disk[] = [];
  for (const row of dfRows) {
    const flags = mountFlags.get(row.mount) || [];
    if (row.mount === '/') {
      disks.push({ name: rootName, mount: '/', totalBytes: row.totalBytes, freeBytes: row.freeBytes, primary: true });
      continue;
    }
    if (!/^\/Volumes\/[^/]+$/.test(row.mount)) continue;
    if (flags.includes('nobrowse') || flags.includes('read-only') || !row.totalBytes) continue;
    disks.push({ name: row.mount.slice('/Volumes/'.length), mount: row.mount, totalBytes: row.totalBytes, freeBytes: row.freeBytes, primary: false });
  }
  return disks;
}

/** One line of the Windows query; null for one that is not a drive with its sizes. */
function windowsDisk(line: string, homeDrive: string): Disk | null {
  const [drive, label, size, free] = line.split('\t');
  if (!drive || !/^[A-Za-z]:$/.test(drive) || !/^\d+$/.test(size || '') || !/^\d+$/.test(free || '')) return null;
  return {
    name: label ? `${label.trim()} (${drive})` : drive,
    mount: `${drive}\\`,
    totalBytes: Number(size),
    freeBytes: Number(free),
    primary: drive.toUpperCase() === homeDrive.toUpperCase(),
  };
}

/** The Windows query's lines: drive, label, size and free bytes, tab-separated. */
function parseWindowsDisks(stdout: unknown, homeDrive: string = 'C:'): Disk[] {
  const disks: Disk[] = [];
  for (const line of textOf(stdout).split(/\r?\n/)) {
    const disk = windowsDisk(line, homeDrive);
    if (disk) disks.push(disk);
  }
  return disks;
}

function run(file: string, args: string[], options: ExecFileOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    childProcess.execFile(file, args, { maxBuffer: 16 * 1024 * 1024, timeout: 10000, windowsHide: true, ...options, encoding: 'utf8' }, (err: Error | null, stdout) => {
      if (err) reject(Object.assign(err, { stdout }));
      else resolve(stdout);
    });
  });
}

/** What a monitor uses of the computer: the real one, or what a test gives. */
function contextOf(options: ProcessMonitorOptions): MonitorContext {
  return {
    platform: options.platform || process.platform,
    exec: options.exec || run,
    kill: options.kill || ((pid: number, signal: string) => process.kill(pid, signal)),
    sleep: options.sleep || ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms))),
    now: options.now || Date.now,
    readFile: options.readFile || ((file: string) => fs.promises.readFile(file, 'utf8')),
    totalmem: options.totalmem || os.totalmem,
    freemem: options.freemem || os.freemem,
    // Numbers printed the C way, whatever the user's locale.
    env: { ...process.env, LC_ALL: 'C' },
    footprintCache: new Map(),
    footprintMissing: false,
  };
}

/** See ProcessMonitorOptions: platform, exec, kill and sleep are for tests. */
function createProcessMonitor(options: ProcessMonitorOptions = {}) {
  const ctx = contextOf(options);
  const { platform, exec, env } = ctx;

  /** Free space on the computer's disks (process-disks.ts). */
  function disks(wanted?: { paths?: string[]; home?: string }): Promise<Disk[]> {
    return readDisks({ platform, exec, env, parseDf, parseMountFlags, macDisks, parseWindowsDisks }, wanted);
  }

  /** The owners alone, measured as usage() measures them. */
  async function measure<O extends { pid?: number | null }>(owners: O[]): Promise<MeasuredOwner<O>[]> {
    return (await usage(ctx, owners)).owners;
  }

  return {
    snapshot: () => snapshot(ctx),
    openPorts: () => openPorts(platform, exec),
    claudeConfigDir: (rootPid: number | null | undefined) => claudeConfigDir(ctx, rootPid),
    measure,
    usage: <O extends { pid?: number | null }>(owners: O[], app?: { appPid?: number | null; hostNames?: string[] }) => usage(ctx, owners, app),
    systemMemory: () => systemMemory(ctx),
    disks,
    killInTree: (rootPid: number, pid: number, signal?: string) => killInTree(ctx, rootPid, pid, signal),
    killTree: (rootPid: number) => killTree(ctx, rootPid),
    stopTree: (rootPid: number, stop: () => unknown, times?: { graceMs?: number; termMs?: number }) => stopTree(ctx, rootPid, stop, times),
  };
}

export { createProcessMonitor, parseDf, parseMountFlags, macDisks, parseWindowsDisks };
