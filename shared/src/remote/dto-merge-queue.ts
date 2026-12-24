// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue of a project as the desktop's Queue tab and a paired phone read it (src/main/merge-queue/tab-state.ts,
// src/main/remote-merge-queue.ts), and what either may ask of it. Times are milliseconds since 1970.

type QueueLanding = 'direct' | 'integration' | 'approve';

type QueueItemState = 'queued' | 'verifying' | 'landed' | 'rejected';

type QueueRejection = 'check-failed' | 'conflict' | 'dependency' | 'timeout' | 'abandoned' | 'unknown';

type QueueDrainState = 'idle' | 'running' | 'retrying' | 'awaiting-approval' | 'stopped';

/** Why a commit was rejected, as far as the queue kept it. */
interface QueueFailure {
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
interface QueueFix {
  /** The fixer's session, while it runs. */
  sessionId: string | null;
  offered: boolean;
}

/** One commit a session sent. */
interface QueueItem {
  id: string;
  title: string;
  state: QueueItemState;
  /** The name of the session in its squad. */
  sender: string | null;
  sessionId: string | null;
  /** The branch it comes from; left out by an older desktop, and where the queue does not know it. */
  branch?: string;
  /** Since when it has been in its state. */
  since: number | null;
  /** The entry it waits behind. */
  blockedBy: string | null;
  failure: QueueFailure | null;
  /** Set when a fixer works on it or is offered. */
  fix?: QueueFix;
}

/** A batch split in parts to find the commit that fails: the entries by where they are in the search. */
interface QueueSearch {
  testing: string[];
  passed: string[];
  failed: string[];
  waiting: string[];
}

/** The batch being verified now. */
interface QueueCheck {
  step: string | null;
  startedAt: number | null;
  entries: string[];
  search: QueueSearch | null;
}

/** The commits that landed today, by the computer's day, however many of them the items hold. */
interface LandedToday {
  count: number;
  /** There may have been more: the queue remembers only so many. */
  isLeast?: true;
  /** The next midnight of the computer: from then on none of these is of today. */
  until: number;
}

interface MergeQueueStateDto {
  enabled: boolean;
  /** Why this computer cannot run a queue, or null. */
  unsupported: string | null;
  /** The repository the queue is on for: a phone gets the name of its folder, the desktop's own pages its path. */
  repository: string | null;
  landing: QueueLanding;
  /** The queue runs on the app's own engine, which has no dashboard. */
  ownEngine?: boolean;
  /** The branch it lands on, once the queue has been read. */
  target: string | null;
  paused: boolean;
  drain: QueueDrainState;
  problem: string | null;
  /** Whether a fixer starts by itself for a rejected commit nobody deals with. */
  autoFixer: boolean;
  /** Why the main folder is not up to date, or null. */
  mainFolder: string | null;
  check: QueueCheck | null;
  items: QueueItem[];
  /** Left out until the queue has been read, and by a desktop that does not count them. */
  landedToday?: LandedToday;
  /** The other projects that have the queue on for the same repository. */
  sharedWith: string[];
}

/** What a phone may ask of a queue that is on. */
type MergeQueueRemoteAction =
  | { op: 'retry' | 'cancel' | 'start-fixer'; entryId: string }
  /** The yes is for these commits, the ones that were shown: with more waiting, nothing is pushed. */
  | { op: 'approve'; entryIds: string[] }
  | { op: 'pause' | 'resume' }
  /** Whether a fixer starts by itself. A desktop that does not offer activate-merge-queue refuses it. */
  | { op: 'auto-fixer'; on: boolean };

type MergeQueueAnswer = { ok: true } | { error: string };

/** A repository the queue can be turned on for, and what turning it on would meet there. */
interface MergeQueueRepositoryDto {
  /** Its folder, which names it in the request. */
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

interface MergeQueueSetupDto {
  /** Whether the program the queue needs is on the computer. */
  installed: boolean;
  /** How to install it there. */
  installCommand: string;
  integrationBranch: string;
  repositories: MergeQueueRepositoryDto[];
}

/** The queue to turn on: only a repository the set-up of the project lists is taken. */
interface MergeQueueRequestDto {
  repository: string;
  landing: QueueLanding;
}

type MergeQueueActivationDto = { ok: true; repository: string; warnings: string[] } | { ok: false; error: string };

export type {
  LandedToday, MergeQueueActivationDto, MergeQueueAnswer, MergeQueueRemoteAction, MergeQueueRepositoryDto, MergeQueueRequestDto, MergeQueueSetupDto, MergeQueueStateDto,
  QueueCheck, QueueDrainState, QueueFailure, QueueFix, QueueItem, QueueItemState, QueueLanding, QueueRejection, QueueSearch,
};
