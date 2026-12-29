// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { waitingCount } from '@axiboard/shared/merge-queue-text';
import type { MergeQueueStateDto, QueueItem } from '@axiboard/shared/remote/dto-merge-queue';

import { projectSessions, type Project } from '@/projects/model';
import { cleanDisplayName } from '@/sessions/model';

// The merge queue of a project as the Queue tab lays it out; its words are the desktop's (@axiboard/shared/merge-queue-text)
// and its groups @axiboard/shared/merge-queue-model, shared with the terminal interface.
export * from '@axiboard/shared/merge-queue-model';

/** The session by its title in the project, else by its name in its squad. */
export function senderName(item: QueueItem, project: Project): string {
  const session = item.sessionId ? projectSessions(project).find((one) => one.sessionId === item.sessionId) : undefined;
  return cleanDisplayName(session?.name || session?.aiTitle || session?.summary) || item.sender || 'a session';
}

/** The number after the tab's label: what waits for the user; nothing when nothing does. */
export function queueMeta(state: MergeQueueStateDto | undefined): string | undefined {
  const waiting = state ? waitingCount(state) : 0;
  return waiting ? String(waiting) : undefined;
}
