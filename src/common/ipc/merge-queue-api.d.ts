// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Queue tab of a project reads and asks of its merge queue (src/main/merge-queue/ipc.ts). Times are
// milliseconds since 1970.

export type QueueLanding = 'direct' | 'integration' | 'approve';

export type QueueItemState = 'queued' | 'verifying' | 'landed' | 'rejected';

export type QueueRejection = 'check-failed' | 'conflict' | 'dependency' | 'timeout' | 'abandoned' | 'unknown';

export type QueueDrainState = 'idle' | 'running' | 'retrying' | 'awaiting-approval' | 'stopped';

/** Why a commit was rejected, as far as the queue kept it. */
export interface QueueFailure {
  reason: QueueRejection;
  summary: string;
  gate: string | null;
  failedTest: string | null;
  /** The files in conflict. */
  files: string[];
  hasLog: boolean;
  /** The queue can run it again as it is: not once the time to take it up has passed. */
  retry: boolean;
}

/** Who deals with a rejected commit when its session does not: the fixer at work on it, or the offer to start one. */
export interface QueueFix {
  /** The fixer's session, while it runs. */
  sessionId: string | null;
  offered: boolean;
}

/** One commit a session sent. */
export interface QueueItem {
  id: string;
  title: string;
  state: QueueItemState;
  /** The name of the session in its squad. */
  sender: string | null;
  sessionId: string | null;
  /** Since when it has been in its state. */
  since: number | null;
  /** The entry it waits behind. */
  blockedBy: string | null;
  failure: QueueFailure | null;
  /** Set when a fixer works on it or is offered. */
  fix?: QueueFix;
}

/** A batch split in parts to find the commit that fails: the entries by where they are in the search. */
export interface QueueSearch {
  testing: string[];
  passed: string[];
  failed: string[];
  waiting: string[];
}

/** The batch being verified now. */
export interface QueueCheck {
  step: string | null;
  startedAt: number | null;
  entries: string[];
  search: QueueSearch | null;
}

export interface MergeQueueState {
  enabled: boolean;
  /** Why this computer cannot run a queue, or null. */
  unsupported: string | null;
  /** The main folder of the repository the queue is on for. */
  repository: string | null;
  landing: QueueLanding;
  /** The branch it lands on, once the queue has been read. */
  target: string | null;
  paused: boolean;
  drain: QueueDrainState;
  problem: string | null;
  /** Whether a fixer starts by itself for a rejected commit nobody deals with. */
  autoFixer: boolean;
  /** The app's own engine runs the queue: it has no dashboard. */
  ownEngine?: boolean;
  /** Why the main folder is not up to date, or null. */
  mainFolder: string | null;
  check: QueueCheck | null;
  items: QueueItem[];
  /** The other projects that have the queue on for the same repository. */
  sharedWith: string[];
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

export type MergeQueueAction =
  | { op: 'retry' | 'cancel' | 'start-fixer'; entryId: string }
  | { op: 'auto-fixer'; on: boolean }
  /** The yes is for these commits, the ones the tab showed: with more waiting, nothing is pushed. */
  | { op: 'approve'; entryIds: string[] }
  | { op: 'pause' | 'resume' };

export type MergeQueueAnswer = { ok: true } | { error: string };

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
