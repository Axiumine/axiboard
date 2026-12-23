// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { waitingCount } from '@axiboard/shared/merge-queue-text';
import type { MergeQueueStateDto, QueueFailure, QueueItem, QueueItemState } from '@axiboard/shared/remote/dto-merge-queue';

import { projectSessions, type Project } from '@/projects/model';
import { cleanDisplayName, relativeTime } from '@/sessions/model';

// The merge queue of a project as the Queue tab lays it out; its words are the desktop's (@axiboard/shared/merge-queue-text).

export type RejectedItem = QueueItem & { failure: QueueFailure };

type QueueGroups = { rejected: RejectedItem[]; verifying: QueueItem[]; queued: QueueItem[]; landed: QueueItem[] };

const inState = (items: readonly QueueItem[], wanted: QueueItemState): QueueItem[] => items.filter((item) => item.state === wanted);

/** The entries by where they are, as the desktop's tab lists them: the last landed first. */
export function queueGroups(items: readonly QueueItem[]): QueueGroups {
  return {
    rejected: items.flatMap((item) => (item.state === 'rejected' && item.failure ? [{ ...item, failure: item.failure }] : [])),
    verifying: inState(items, 'verifying'),
    queued: inState(items, 'queued'),
    landed: inState(items, 'landed').reverse(),
  };
}

/** The session by its title in the project, else by its name in its squad. */
export function senderName(item: QueueItem, project: Project): string {
  const session = item.sessionId ? projectSessions(project).find((one) => one.sessionId === item.sessionId) : undefined;
  return cleanDisplayName(session?.name || session?.aiTitle || session?.summary) || item.sender || 'a session';
}

/** Since when an entry is in its state: "3m ago"; '' when the queue does not say. */
export const sinceText = ({ since }: QueueItem, now: number): string => (since === null ? '' : relativeTime(new Date(since).toISOString(), now));

/** The number after the tab's label: what waits for the user; nothing when nothing does. */
export function queueMeta(state: MergeQueueStateDto | undefined): string | undefined {
  const waiting = state ? waitingCount(state) : 0;
  return waiting ? String(waiting) : undefined;
}
