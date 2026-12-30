// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the process monitor (process-monitor.ts) reads of the computer: the table of processes, their command lines and
// footprints, the environment of a session's Claude Code and the memory in use.

import { codeOf, fieldsOf } from '../common/unknown-values';
import type { MonitorContext } from './process-monitor-context';
import { parseCommandLines, parseEnvironmentValue, parseFootprint, parseMeminfo, parsePsTable, parseVmStat, parseWindowsTable, type ProcessInfo, type ProcessTable } from './process-monitor-parsers';
import { collectTree, type TreeProcess } from './process-monitor-tree';

// A footprint is read again once it is this old; reading it costs far more than `ps`.
const FOOTPRINT_MAX_AGE_MS = 5000;

// Claude Code as npm installs it: Node running its script.
const CLAUDE_SCRIPT = /[\\/](?:claude-code[\\/]cli\.m?js|bin[\\/]claude)(?:\s|$)/;

export async function snapshot({ platform, exec, env }: MonitorContext): Promise<ProcessTable> {
  if (platform === 'win32') {
    const script = 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)`t$($_.WorkingSetSize)`t$($_.Name)" }';
    return parseWindowsTable(await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]));
  }
  return parsePsTable(await exec('ps', ['-A', '-o', 'pid=,ppid=,rss=,pcpu=,stat=,comm='], { env }));
}

/** Full command lines, only for the processes on screen. Best effort. */
export async function commandLines({ platform, exec, env }: MonitorContext, pids: number[]): Promise<Map<number, string>> {
  if (!pids.length) return new Map();
  if (platform === 'win32') {
    const filter = pids.map((pid) => `ProcessId=${pid}`).join(' OR ');
    const script = `Get-CimInstance Win32_Process -Filter "${filter}" | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }`;
    try {
      return parseCommandLines(await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]));
    } catch {
      return new Map();
    }
  }
  try {
    return parseCommandLines(await exec('ps', ['-o', 'pid=,args=', '-p', pids.map(Number).join(',')], { env }));
  } catch (err) {
    // ps exits 1 when one of the pids ended in between, but still prints the rest.
    return parseCommandLines(fieldsOf(err).stdout);
  }
}

/** The footprints read in the last few seconds go into `sizes`; returns the processes still to read. */
function takeCached({ footprintCache }: MonitorContext, procs: ProcessInfo[], at: number, sizes: Map<number, number>): ProcessInfo[] {
  const stale: ProcessInfo[] = [];
  for (const proc of procs) {
    const cached = footprintCache.get(proc.pid);
    if (cached && cached.name === proc.name && at - cached.at < FOOTPRINT_MAX_AGE_MS) sizes.set(proc.pid, cached.bytes);
    else stale.push(proc);
  }
  return stale;
}

async function readFootprints(ctx: MonitorContext, procs: ProcessInfo[]): Promise<Map<number, number>> {
  const { exec, env } = ctx;
  let stdout: unknown;
  try {
    stdout = await exec('footprint', ['--noCategories', '-f', 'bytes', ...procs.flatMap((proc) => ['-p', String(proc.pid)])], { env });
  } catch (err) {
    // A process that ended in between makes it fail, after printing the others.
    if (codeOf(err) === 'ENOENT') ctx.footprintMissing = true;
    stdout = fieldsOf(err).stdout;
  }
  return parseFootprint(stdout);
}

/**
 * The footprint of each process on macOS (pid → bytes), from the cache when
 * it was read in the last few seconds by the same program. Empty elsewhere,
 * or when the `footprint` tool is missing: the caller keeps the RSS then.
 */
export async function footprints(ctx: MonitorContext, procs: ProcessInfo[]): Promise<Map<number, number>> {
  const sizes = new Map<number, number>();
  if (ctx.platform !== 'darwin' || ctx.footprintMissing || !procs.length) return sizes;
  const at = ctx.now();
  const stale = takeCached(ctx, procs, at, sizes);
  if (stale.length) {
    const read = await readFootprints(ctx, stale);
    for (const proc of stale) {
      const bytes = read.get(proc.pid);
      if (bytes === undefined) continue;
      sizes.set(proc.pid, bytes);
      ctx.footprintCache.set(proc.pid, { bytes, name: proc.name, at });
    }
  }
  const live = new Set(procs.map((proc) => proc.pid));
  for (const pid of ctx.footprintCache.keys()) if (!live.has(pid)) ctx.footprintCache.delete(pid);
  return sizes;
}

/** The Claude Code under `rootPid`: a process of that name, or a node running its script. */
async function claudeUnder(ctx: MonitorContext, rootPid: number): Promise<TreeProcess | undefined> {
  const tree = collectTree(await snapshot(ctx), rootPid).sort((a, b) => a.depth - b.depth);
  const claude = tree.find((proc) => proc.name === 'claude');
  if (claude) return claude;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- a fixed pattern with nothing repeated
  const lines = await commandLines(
    ctx,
    tree.filter((proc) => proc.name === 'node').map((proc) => proc.pid),
  );
  return tree.find((proc) => CLAUDE_SCRIPT.test(lines.get(proc.pid) || ''));
}

/** One variable of the environment of a process, and no other. */
async function environmentValue({ platform, exec, env, readFile }: MonitorContext, pid: string, name: string): Promise<string | null> {
  if (platform === 'linux') {
    const entry = (await readFile(`/proc/${pid}/environ`)).split('\0').find((item) => item.startsWith(`${name}=`));
    return entry?.slice(name.length + 1) || null;
  }
  const [args, all] = await Promise.all([exec('ps', ['-ww', '-o', 'args=', '-p', pid], { env }), exec('ps', ['eww', '-o', 'args=', '-p', pid], { env })]);
  return parseEnvironmentValue(all, args, name);
}

/**
 * CLAUDE_CONFIG_DIR as the Claude Code under `rootPid` runs with it: null when
 * it is not set, undefined while there is no Claude process or its
 * environment cannot be read (Windows). Only this variable is ever taken out
 * of the environment: the others may be secrets.
 */
export async function claudeConfigDir(ctx: MonitorContext, rootPid: number | null | undefined): Promise<string | null | undefined> {
  if (!rootPid || ctx.platform === 'win32') return undefined;
  try {
    const claude = await claudeUnder(ctx, rootPid);
    if (!claude) return undefined;
    return await environmentValue(ctx, String(claude.pid), 'CLAUDE_CONFIG_DIR');
  } catch {
    return undefined;
  }
}

/** The memory in use as the system reports it; null where it reports none. */
async function usedAsReported({ platform, exec, env, readFile }: MonitorContext): Promise<number | null> {
  if (platform === 'darwin') return parseVmStat(await exec('vm_stat', [], { env }));
  if (platform === 'linux') return parseMeminfo(await readFile('/proc/meminfo'));
  return null;
}

/**
 * The memory installed and in use on the whole computer. On macOS
 * os.freemem() counts only the pages nobody has touched, so it would show a
 * Mac nearly full: vm_stat counts it as Activity Monitor does instead.
 */
export async function systemMemory(ctx: MonitorContext): Promise<{ totalBytes: number; usedBytes: number }> {
  const { totalmem, freemem } = ctx;
  const totalBytes = totalmem();
  let usedBytes: number | null = null;
  try {
    usedBytes = await usedAsReported(ctx);
  } catch {
    /* the system's own count of free memory is used */
  }
  if (usedBytes === null) usedBytes = Math.max(0, totalBytes - freemem());
  return { totalBytes, usedBytes: Math.min(totalBytes, usedBytes) };
}
