// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which events of a queue have not been given yet. The position is a time and what was given around it, not a place
// in the file: a file that was cut or written anew is read again without giving anything twice.

import type { QueueEvent } from './engine';
import type { Cursor } from './settings';

/** The newest of the positions the projects of a repository saved; null when none did. */
export function newest(cursors: (Cursor | null)[]): Cursor | null {
  return cursors.reduce((best, cursor) => (cursor && (!best || cursor.at > best.at) ? cursor : best), null);
}

/**
 * Several programs write the file, so a line can come after one with a later time: this far behind the newest, what
 * was given is remembered one by one.
 */
const LATE_MS = 60_000;

/** The time of an event, out of the key it is remembered by. */
const timeOfKey = (key: string): number => Number((JSON.parse(key) as QueueEvent).at);

/** The events that are new, and the position after them. Without a position everything there is counts as given. */
export function newEvents(events: QueueEvent[], cursor: Cursor | null): { fresh: QueueEvent[]; cursor: Cursor } {
  const from = cursor ?? { at: 0, seen: [] };
  const given = new Set(from.seen);
  const timed = events.filter((event) => event.at !== null).map((event) => ({ event, at: Number(event.at), key: JSON.stringify(event) }));
  const fresh = timed.filter(({ at, key }) => at >= from.at - LATE_MS && !given.has(key));
  const at = fresh.reduce((latest, row) => Math.max(latest, row.at), from.at);
  const seen = [...from.seen, ...fresh.map((row) => row.key)].filter((key) => timeOfKey(key) >= at - LATE_MS);
  return { fresh: cursor ? fresh.map((row) => row.event) : [], cursor: { at, seen } };
}
