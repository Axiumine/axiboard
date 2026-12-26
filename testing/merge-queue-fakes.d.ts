// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the merge queue's tests put in the place of the engine and of the app (testing/merge-queue-sessions.js,
// testing/merge-queue-fixers.js): declarations only.
import type { FailureCard, QueueEngine, QueueEntry, QueueEvent, RejectReason, Submission } from '../src/main/merge-queue/engine';
import type { FixerHost } from '../src/main/merge-queue/fixers';
import type { SessionHost } from '../src/main/merge-queue/session-place';
import type { SentNotification } from '../src/main/notification-center-types';

/** An engine that keeps its entries in memory; a test reads and changes what it holds. */
export interface FakeEngine extends QueueEngine {
  entries: QueueEntry[];
  history: QueueEvent[];
  cards: Map<string, FailureCard>;
  paused: boolean;
  /** The error an operation ends with, by its name. */
  refusals: Record<string, Error | undefined>;
  /** What was asked of it: the operation, then its arguments. */
  asked: unknown[][];
  clock: number;
  overlaps?: Submission['overlaps'];
  unclaimable?: boolean;
  refuse(name: string): void;
  event(kind: QueueEvent['kind'], entryId: string, more?: Partial<QueueEvent>): QueueEvent;
  find(id: string): QueueEntry | undefined;
  settle(id: string, state: QueueEntry['state'], more?: Partial<QueueEntry>): QueueEvent;
  reject(id: string, reason?: RejectReason, card?: Partial<FailureCard>): QueueEvent;
}

type Link = Parameters<SessionHost['setSessionLaunch']>[1];

export interface FakeHost extends SessionHost {
  live: Map<string, { folder: string; projectId: string }>;
  rows: Map<string, Link & { sessionId: string }>;
  messages: Parameters<SessionHost['post']>[0][];
  woken: [string, string][];
  noTools: Set<string>;
  postFails?: string;
  open(id: string, folder: string, projectId?: string): void;
}

type Launch = FixerHost['launcher']['launch'];

export interface FakeSessions extends FixerHost {
  /** The folder of each session that runs. */
  open: Map<string, string>;
  settings: ReturnType<FixerHost['settingsFor']>;
  disabled: Set<string>;
  runtimes: Map<string, string>;
  launched: { sessionId: string; request: Parameters<Launch>[0]; extra: Parameters<Launch>[1] }[];
  made: Record<string, unknown>[];
  carried: [string, string][];
  notices: (SentNotification & { sessionId: string })[];
  failLaunch: string | null;
  notifyError?: string;
}
