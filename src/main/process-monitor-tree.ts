// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The processes of one tree (process-monitor.ts): a root and all under it, what they cost, and how they are named.

import path from 'path';
import type { ProcessInfo, ProcessTable } from './process-monitor-parsers';

/** A process of a tree, with its depth below the root. */
export interface TreeProcess extends ProcessInfo {
  depth: number;
  command?: string | null;
  label?: string;
}

export interface TreeSummary {
  rssBytes: number;
  cpu: number | null;
  processCount: number;
}

// Interpreters whose own name says little: "node" is more useful as "node claude".
const SCRIPT_HOSTS = new Set(['node', 'bun', 'deno', 'python', 'python3', 'ruby', 'perl', 'php', 'java']);
// Flags after which an interpreter runs inline code, not a file.
const INLINE_CODE_FLAGS = new Set(['-e', '--eval', '-p', '--print', '-c']);

/**
 * The process at `rootPid` and every descendant, root first, each with its
 * depth below the root. Empty when the root is gone.
 */
export function collectTree(table: ProcessTable, rootPid: number | null | undefined): TreeProcess[] {
  const root = rootPid ? table.get(rootPid) : undefined;
  if (!root) return [];
  const children = new Map<number, ProcessInfo[]>();
  for (const proc of table.values()) {
    if (proc.pid === proc.ppid) continue;
    const siblings = children.get(proc.ppid);
    if (siblings) siblings.push(proc);
    else children.set(proc.ppid, [proc]);
  }
  const out: TreeProcess[] = [];
  const seen = new Set<number>();
  const visit = (proc: ProcessInfo, depth: number): void => {
    if (seen.has(proc.pid)) return;
    seen.add(proc.pid);
    out.push({ ...proc, depth });
    const kids = (children.get(proc.pid) || []).slice().sort((a, b) => b.rssBytes - a.rssBytes);
    for (const kid of kids) visit(kid, depth + 1);
  };
  visit(root, 0);
  return out;
}

/** The first argument that looks like a file, skipping flags; inline code (-e, -c) has none. */
function scriptOf(commandLine: string): string | null {
  for (const arg of commandLine.split(/\s+/).slice(1)) {
    if (INLINE_CODE_FLAGS.has(arg)) return null;
    if (!arg || arg.startsWith('-')) continue;
    if (/[/.]/.test(arg) || /^[A-Za-z]:\\/.test(arg)) return arg;
  }
  return null;
}

/** "node" alone hides which program it runs; name the script too when there is one. */
export function friendlyName(name: string | null | undefined, commandLine: string | null | undefined): string {
  const base = (name || '').replace(/\.exe$/i, '');
  if (!name || !SCRIPT_HOSTS.has(base.toLowerCase()) || !commandLine) return name || '';
  const script = scriptOf(commandLine);
  return script === null ? name : `${base} ${path.win32.basename(script)}`;
}

/** Total memory, CPU and process count of one tree. */
export function summarizeTree(procs: ReadonlyArray<{ rssBytes?: number; cpu?: number | null }>): TreeSummary {
  let rssBytes = 0;
  let cpu = 0;
  let hasCpu = false;
  for (const proc of procs) {
    rssBytes += proc.rssBytes || 0;
    if (typeof proc.cpu === 'number') {
      cpu += proc.cpu;
      hasCpu = true;
    }
  }
  return { rssBytes, cpu: hasCpu ? Math.round(cpu * 10) / 10 : null, processCount: procs.length };
}

/** Deepest first, so nothing gets a chance to respawn or be reparented midway. */
export function killOrder<P extends { depth: number }>(procs: P[]): P[] {
  return procs.slice().sort((a, b) => b.depth - a.depth);
}
