// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sources-queue.ts — what the source of the project's merge queue answers.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { MergeQueueStateDto } from '../remote/dto-merge-queue';

/** The queue as the Queue tab has it, with the name of the repository's folder in the place of its path. */
type QueueSource = MergeQueueStateDto & {
  /** The titles of the sessions that sent its commits, by their id; one that has none is not there. */
  titles: Readonly<Record<string, string>>;
};

export type { QueueSource };
