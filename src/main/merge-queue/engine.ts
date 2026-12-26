// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue as Axiboard sees it: each session commits in a worktree of its own and submits the commit, and one
// drain at a time verifies the queued commits in batches and lands those that pass. The worktree stays where it is.
// Everything here is in Axiboard's own words; the program that does the work is behind QueueEngine
// (git-mq-engine.ts, or native/ where git-mq is not tried).
// Times are milliseconds since 1970.

export type EntryState = 'queued' | 'verifying' | 'landed' | 'rejected' | 'unknown';
export type RejectReason = 'check-failed' | 'conflict' | 'dependency' | 'timeout' | 'cancelled' | 'abandoned' | 'unknown';

/** One submitted commit. */
export interface QueueEntry {
  id: string;
  name: string;
  title: string | null;
  branch: string | null;
  commit: string | null;
  state: EntryState;
  /** Set when the entry is rejected. */
  reason: RejectReason | null;
  summary: string | null;
  submittedAt: number | null;
  finishedAt: number | null;
  landedCommit: string | null;
  verifySeconds: number | null;
  submittedBy: string | null;
  session: string | null;
  after: string[];
  /** Who has to deal with a rejected entry, and until when. */
  owner: string | null;
  ownerExpiresAt: number | null;
}

/** One check (test, lint...) of the batch under verification. */
export interface GateRun {
  name: string;
  status: string;
  elapsedSeconds: number;
}

/** A part of a batch in the search for the commit that fails: the batch is split in two until it is found. */
export interface BisectionNode {
  entries: string[];
  outcome: 'testing' | 'landed' | 'rejected' | 'split' | 'other';
  children: BisectionNode[];
}

export interface ActiveBatch {
  number: number;
  entries: string[];
  baseCommit: string | null;
  startedAt: number | null;
  currentGate: string | null;
  gates: GateRun[];
  bisection: BisectionNode | null;
}

export interface QueueStatus {
  targetBranch: string;
  targetCommit: string | null;
  /** How many commits the folder asked about is behind the target. */
  behindTarget: number;
  paused: boolean;
  entries: QueueEntry[];
  batch: ActiveBatch | null;
  /** Entries held back by a rejected one. */
  blocked: { id: string; blockedBy: string }[];
}

/** Why an entry was rejected, short enough to hand to an agent: no colour codes, 2 KB at most besides the test's name. */
export interface FailureCard {
  entryId: string;
  name: string;
  reason: RejectReason;
  gate: string | null;
  exitCode: number | null;
  summary: string;
  /** The end of the check's output. */
  log: string;
  failedTest: string | null;
  commit: string | null;
  baseCommit: string | null;
  branch: string | null;
  logPath: string | null;
  session: string | null;
  owner: string | null;
  ownerExpiresAt: number | null;
  at: number | null;
}

export interface QueueEvent {
  at: number | null;
  kind: 'submitted' | 'landed' | 'rejected' | 'retried' | 'claimed' | 'cancelled' | 'other';
  entryId: string | null;
  batch: number | null;
  commit: string | null;
  durationSeconds: number | null;
  detail: string | null;
}

export interface SubmitRequest {
  /** The session that sends the commit, as its axiboard:// link, and who answers for it: the app gives both, never the agent. */
  session: string;
  owner: string;
  /** Entries that have to land first. */
  after?: string[];
  /** The rejected entry this commit fixes. */
  replaces?: string;
  priority?: 'low' | 'normal' | 'high' | 'urgent';
}

export interface Submission {
  id: string;
  name: string;
  commit: string | null;
  /** Other entries in flight that touch the same files. */
  overlaps: { entryId: string; files: string[] }[];
}

export interface ClaimRequest {
  owner: string;
  /** Left out: the oldest failure nobody has. */
  entryId?: string;
  session?: string;
  ttlSeconds?: number;
}

export interface Claim {
  entryId: string;
  expiresAt: number | null;
  card: FailureCard | null;
}

export interface SyncResult {
  targetBranch: string;
  targetCommit: string | null;
  headCommit: string | null;
  behindBefore: number;
}

export interface DrainRequest {
  /** Push a batch that waits for approval. */
  push?: boolean;
  timeoutMs?: number;
  /** Stops the drain and the checks it runs. */
  signal?: AbortSignal;
}

export interface DrainResult {
  batch: number | null;
  targetCommit: string | null;
  landed: string[];
  rejected: string[];
  gateRuns: number;
  paused: boolean;
  awaitingApproval: boolean;
}

/** `folder` is any folder of the repository; submit and sync act on the worktree it is in. Failures reject with QueueError. */
export interface QueueEngine {
  /** The files that change when something happens in the queue, from the repository's git folder; git-mq's when left out. */
  readonly watched?: readonly string[];
  status(folder: string): Promise<QueueStatus>;
  /** The worktree has to be clean and its commit not landed yet. It can send again before the queue has verified. */
  submit(folder: string, request: SubmitRequest): Promise<Submission>;
  /** Null when there is no failure to claim. */
  claim(folder: string, request: ClaimRequest): Promise<Claim | null>;
  cancel(folder: string, entryId: string): Promise<{ entry: QueueEntry; cancelledToo: string[] }>;
  retry(folder: string, entryId: string): Promise<QueueEntry>;
  /** Merges the target branch into the worktree; on a conflict the merge is left there to be solved and committed. */
  sync(folder: string): Promise<SyncResult>;
  pause(folder: string): Promise<{ paused: boolean }>;
  resume(folder: string): Promise<{ paused: boolean }>;
  /** Verifies and lands one batch. */
  drain(folder: string, request?: DrainRequest): Promise<DrainResult>;
  failures(folder: string, query?: { entryId?: string; all?: boolean }): Promise<FailureCard[]>;
  /** The last events of the queue, oldest first. */
  events(folder: string): Promise<QueueEvent[]>;
}

export type QueueErrorCode =
  | 'unsupported' | 'engine-missing' | 'not-a-repo' | 'not-configured' | 'invalid-config'
  | 'preflight-conflict' | 'conflict' | 'busy' | 'dirty' | 'not-found' | 'claimed' | 'refused'
  | 'timeout' | 'stopped' | 'failed';

/** Why an operation did not happen; `files` are the ones in conflict or not committed. */
export class QueueError extends Error {
  readonly code: QueueErrorCode;
  readonly files: string[];

  constructor(code: QueueErrorCode, message: string, files: string[] = []) {
    super(message);
    this.name = 'QueueError';
    this.code = code;
    this.files = files;
  }
}

/** Who a commit of the software factory is sent by. No session has this name: theirs are `name@squad`. */
export const FACTORY_SENDER = 'factory';

/** What the software factory is told of the queue a job lands through. */
export interface FactoryQueueState {
  /** The branch the queue was set up to land on. */
  target: string | null;
  strategy: 'merge' | 'cherry-pick';
  /** Why the queue stopped trying, or null while it goes on. */
  gaveUp: string | null;
}

/** The merge queue as the software factory uses it (factory/engine-queue.ts). */
export interface FactoryQueue {
  engine: Pick<QueueEngine, 'status' | 'submit' | 'cancel' | 'events' | 'failures'>;
  /** The queue of a project for the repository `folder` is in; null when the project has none on for it. */
  of: (projectId: string, folder: string) => Promise<FactoryQueueState | null>;
}

/** The systems one of the engines is tried on. */
const SYSTEMS = new Set(['darwin', 'linux', 'win32']);

/** Why this computer cannot run the merge queue, or null when it can. */
export function queueUnsupportedReason(platform: string = process.platform): string | null {
  return SYSTEMS.has(platform) ? null : 'The merge queue is not available on this system.';
}
