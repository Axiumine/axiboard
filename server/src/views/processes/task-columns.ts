// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the sessions, the tasks and their processes read in the table.
import type { Column, Tone } from '../../ui/kit';
import type { TaskLine } from './owner-lines';

const LEVEL_TONES = { low: undefined, mid: 'warning', high: 'danger' } as const;
const PROCESS_STATES = { root: 'root', kill: '', force: 'kill asked' } as const;

function nameText(line: TaskLine): string {
  if (line.kind === 'note') return `    ${line.text}`;
  if (line.kind === 'process') return `${'  '.repeat(line.depth)}  └ ${line.name}`;
  return `${line.open ? '▾' : '▸'} ${line.title}`;
}

function stateText(line: TaskLine): string {
  if (line.kind === 'process') return PROCESS_STATES[line.step];
  if (line.kind === 'note') return '';
  if (line.badge) return line.badge;
  return line.found ? '' : 'not measured';
}

function stateTone(line: TaskLine): Tone {
  if (line.kind !== 'owner' || !line.badge) return 'muted';
  return line.badge === 'working' ? 'ok' : 'warning';
}

export const TASK_COLUMNS: readonly Column<TaskLine>[] = [
  { title: 'Session or task', text: nameText },
  { title: 'RAM', width: 9, align: 'right', text: (line) => (line.kind === 'note' ? '' : line.memory), tone: (line) => (line.kind === 'owner' ? LEVEL_TONES[line.level] : undefined) },
  { title: 'CPU', width: 6, align: 'right', text: (line) => (line.kind === 'note' ? '' : line.cpu) },
  { title: 'Procs', width: 6, align: 'right', text: (line) => (line.kind === 'owner' ? line.processes : '') },
  { title: 'Up', width: 8, align: 'right', text: (line) => (line.kind === 'owner' ? line.up : '') },
  { title: 'State', width: 13, text: stateText, tone: stateTone },
];

/** What the table has no room for, of the line the cursor is on. */
export function detailText(line: TaskLine | undefined): string {
  if (line?.kind === 'owner') return [line.subtitle, line.share].filter(Boolean).join(' · ');
  if (line?.kind === 'process') return [`PID ${String(line.proc.pid)}`, line.command].filter(Boolean).join(' · ');
  return '';
}
