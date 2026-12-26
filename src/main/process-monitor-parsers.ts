// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the programs the process monitor (process-monitor.ts) runs print, read into the processes, their memory and
// the computer's.

import path from 'path';

/** One process of a snapshot. rssBytes is its memory (footprint on macOS once read). */
export interface ProcessInfo {
  pid: number;
  ppid: number;
  rssBytes: number;
  cpu: number | null;
  name: string;
}

export type ProcessTable = Map<number, ProcessInfo>;

export const group = (match: readonly (string | undefined)[], index: number): string => String(match[index]); // one that every match has

/** The text of what a program printed; empty when there is none. */
export function textOf(value: unknown): string {
  const text: unknown = value || '';
  return String(text);
}

/**
 * The table `ps -A -o pid=,ppid=,rss=,pcpu=,stat=,comm=` prints, as pid → process.
 * rss is in KiB; the command name is last because it may contain spaces.
 * Zombies (state Z) have already exited and hold no memory, so they are left out.
 */
export function parsePsTable(stdout: unknown): ProcessTable {
  const table: ProcessTable = new Map();
  for (const line of textOf(stdout).split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+([\d.,]+)\s+(\S+)\s+(\S.*)$/.exec(line.trimEnd());
    if (!match || group(match, 5).startsWith('Z')) continue;
    const pid = Number(match[1]);
    table.set(pid, {
      pid,
      ppid: Number(match[2]),
      rssBytes: Number(match[3]) * 1024,
      cpu: Number(group(match, 4).replace(',', '.')) || 0,
      name: path.basename(group(match, 6)),
    });
  }
  return table;
}

/** The tab-separated table the Windows query prints: pid, ppid, working set in bytes, name. */
export function parseWindowsTable(stdout: unknown): ProcessTable {
  const table: ProcessTable = new Map();
  for (const line of textOf(stdout).split(/\r?\n/)) {
    const [pid, ppid, rss, ...name] = line.split('\t');
    if (!/^\d+$/.test(pid || '') || !/^\d+$/.test(ppid || '')) continue;
    table.set(Number(pid), {
      pid: Number(pid),
      ppid: Number(ppid),
      rssBytes: Number(rss) || 0,
      cpu: null,
      name: name.join('\t').trim(),
    });
  }
  return table;
}

/** `footprint --noCategories -f bytes -p …` output, as pid → footprint in bytes. */
export function parseFootprint(stdout: unknown): Map<number, number> {
  const sizes = new Map<number, number>();
  for (const match of textOf(stdout).matchAll(/\[(\d+)]:\s+\d+-bit\s+Footprint:\s+(\d+)\s*B\b/g)) {
    sizes.set(Number(match[1]), Number(match[2]));
  }
  return sizes;
}

/** The numbers of the `Label: number` lines of a report, by label; the first line of a label wins. */
function countsOf(text: string, value: RegExp): Map<string, number> {
  const counts = new Map<string, number>();
  for (const line of text.split('\n')) {
    const colon = line.indexOf(':');
    const label = line.slice(0, colon);
    const match = colon < 0 ? null : value.exec(line.slice(colon + 1));
    if (match && !counts.has(label)) counts.set(label, Number(match[1]));
  }
  return counts;
}

/**
 * The memory in use on a Mac, from `vm_stat`, as Activity Monitor's "Memory
 * Used" counts it: app memory (anonymous pages that are not purgeable), wired
 * memory and what the compressor holds. Files kept in cache are left out: the
 * system hands them back as soon as anything needs the room. Null when the
 * output is not understood.
 */
export function parseVmStat(stdout: unknown): number | null {
  const text = textOf(stdout);
  const pageSize = Number(/page size of (\d+) bytes/.exec(text)?.[1]);
  const pages = countsOf(text, /^\s+(\d+)/);
  const anonymous = pages.get('Anonymous pages');
  const wired = pages.get('Pages wired down');
  if (!pageSize || anonymous === undefined || wired === undefined) return null;
  const purgeable = pages.get('Pages purgeable') || 0;
  const compressed = pages.get('Pages occupied by compressor') || 0;
  return (Math.max(0, anonymous - purgeable) + wired + compressed) * pageSize;
}

/** The memory in use on Linux, from /proc/meminfo: all of it but what is available. Null when unknown. */
export function parseMeminfo(text: unknown): number | null {
  const kib = countsOf(textOf(text), /^\s+(\d+) kB/);
  const total = kib.get('MemTotal');
  const available = kib.get('MemAvailable');
  return total === undefined || available === undefined ? null : Math.max(0, (total - available) * 1024);
}

/** `ps -o pid=,args=` output, as pid → full command line. */
export function parseCommandLines(stdout: unknown): Map<number, string> {
  const lines = new Map<number, string>();
  for (const line of textOf(stdout).split('\n')) {
    const match = /^\s*(\d+)\s(.*)$/s.exec(line);
    if (match) lines.set(Number(match[1]), group(match, 2).trim());
  }
  return lines;
}

/**
 * One variable of what `ps eww` prints for a process: its arguments (`args`,
 * printed alone), then its environment, all on one line. The arguments are
 * taken off first, as a prompt may have the same text in it; a value ends
 * where the next variable starts. Null when the variable is not set.
 */
export function parseEnvironmentValue(stdout: unknown, args: unknown, name: string): string | null {
  const line = textOf(stdout).trim();
  const command = textOf(args).trim();
  const environment = line.startsWith(command) ? line.slice(command.length) : line;
  // Each piece starts where a variable does: a value ends there.
  const found = environment.split(/\s(?=[A-Za-z_]\w*=)/).find(piece => piece.startsWith(`${name}=`));
  return found?.slice(name.length + 1) || null;
}
