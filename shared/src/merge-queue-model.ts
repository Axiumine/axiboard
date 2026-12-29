// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue of a project as the Queue tab lays it out, on the phone and on the terminal; its words are in
// merge-queue-text.ts. Pure.
import type { QueueFailure, QueueItem, QueueItemState } from './remote/dto-merge-queue';
import { relativeTime } from './session-rows';

type RejectedItem = QueueItem & { failure: QueueFailure };

type QueueGroups = { rejected: RejectedItem[]; verifying: QueueItem[]; queued: QueueItem[]; landed: QueueItem[] };

const inState = (items: readonly QueueItem[], wanted: QueueItemState): QueueItem[] => items.filter((item) => item.state === wanted);

/** The entries by where they are, as the desktop's tab lists them: the last landed first. */
function queueGroups(items: readonly QueueItem[]): QueueGroups {
  return {
    rejected: items.flatMap((item) => (item.state === 'rejected' && item.failure ? [{ ...item, failure: item.failure }] : [])),
    verifying: inState(items, 'verifying'),
    queued: inState(items, 'queued'),
    landed: inState(items, 'landed').reverse(),
  };
}

/** Since when an entry is in its state: "3m ago"; '' when the queue does not say. */
const sinceText = ({ since }: QueueItem, now: number): string => (since === null ? '' : relativeTime(new Date(since).toISOString(), now));

export { queueGroups, sinceText, type RejectedItem };
