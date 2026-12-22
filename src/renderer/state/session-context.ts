// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tokens in the context of each open session, as main says them
// (context-usage.ts): app/shell/ipc.ts writes them here and each bar reads its
// own, so a new value draws that bar again and nothing else.
import { useSyncExternalStore } from 'react';
import type { ContextUsage } from '../../../shared/src/remote/dto';
import { ObservableMap } from './observable';

const known = new ObservableMap<string, ContextUsage>();
/** The id each re-keyed session has now, for a bar drawn once under an earlier one. */
const moved = new Map<string, string>();

function currentId(sessionId: string): string {
  let id = sessionId;
  for (let next = moved.get(id); next !== undefined; next = moved.get(id)) id = next;
  return id;
}

/** `null`: not known any more (switched off, compacted, ended). */
export function setSessionContext(sessionId: string, context: ContextUsage | null): void {
  if (!context) {
    known.delete(sessionId);
    return;
  }
  // An old id that has a value of its own again (the transcript a fork left, resumed) is its own session.
  moved.delete(sessionId);
  known.set(sessionId, context);
}

/** What a snapshot says (get-session-states), unless an event already said something newer. */
export function seedSessionContext(sessionId: string, context: ContextUsage): void {
  if (!known.has(sessionId)) setSessionContext(sessionId, context);
}

/** A fork or a detection: main says nothing when the value is the same under the new id. */
export function rekeySessionContext(oldId: string, newId: string): void {
  moved.delete(newId);
  moved.set(oldId, newId);
  const context = known.get(oldId);
  if (!context) {
    known.touch(); // a bar that follows may have a value under the new id already
    return;
  }
  known.delete(oldId);
  known.set(newId, context);
}

/**
 * The context of a session, drawn again when it changes. `follow`: for a bar
 * drawn once, which keeps reading the session under the ids it takes later.
 */
export function useSessionContext(sessionId: string, follow = false): ContextUsage | undefined {
  const read = (): ContextUsage | undefined => known.get(follow ? currentId(sessionId) : sessionId);
  return useSyncExternalStore((listener) => known.subscribe(listener), read, read);
}
