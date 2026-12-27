// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The disks of the computer and how much of each is free (the Task Manager's
// storage line), read with `df` and `mount` (macOS, Linux) or PowerShell
// (Windows). The parsers of what they print are process-monitor.ts's.

import fs from 'fs';
import os from 'os';
import path from 'path';
import { fieldsOf } from '../common/unknown-values';

/** One disk, as the Task Manager shows it. */
export interface Disk {
  name: string;
  mount: string;
  totalBytes: number;
  freeBytes: number;
  primary: boolean;
}

/** One line of `df`, sizes in bytes. */
export interface DfRow {
  filesystem: string;
  totalBytes: number;
  freeBytes: number;
  mount: string;
}

/** What it takes: how to run a program, and the parsers of what the programs print. */
interface DiskTools {
  platform: string;
  /** What the program printed, or a rejection that may carry what it printed before it failed. */
  exec: (file: string, args: string[], options?: { env?: NodeJS.ProcessEnv }) => Promise<string>;
  env: NodeJS.ProcessEnv;
  parseDf: (stdout: unknown) => DfRow[];
  parseMountFlags: (stdout: string) => Map<string, string[]>;
  macDisks: (rows: DfRow[], flags: Map<string, string[]>, rootName: string) => Disk[];
  parseWindowsDisks: (stdout: string, homeDrive: string) => Disk[];
}

/** The startup disk's name: the entry of /Volumes that links to "/". */
async function macRootName(): Promise<string> {
  let rootName = 'Macintosh HD';
  try {
    for (const entry of await fs.promises.readdir('/Volumes')) {
      if ((await fs.promises.readlink(`/Volumes/${entry}`).catch(() => null)) === '/') rootName = entry;
    }
  } catch {
    /* the startup disk keeps its usual name */
  }
  return rootName;
}

async function macDiskList({ exec, env, parseDf, parseMountFlags, macDisks }: DiskTools): Promise<Disk[]> {
  const [df, mount] = await Promise.all([exec('df', ['-kPl'], { env }), exec('mount', [], { env })]);
  return macDisks(parseDf(df), parseMountFlags(mount), await macRootName());
}

async function windowsDiskList({ exec, parseWindowsDisks }: DiskTools, home: string): Promise<Disk[]> {
  const script = 'Get-CimInstance Win32_LogicalDisk | Where-Object { $_.DriveType -eq 2 -or $_.DriveType -eq 3 } | ForEach-Object { "$($_.DeviceID)`t$($_.VolumeName)`t$($_.Size)`t$($_.FreeSpace)" }';
  return parseWindowsDisks(await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]), path.win32.parse(home).root.slice(0, 2));
}

/** The filesystems that hold `wanted`, each once, the first marked primary. */
async function linuxDiskList({ exec, env, parseDf }: DiskTools, wanted: string[]): Promise<Disk[]> {
  let stdout: unknown;
  try {
    stdout = await exec('df', ['-kP', '--', ...wanted], { env });
  } catch (err) {
    stdout = fieldsOf(err).stdout;
  }
  const seen = new Set<string>();
  const list: Disk[] = [];
  parseDf(stdout).forEach((row, i) => {
    if (seen.has(row.mount)) return;
    seen.add(row.mount);
    list.push({ name: row.mount, mount: row.mount, totalBytes: row.totalBytes, freeBytes: row.freeBytes, primary: i === 0 });
  });
  return list;
}

/**
 * Free space on the computer's disks, the one Axiboard and its projects
 * live on marked primary and listed first. macOS: the startup disk and every
 * disk the Finder shows; Windows: every local and removable drive; Linux:
 * the filesystems that hold `paths` (home, projects, the app). Disks only
 * local ones, so a network share that stopped answering cannot hang it.
 */
export async function readDisks(tools: DiskTools, { paths = [], home = os.homedir() }: { paths?: string[]; home?: string } = {}): Promise<Disk[]> {
  let list: Disk[] = [];
  try {
    if (tools.platform === 'darwin') list = await macDiskList(tools);
    else if (tools.platform === 'win32') list = await windowsDiskList(tools, home);
    else list = await linuxDiskList(tools, [home, ...paths].filter(Boolean));
  } catch {
    /* no disks to show */
  }
  return list.sort((a, b) => Number(b.primary) - Number(a.primary));
}
