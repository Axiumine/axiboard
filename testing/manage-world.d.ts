// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The world of testing/manage-app.js, what a test fills in: declarations only.
import type { UserNotification } from '../shared/src/notifications-model';
import type { SendAnswer, SendTarget } from '../shared/src/send-model';
import type { Confirmation } from '../src/common/ipc/confirmations-api';
import type { Confirmations } from '../src/main/manage/confirmations';
import type { NormalizedTask } from '../src/main/task-config';
import type { ActionText } from '../src/main/activity/read-action';
import type { ChangeLog } from '../src/main/manage/change-log';
import type { ActivitySource } from '../src/main/manage/activity-tools';
import type { ManageSources, PlaceInFront, ScheduleInfo } from '../src/main/manage/manage-types';
import type { TextHit, TextQuery } from '../src/main/manage/session-text-index';
import type { SessionAlert } from '../src/main/session-alerts';
import type { createSessionControl } from '../src/main/session-control';
import type { Message } from '../src/main/session-control-read';
import type { PlanTools } from '../src/main/session-control-tools';
import type { CachedSession, ControlLiveState, Project, ProjectFolder, SessionMeta, Track } from '../src/main/session-control-types';

export type Deps = Parameters<typeof createSessionControl>[0];
export type { ManageSources, ActivitySource };

export type WorldRow = SessionMeta & { sessionId: string };

/** What a test says of a session it adds: what is not named goes into its row. */
export type SessionSpec = SessionMeta & {
  project?: string;
  title?: string;
  live?: Partial<ControlLiveState> | null;
  folder?: string;
};

type PlanRead = Extract<ReturnType<PlanTools['read']>, { ok: true }>;

/** A project's plan, or why it cannot be read. */
export type WorldPlan = Partial<Pick<PlanRead, 'phases'>> & { todos?: (PlanRead['todos'][number] & { text: string })[]; error?: string };

export interface World {
  settings: ReturnType<Deps['settingsFor']>;
  rows: Map<string, WorldRow>;
  cached: Map<string, CachedSession & { sessionId: string }>;
  live: Map<string, ControlLiveState>;
  projects: Project[];
  folders: Record<string, ProjectFolder[]>;
  tracks: Record<string, Track[]>;
  plans: Record<string, WorldPlan> | undefined;
  messages: Record<string, Message[]>;
  /** The app's handlers that were called, [channel, ...args] each. */
  asked: unknown[][];
  errors: unknown[][];
  /** The answers of the app's own handlers, by channel: a value, or a function of the call's arguments. */
  handlers: Record<string, unknown>;
  unread: string[];
  alerts: SessionAlert[];
  place: PlaceInFront | null;
  tasks: { projectPath: string; label: string }[];
  schedules: ScheduleInfo[];
  notifications: UserNotification[];
  found: (query: TextQuery) => TextHit[];
  activity?: ActivitySource;
  /** The session the user looks at, those in a window of their own, those with a diff waiting, and what was sent to the window. */
  looking: string | null;
  ownWindows: string[];
  pendingDiffs: string[];
  shown: unknown[][];
  /** The user's other devices, what agents sent there with who sent it, and what a send answers when it does not go. */
  devices: SendTarget[];
  sends: [callerId: string, outgoing: Parameters<ManageSources['devices']['send']>[1]][];
  sendAnswer?: SendAnswer;
  /** The undo of the window, as the core offers it. */
  userUndo?: Parameters<NonNullable<ManageSources['offerUndo']>>[0];
  changes?: ChangeLog;
  /** The questions the user was asked, and what they answer: nothing leaves one open. */
  questions: Confirmation[];
  confirmations?: Confirmations;
  reply?: (question: Confirmation) => boolean | undefined;
  /** The tasks of each folder's tasks.json. */
  taskFiles: Record<string, NormalizedTask[]>;
  /** The scheduled tasks marked as written by a session. */
  marked: [string, string][];
  /** By call id. */
  actionTexts?: Record<string, ActionText>;
}
