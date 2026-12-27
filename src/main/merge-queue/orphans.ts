// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who deals with a rejected commit: the session that sent it while it runs and has time, or the fixer put on it. When
// neither does, a fixer is offered.

import type { QueueEntry } from './engine';
import type { FixRecord } from './fix-records';
import { addressOf } from './session-place';
import type { SessionHost } from './session-place';

const LINK = 'axiboard://session/';

export interface Running {
  sessionId: string;
  folder: string;
}

export interface Sessions {
  members: SessionHost['squadMembers'];
  running: readonly Running[];
}

export const isRejected = (entry: QueueEntry): boolean => entry.state === 'rejected' && entry.reason !== 'cancelled';

/** The session a `name@squad` is now; null when it is not known. */
function memberOf({ members }: Sessions, owner: string | null): string | null {
  const address = addressOf(owner ?? '');
  return address ? (members(address.squadId).find((one) => one.squadName === address.name)?.sessionId ?? null) : null;
}

/** The session that sent an entry, by its squad or its link; null when no session did. */
export function senderOf(sessions: Sessions, { submittedBy, session }: QueueEntry): string | null {
  return memberOf(sessions, submittedBy) ?? (session?.startsWith(LINK) ? session.slice(LINK.length) : null);
}

const isRunning = (sessions: Sessions, id: string | null): boolean => sessions.running.some((one) => one.sessionId === id);

/** The fixer of an entry while it runs. */
export function fixerOf(sessions: Sessions, record: FixRecord | undefined): string | null {
  const id = memberOf(sessions, record?.owner ?? null);
  return isRunning(sessions, id) ? id : null;
}

/** The time to take a rejected entry up has passed: the queue neither retries it nor lets it be claimed back. */
export const isLapsed = ({ reason, ownerExpiresAt }: QueueEntry, now: number): boolean => reason === 'abandoned' || (ownerExpiresAt !== null && now > ownerExpiresAt);

/** Nobody is on a rejected entry: its fixer ended, or its sender is closed or did not take it in the time it had. */
export function isLeft(sessions: Sessions, entry: QueueEntry, record: FixRecord | undefined, now: number): boolean {
  if (!isRejected(entry) || fixerOf(sessions, record)) return false;
  if (record?.owner) return true;
  return isLapsed(entry, now) || !isRunning(sessions, senderOf(sessions, entry));
}
