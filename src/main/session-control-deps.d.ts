// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What createSessionControl (session-control.ts) takes from the app, and what a call answers.

import type { CreateWorktree } from './session-control-worktree';
import type { FolderSettings, Launcher, SessionAgents } from './session-starts';
import type { ManageSources, ScheduleStore } from './manage/manage-types';
import type { StopResult } from './manage/stop-session';
import type { Message } from './session-control-read';
import type { PlanTools } from './session-control-tools';
import type { GenUiRecord } from '../common/genui-types';
import type { CachedSession, ControlLiveState, Project, ProjectFolder, ProjectSessionRow, SessionMeta, Track } from './session-control-types';
import type { SquadStore } from './squad-store';
import type { SentNotification } from './notification-center-types';

export interface SquadMemberRow {
  sessionId: string;
  squadName: string;
}

interface Logger {
  error: (...args: unknown[]) => void;
}

/** The result of a call: its value, or the sentence for the agent. */
/** `text` is for a tool that answers in words the agent reads as they are (show_ui, ui_reference); the others give a `value`, which goes out as JSON, or as an image when it is an ImageAnswer (tool-image.ts). */
export type CallOutcome = { ok: true; value: unknown } | { ok: true; text: string } | { ok: false; error: string };

/** Who may call (checkCaller): its current id, or the reason for the agent. */
export type CallerCheck = { ok: true; callerId: string } | { ok: false; error: string };

/** The dependencies of createSessionControl, as far as they are read here. */
export interface SessionControlDeps {
  usage?: import('./launch-quota').ReadUsage;
  launcher: Launcher;
  db: {
    getMeta: (id: string) => SessionMeta | null | undefined;
    readonly getCachedSessionInfo: (id: string) => CachedSession | null | undefined;
    setSessionLaunch(id: string, link: { launchedBy: string | null; squadId: string; squadName: string }): unknown;
    countLaunchedBy(id: string): number;
    squadMembers(squadId: string): SquadMemberRow[];
  };
  projects: {
    listProjects(): Project[];
    listProjectFolders(projectId: string): ProjectFolder[];
    listTracks(projectId: string): Track[];
    resolveScheduleContext(spec: { projectId?: string | null; trackId: string | null; cwd?: string | null; cli?: string | null; agentProfileId?: string }): { target: { projectPath: string }; runtime?: string; error?: string };
    isInside(folder: string, parent: string): boolean;
    listProjectSessions(projectId: string, archived?: boolean): ProjectSessionRow[];
    hasSessions(folder: string): boolean;
  } & ScheduleStore;
  liveState: (id: string) => ControlLiveState | null | undefined;
  liveStates: () => ControlLiveState[];
  readTail: (id: string, n: number) => Promise<{ messages?: Message[]; error?: string }>;
  stopSession: (id: string) => Promise<StopResult>;
  /** A wait_for_sessions of a session begins (session-awaiting.ts); what it returns ends it. */
  beginWait?: (callerId: string, sessionIds: readonly string[], seconds: number) => () => void;
  agentState?: (id: string) => Promise<string | null | undefined> | null | undefined;
  stopEnded?: (id: string, folder?: string | null) => Promise<{ stopped: boolean; automations?: unknown } | null> | null;
  settingsFor: (folder: string) => FolderSettings;
  isCliEnabled: (cli: string) => boolean;
  newId: () => string;
  log: Logger;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout> | undefined) => void;
  squads: SquadStore;
  wake: (id: string, line: string) => void;
  hasTools: (id: string) => boolean;
  notify: (sessionId: string, sent: SentNotification) => { id: number } | { error: string };
  createWorktree: CreateWorktree;
  carryClaudeAnswers?: (from: string, to: string) => Promise<unknown>;
  /** Where show_ui keeps what it shows (genui-store.ts, the default). */
  genUi?: { save(input: { sessionId: string; projectId: string | null; title: string; source: string }): GenUiRecord };
  /** The projects' plans (projects.js planTools), for read_plan and update_plan. */
  plans?: PlanTools;
  /** What is read of the agent profiles; none where there are none. */
  agents?: SessionAgents;
  /** What the tools that look at Axiboard itself read of it (manage/). */
  app?: ManageSources;
}
