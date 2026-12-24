// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How many commits landed today, by this computer's day. It counts the entries the queue was last read with, which are
// more than the ones the Queue tab lists: nothing is asked of the queue for it.
import type { LandedToday } from '../../../shared/src/remote/dto-merge-queue';
import { dayAfter, startOfDay } from '../../common/schedule-calendar';
import type { QueueEntry } from './engine';

/** `kept`: how many entries that are over the engine remembers, for one that forgets the oldest. */
export function landedToday(entries: readonly QueueEntry[], now: number, kept = Infinity): LandedToday {
  const from = startOfDay(now);
  const landed = entries.filter(({ state }) => state === 'landed');
  const count = landed.filter(({ finishedAt }) => finishedAt !== null && finishedAt >= from).length;
  // One of an earlier day that is still remembered says that all of today's are too.
  const mayHaveMore = count === landed.length && entries.length >= kept;
  return { count, ...(mayHaveMore && { isLeast: true }), until: dayAfter(from) };
}
