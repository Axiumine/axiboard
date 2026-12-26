// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Queue tab of a project reads and asks of its merge queue (src/main/merge-queue/ipc.ts). Times are
// milliseconds since 1970.

import type { MergeQueueAnswer, MergeQueueRemoteAction, MergeQueueStateDto, QueueCheck, QueueFailure, QueueFix, QueueItem, QueueItemState, QueueLanding, QueueRejection, QueueSearch } from '../../../shared/src/remote/dto-merge-queue';

// The queue as it is read is shared with the phone (dto-merge-queue.ts); here `repository` is the folder's path.
export type { MergeQueueAnswer, QueueCheck, QueueFailure, QueueFix, QueueItem, QueueItemState, QueueLanding, QueueRejection, QueueSearch };

export interface MergeQueueState extends MergeQueueStateDto {
  /** The app's own engine runs the queue: it has no dashboard. */
  ownEngine?: boolean;
}

/** A repository the queue can be turned on for, and what turning it on would meet there. */
export interface MergeQueueRepository {
  root: string;
  /** The default branch of origin, or null when it is not known. */
  branch: string | null;
  /** The command that will check each batch; '' when none was found. */
  check: string;
  /** The whole command of the check that will be written; '' when none was found. */
  gate: string;
  /** The text of the .mq.toml of its own, which is used as it is; null when it has none. */
  ownConfig: string | null;
  /** Why no hooks would be installed, or null when they will be. */
  noHooks: string | null;
  /** The projects that have its queue on already, and how its commits land for them. */
  shared: { projects: string[]; landing: QueueLanding } | null;
}

export interface MergeQueueSetup {
  installed: boolean;
  /** How to install the program the queue needs. */
  installCommand: string;
  integrationBranch: string;
  repositories: MergeQueueRepository[];
}

export interface MergeQueueRequest {
  repository: string;
  landing: QueueLanding;
}

export type MergeQueueActivation = { ok: true; repository: string; warnings: string[] } | { ok: false; error: string };

export type MergeQueueAction = MergeQueueRemoteAction | { op: 'auto-fixer'; on: boolean };

export interface TerminalSizeOf {
  cols: number;
  rows: number;
}

/** The part of window.api for the merge queue (types.d.ts has the rest). */
export interface MergeQueueApi {
  getMergeQueue(projectId: string): Promise<MergeQueueState | { error: string }>;
  getMergeQueueSetup(projectId: string): Promise<MergeQueueSetup | { error: string }>;
  activateMergeQueue(projectId: string, request: MergeQueueRequest): Promise<MergeQueueActivation | { error: string }>;
  deactivateMergeQueue(projectId: string): Promise<MergeQueueAnswer>;
  mergeQueueAction(projectId: string, action: MergeQueueAction): Promise<MergeQueueAnswer>;
  /** The end of the check's output for a rejected entry. */
  readMergeQueueLog(projectId: string, entryId: string): Promise<{ text: string } | { error: string }>;
  /** Starts the program's own dashboard, read only, in a terminal of this size. */
  openMergeQueueDashboard(projectId: string, size: TerminalSizeOf): Promise<{ id: string } | { error: string }>;
  sendMergeQueueDashboardInput(id: string, data: string): void;
  resizeMergeQueueDashboard(id: string, size: TerminalSizeOf): void;
  closeMergeQueueDashboard(id: string): void;
  /** A project's queue changed: read it again. */
  onMergeQueueChanged(callback: (projectId: string) => void): () => void;
  onMergeQueueDashboardData(callback: (id: string, data: string) => void): () => void;
  onMergeQueueDashboardExit(callback: (id: string) => void): () => void;
}
