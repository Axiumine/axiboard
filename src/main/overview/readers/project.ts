// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the project has of its own: its note, its tasks with their runs, its schedules, and what its sessions take of the
// computer now.
import fs from 'node:fs';
import type { NoteSource, ProcessesSource, ScheduleItem, SchedulePause, SchedulesSource, TaskItem, TasksSource } from '../../../../shared/src/overview/sources-project';
import { nextDueAt, onceStatus } from '../../../common/schedule-timing';
import { fieldsOf } from '../../../common/unknown-values';
import { redact } from '../../activity/redact';
import { isWritten, NOTE_FILE } from '../../project-note';
import type { scheduleNode } from '../../project-schedules';
import type { createTaskManager } from '../../task-manager';
import { fileIn, look } from '../folder-look';
import { listIn, SourceError, type SourceReader } from '../reading';

// --- Note ---

/** More than any widget shows: the whole of it is in its own page. */
const NOTE_BYTES = 8000;

/** The start of a file, up to the end of a line. */
async function startOf(file: string): Promise<string> {
  const handle = await fs.promises.open(file);
  try {
    const { buffer, bytesRead } = await handle.read({ buffer: Buffer.alloc(NOTE_BYTES) });
    const text = buffer.toString('utf8', 0, bytesRead);
    return bytesRead < NOTE_BYTES ? text : text.slice(0, text.lastIndexOf('\n') + 1) || text.slice(0, -1);
  } finally {
    await handle.close();
  }
}

export const noteReader: SourceReader<NoteSource, 'now'> = {
  kind: 'now',
  events: ['project-note-changed'],
  async read({ root }) {
    const looked = await look(root, async () => {
      const note = await fileIn(root, NOTE_FILE);
      return note ? startOf(note.file) : '';
    });
    if ('unread' in looked) throw new SourceError(looked.unread);
    return { value: { text: isWritten(looked.found) ? looked.found.replace(/^\s*\n/, '').trimEnd() : '' } };
  },
};

// --- Tasks ---

type TaskList = ReturnType<ReturnType<typeof createTaskManager>['listTasks']>;

const NEVER_RAN = { state: 'idle' as const, startedAt: null, endedAt: null, exitCode: null, stopRequested: false };

function taskItem(folder: string, { label, run, supported, error }: TaskList['tasks'][number]): TaskItem {
  const { state, startedAt, endedAt, exitCode, stopRequested } = { ...NEVER_RAN, ...run };
  return {
    folder,
    name: label,
    state,
    startedAt,
    endedAt,
    exitCode,
    isStopping: stopRequested,
    ...(!supported && { cannotRun: error || 'Axiboard cannot run it' }),
  };
}

export const tasksReader: SourceReader<TasksSource, 'now'> = {
  kind: 'now',
  events: ['task-state-changed', 'project-tasks-changed'],
  async read({ root, folders }, { ask }) {
    const lists = Object.entries(await ask<Record<string, TaskList>>('list-tasks-for-projects', [...new Set([root, ...folders])]));
    return {
      value: {
        tasks: lists.flatMap(([folder, { tasks }]) => tasks.map((task) => taskItem(folder, task))),
        unread: lists.flatMap(([folder, { error }]) => (error ? { folder, message: error } : [])),
      },
    };
  },
};

// --- Schedules ---

export type ListedSchedule = ReturnType<typeof scheduleNode>;

export interface SchedulesDeps {
  /** project-schedules.ts schedulePausedReason */
  pausedReason: (schedule: ListedSchedule) => Exclude<SchedulePause, 'over' | 'missed'> | null;
  /** Whether a session is still there to open. */
  isKnown: (sessionId: string) => boolean;
}

function pauseOf(schedule: ListedSchedule, pausedReason: SchedulesDeps['pausedReason'], now: number): SchedulePause | null {
  const once = schedule.every === 'once' ? onceStatus(schedule, now) : 'planned';
  if (once === 'done') return 'over';
  return pausedReason(schedule) ?? (once === 'missed' ? 'missed' : null);
}

/** Why the last time it was due did not start it, when it did not run since. What a check printed may be in it. */
function skippedOf({ skips, lastRunAt }: ListedSchedule): string | null {
  const { at, text } = fieldsOf(skips?.at(0));
  if (typeof at !== 'string' || typeof text !== 'string') return null;
  return Date.parse(at) > Date.parse(lastRunAt ?? '') || !lastRunAt ? redact(text) : null;
}

export function schedulesReader({ pausedReason, isKnown }: SchedulesDeps): SourceReader<SchedulesSource, 'now'> {
  return {
    kind: 'now',
    events: ['projects-changed'],
    async read({ id }, { ask, now }) {
      const all = listIn(await ask<ListedSchedule[]>('list-schedules'), 'the schedules');
      const at = now();
      const schedules = all
        .filter(({ projectId }) => projectId === id)
        .map((schedule): ScheduleItem => ({
          id: schedule.id,
          name: schedule.name,
          nextAt: nextDueAt(schedule, at),
          paused: pauseOf(schedule, pausedReason, at),
          lastRunAt: schedule.lastRunAt,
          lastSessionId: schedule.lastSessionId && isKnown(schedule.lastSessionId) ? schedule.lastSessionId : null,
          skipped: skippedOf(schedule),
        }));
      return { value: { schedules } };
    },
  };
}

// --- Memory and CPU ---

/** The status bar measures every 15 seconds: its last measurement is as good, and the computer is not made to measure twice. */
const MEASURED_MS = 20_000;

interface Measured {
  owners: { kind: string; id: string; type: string; rssBytes: number; cpu: number | null }[];
}

export function processesReader({ titleOf }: { titleOf: (sessionId: string) => string }): SourceReader<ProcessesSource, 'now'> {
  return {
    kind: 'now',
    events: ['session-detected', 'process-exited'],
    async read(_project, { ask, sessionIds }) {
      const { owners } = await ask<Measured>('get-process-usage', MEASURED_MS);
      const own = sessionIds();
      const sessions = owners
        .filter(({ kind, id }) => kind === 'session' && own.has(id))
        .map(({ id, type, rssBytes, cpu }) => ({
          sessionId: id,
          session: titleOf(id) || (type === 'terminal' ? 'Terminal' : ''),
          bytes: rssBytes,
          cpu,
        }));
      return { value: { sessions } };
    },
  };
}
