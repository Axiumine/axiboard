// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of the project flows (flows.ts) and what their parts (flows-*.ts) are built over.
import type { FlowDialogs, MarkDoneWorktree } from './flows-dialogs';
import type { FlowFolder, FlowProject, FlowSchedule, FlowSession, FlowTrack, FlowsEnv, RunningWork } from './flows-env';

/** A row of a context menu, as showContextMenu takes it. */
export interface FlowMenuItem {
  label?: string;
  icon?: string;
  hint?: string;
  disabled?: boolean;
  sep?: boolean;
  submenu?: FlowMenuItem[];
  onClick?: () => unknown;
}

/** A project's worktree with whether git reports uncommitted changes now. */
export interface WorktreeState extends MarkDoneWorktree {
  path: string;
  branch: string;
  dirty: boolean;
}

/** What a preload call answers: the members the flows read. */
export interface ApiResult {
  error?: string;
  /** What is done all the same, and went wrong. */
  warning?: string;
  dirty?: boolean;
  sessionIds?: string[];
  formerTrackName?: string | null;
}

export const answer = (value: ApiResult | null | undefined): ApiResult | null | undefined => value;

/** A project's snooze, remove and flow functions, by their legacy global names. */
export interface ProjectFlows {
  promptNewTrack(project: FlowProject): Promise<void>;
  renameProjectFlow(project: FlowProject): Promise<void>;
  renameTrackFlow(project: FlowProject, track: FlowTrack): Promise<void>;
  renameSessionFlow(session: FlowSession): Promise<void>;
  attachFolderFlow(project: FlowProject, mode: string, folderPath?: string | null): Promise<void>;
  confirmDetachFolder(project: FlowProject, folder: FlowFolder): Promise<{ removeWorktree: boolean } | null>;
  detachFolderFlow(project: FlowProject, folder: FlowFolder): Promise<void>;
  deleteTrackFlow(project: FlowProject, track: FlowTrack): Promise<void>;
  projectWorktreesWithState(project: FlowProject): Promise<WorktreeState[]>;
  deleteProjectWorktrees(project: FlowProject, worktrees: readonly WorktreeState[]): Promise<string[]>;
  runningWorkInProject(project: FlowProject): Required<RunningWork>;
  anyRunningWork(running: RunningWork): boolean;
  stopRunningWork(running: RunningWork): Promise<void>;
  runningWorkLines(running: RunningWork): string[];
  busyNote(running: RunningWork): string;
  dialogListHtml(lines: readonly string[], max?: number): string;
  confirmStopWork(project: FlowProject | null | undefined, running: RunningWork, options?: { where?: string }): Promise<boolean>;
  confirmMarkDone(project: FlowProject, info: { running: RunningWork; schedules: readonly FlowSchedule[]; worktrees: readonly WorktreeState[] }): Promise<{ deleteWorktrees: boolean } | null>;
  toggleTrackDone(project: FlowProject, track: FlowTrack, patch: (fields: { status: string }) => unknown): Promise<void>;
  toggleProjectDone(project: FlowProject): Promise<void>;
  stopAllInProject(project: FlowProject): Promise<void>;
  isProjectSnoozed(project: FlowProject): boolean;
  projectSnoozedKey(projects: readonly FlowProject[]): string;
  armProjectWakeTimer(projects: readonly FlowProject[]): void;
  snoozeProject(project: FlowProject, snoozedUntil: string | null): Promise<void>;
  wakeProject(project: FlowProject): Promise<void>;
  pickSnoozeTime(project: FlowProject): Promise<void>;
  snoozeSubmenu(project: FlowProject): FlowMenuItem[];
  snoozeMenuItems(project: FlowProject): FlowMenuItem[];
  projectStatusChip(project: FlowProject): string;
  /** The window's focus repaints the list when a wake time may have passed. */
  installFocusRepaint(): void;
  isRemoveProjectWord(value: unknown): boolean;
  confirmRemoveProject(project: FlowProject): Promise<boolean>;
  removeProjectFlow(project: FlowProject): Promise<void>;
}

/** What a part of the flows is built over: the page, the dialogs, and the flows as they are when called. */
export interface FlowContext {
  readonly env: FlowsEnv;
  readonly dialogs: FlowDialogs;
  readonly flows: () => ProjectFlows;
}
