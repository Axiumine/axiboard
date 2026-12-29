// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions and tasks by RAM as lines of a list, each open one followed by its processes.
import { MAX_PROCESS_ROWS, formatBytes, formatCpu, formatShare, formatUptime, hiddenProcessesText, killKey, memoryLevel, ownerKey, ownerSubtitle, ownerTitle, type OwnedProcess, type Owner, type ProcessUsage } from '@axiboard/shared/process-usage';
import type { Session } from '@axiboard/shared/remote/dto';
import type { Marks } from './marks';

export interface OwnerLine {
  readonly kind: 'owner';
  readonly key: string;
  readonly owner: Owner;
  readonly title: string;
  readonly subtitle: string;
  readonly memory: string;
  readonly share: string;
  readonly level: 'low' | 'mid' | 'high';
  readonly cpu: string;
  /** How many processes its tree has. */
  readonly processes: string;
  readonly up: string;
  readonly badge: 'stopping…' | 'working' | null;
  /** False when its pid was not in the process table. */
  readonly found: boolean;
  /** What can be done to it now. */
  readonly step: 'stop' | 'stopping' | 'force';
  readonly open: boolean;
}

export interface ProcessLine {
  readonly kind: 'process';
  readonly key: string;
  readonly owner: Owner;
  readonly proc: OwnedProcess;
  readonly name: string;
  readonly memory: string;
  readonly cpu: string;
  readonly command: string | null;
  readonly depth: number;
  /** The session's own process is not ended alone. */
  readonly step: 'root' | 'kill' | 'force';
}

export interface NoteLine {
  readonly kind: 'note';
  readonly key: string;
  readonly text: string;
}

export type TaskLine = OwnerLine | ProcessLine | NoteLine;

export interface ListState {
  readonly sessions: ReadonlyMap<string, Session>;
  readonly marks: Marks;
  /** The owners that show their processes (ownerKey). */
  readonly open: ReadonlySet<string>;
}

/** How far a process is indented: deeper ones line up with the sixth. */
const MAX_DEPTH = 6;

function ownerStep(owner: Owner, key: string, marks: Marks): OwnerLine['step'] {
  if (marks.stopping.has(key)) return 'stopping';
  return marks.stopAsked.has(key) || owner.stopRequested ? 'force' : 'stop';
}

function badgeOf(owner: Owner, step: OwnerLine['step']): OwnerLine['badge'] {
  if (step !== 'stop') return 'stopping…';
  return owner.busy ? 'working' : null;
}

function ownerLine(owner: Owner, data: ProcessUsage, state: ListState): OwnerLine {
  const key = ownerKey(owner);
  const step = ownerStep(owner, key, state.marks);
  return {
    kind: 'owner',
    key,
    owner,
    step,
    title: ownerTitle(owner, state.sessions),
    subtitle: ownerSubtitle(owner),
    memory: formatBytes(owner.rssBytes),
    share: formatShare(owner.rssBytes, data.totalMemBytes),
    level: memoryLevel(owner.rssBytes),
    cpu: formatCpu(owner.cpu),
    processes: String(owner.processCount),
    // Uptimes count to when the computer measured, so they move with each refresh.
    up: formatUptime(owner.startedAt, data.sampledAt),
    badge: badgeOf(owner, step),
    found: owner.found,
    open: state.open.has(key),
  };
}

function processStep(owner: Owner, proc: OwnedProcess, marks: Marks): ProcessLine['step'] {
  if (proc.depth === 0) return 'root';
  return marks.killAsked.has(killKey(owner, proc.pid)) ? 'force' : 'kill';
}

function processLine(owner: Owner, proc: OwnedProcess, marks: Marks): ProcessLine {
  return {
    kind: 'process',
    key: killKey(owner, proc.pid),
    owner,
    proc,
    name: proc.label || proc.name || '?',
    memory: formatBytes(proc.rssBytes),
    cpu: formatCpu(proc.cpu),
    command: proc.command || null,
    depth: Math.min(proc.depth, MAX_DEPTH),
    step: processStep(owner, proc, marks),
  };
}

function processLines(owner: Owner, marks: Marks): TaskLine[] {
  const key = ownerKey(owner);
  if (!owner.processes.length) return [{ kind: 'note', key: `${key}|none`, text: 'No process found for this PID.' }];
  const lines: TaskLine[] = owner.processes.slice(0, MAX_PROCESS_ROWS).map((proc) => processLine(owner, proc, marks));
  const hidden = owner.processes.slice(MAX_PROCESS_ROWS);
  if (hidden.length) lines.push({ kind: 'note', key: `${key}|more`, text: hiddenProcessesText(hidden) });
  return lines;
}

export function taskLines(data: ProcessUsage, state: ListState): TaskLine[] {
  if (!data.owners.length) return [{ kind: 'note', key: 'none', text: 'No session or task is running.' }];
  return data.owners.flatMap((owner) => {
    const line = ownerLine(owner, data, state);
    return [line, ...(line.open ? processLines(owner, state.marks) : [])];
  });
}
