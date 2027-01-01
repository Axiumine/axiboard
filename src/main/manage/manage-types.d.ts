// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tools that look at Axiboard itself take from the app, and what its
// handlers answer, as far as it is read there.
import type { StarPlace } from './star-place';
import type { UserNotification } from '../../../shared/src/notifications-model';
import type { SessionAlert } from '../session-alerts';
import type { NormalizedTask } from '../task-config';
import type { Confirmations } from './confirmations';
import type { ActivitySource } from './activity-tools';
import type { UserUndo } from './change-control';
import type { ScreenSources } from './open-in-app';
import type { ChangeLog } from './change-log';
import type { DeviceSends } from './device-tools';
import type { TextHit, TextQuery } from './session-text-index';

/** What the main window has in front (src/renderer/app/nav/current-place.ts). */
export interface PlaceInFront {
  view: string;
  sessionId?: string | null;
  projectId?: string | null;
  tab?: string | null;
}

/** A scheduled task as projects.ts lists it, and why it does not run now. */
export interface ScheduleInfo {
  id: string;
  name: string;
  projectId: string | null;
  trackId: string | null;
  cwd: string | null;
  prompt: string;
  condition?: { commits: boolean; checks: boolean; pulls: boolean; command: string | null } | null;
  every: string;
  atHour: number | null;
  atMinute: number | null;
  weekday: number | null;
  cron: string | null;
  runAt: string | null;
  cli: string | null;
  enabled: boolean;
  sessionConfig: Record<string, unknown>;
  sourceFile: string | null;
  lastRunAt: string | null;
  paused: string | null;
  /** The agent it runs as, when it has one. */
  agentProfileId?: string;
  agentName?: string | null;
}

/** What schedule_task needs of projects.ts: the schedules there are, and a new one. */
export interface ScheduleStore {
  listSchedules(): Array<{ every: string; enabled: boolean; lastRunAt: string | null }>;
  createSchedule(spec: Record<string, unknown>): { error?: string; schedule?: { id: string; runAt: string | null } };
}

/** What the app gives (app/session-control-wiring.ts). */
export interface ManageSources {
  /** The app's own handler of a channel, as a window calls it. */
  ask: (channel: string, ...args: unknown[]) => unknown;
  /** The sessions that finished and were not looked at. */
  unread: () => string[];
  alerts: () => SessionAlert[];
  place: () => Promise<PlaceInFront | null>;
  runningTasks: () => { projectPath: string; label: string; pid?: number }[];
  /** The tasks of a folder's tasks.json, read now, as the task manager reads them. */
  tasksIn: (folder: string) => NormalizedTask[];
  /** Ends the processes of a task that does not stop. */
  killTask: (pid: number) => void;
  /** The questions to the user. */
  confirmations: () => Confirmations;
  /** The title a running session's CLI shows in its terminal: its name until the transcript gives one. */
  cliTitleOf?: (sessionId: string) => string | null | undefined;
  /** A session wrote the prompt of this scheduled task. */
  markAgentPrompt: (scheduleId: string, prompt: string) => void;
  /** A scheduled task that a limited session made, changed or turned on keeps that session's limit. */
  holdAgentTask: (scheduleId: string, callerId: string) => void;
  schedules: () => ScheduleInfo[];
  /** The unread ones, newest first. */
  notifications: () => UserNotification[];
  findText: (query: TextQuery) => TextHit[];
  /** What the agents did, and a review's sessions. */
  activity: () => ActivitySource;
  now: () => number;
  /** Where the changes of sessions are kept. */
  changes: () => ChangeLog;
  /** Takes the undo the window has for the user, made with the tools. */
  offerUndo?: (undo: UserUndo) => void;
  /** Gives a star its colour and place again (star-place.ts). */
  restoreStar: (sessionId: string, place: StarPlace) => void;
  /** The windows, for open_in_axiboard. */
  screen: ScreenSources;
  /** The user's other devices, and what an agent sends there. */
  devices: DeviceSends;
}

/** get-process-usage's answer (main.ts measureProcessUsage). */
export interface ProcessUsage {
  totalMemBytes: number;
  usedMemBytes: number;
  axiboard: { rssBytes: number };
  owners: { kind: string; id?: string; label?: string; projectPath?: string | null; rssBytes: number; cpu?: number | null }[];
}

/** get-usage's and get-codex-usage's answer (claude-auth.ts, codex-auth.ts). */
export interface PlanUsage {
  limits?: { label: string; percent: number; reset?: string | null }[];
  _rateLimited?: boolean;
  retryAfterSeconds?: number;
  _error?: boolean;
  message?: string;
}
