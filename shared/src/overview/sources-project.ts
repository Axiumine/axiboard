// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sources-project.ts — what the sources of the widgets on the project itself answer: what it cost, its note, its tasks and
// schedules, what is left of the plan, and what its sessions take of the computer. sources.ts puts them with the others.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { CostPart } from './cost';

/** What the sessions of the project cost from Monday on, by CLI. */
interface CostSource {
  parts: CostPart[];
  /** The transcripts of before are still being read: there may be more. */
  isPartial?: true;
}

/** The first lines of note.md, as they are written; empty when it has none. */
interface NoteSource {
  text: string;
}

/** A task of a folder of the project, with its last run since the app started: nothing says how the ones of before ended. */
interface TaskItem {
  folder: string;
  name: string;
  state: 'idle' | 'running' | 'exited' | 'failed' | 'stopped';
  /** When its run started, which says which run it is. */
  startedAt: number | null;
  endedAt: number | null;
  exitCode: number | null;
  /** It was told to stop, and is still running. */
  isStopping: boolean;
  /** Why the app cannot run it. */
  cannotRun?: string;
}

interface TasksSource {
  tasks: TaskItem[];
  /** The folders whose tasks file could not be read, with why. */
  unread: { folder: string; message: string }[];
}

/** Why a schedule does not start by itself; `over` is one that had a single run to do, and `missed` when it did not do it. */
type SchedulePause = 'off' | 'project missing' | 'project done' | 'track done' | 'conditions off' | 'over' | 'missed';

interface ScheduleItem {
  id: string;
  name: string;
  nextAt: number | null;
  paused: SchedulePause | null;
  lastRunAt: string | null;
  lastSessionId: string | null;
  /** Why it did not start the last time it was due, when that was after its last run. */
  skipped: string | null;
}

interface SchedulesSource {
  schedules: ScheduleItem[];
}

/** A limit of a plan: how much of it is used, from 0 to 100, and when it starts again. */
interface QuotaWindow {
  key: string;
  label: string;
  used: number;
  resetsAt: number | null;
}

/** What one CLI says of its plan; `failed` is why it says nothing now. */
interface QuotaPart {
  cli: 'claude' | 'codex';
  windows: QuotaWindow[];
  failed?: string;
}

interface QuotaSource {
  /** The Claude account of the project, when there is more than one. */
  account: string | null;
  parts: QuotaPart[];
}

/** What a session and all it started take now. `cpu` is null until it was measured twice. */
interface ProcessItem {
  sessionId: string;
  session: string;
  bytes: number;
  cpu: number | null;
}

interface ProcessesSource {
  sessions: ProcessItem[];
}

export type { CostSource, NoteSource, ProcessesSource, ProcessItem, QuotaPart, QuotaSource, QuotaWindow, ScheduleItem, SchedulePause, SchedulesSource, TaskItem, TasksSource };
