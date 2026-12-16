// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Href } from 'expo-router';

import { isAutomatic, type UserNotification } from '@axiboard/shared/notifications-model';
import type { SessionAlert } from '@axiboard/shared/remote/dto-files';

// The computer's notification center on the phone: which of its notifications
// become ones of the system here (the sessions' own do through their alerts,
// model.ts), and where a tap on one goes. Its rules and words are the
// desktop's (@axiboard/shared/notifications-model).

const PREFIX = 'notification:';

/** What an agent sent has a system notification of its own, beside its session's. */
export const sentId = (id: number): string => `${PREFIX}${id}`;

export function sentOf(identifier: string): number | null {
  const id = identifier.startsWith(PREFIX) ? Number(identifier.slice(PREFIX.length)) : Number.NaN;
  return Number.isSafeInteger(id) ? id : null;
}

/** A notification of the center as the computer announces it (session-alert). */
export function alertOf({ id, sessionId, title, body, session, lastAt }: UserNotification): SessionAlert {
  return { sessionId, kind: 'attention', title, body: body || session, at: lastAt, notificationId: id };
}

/**
 * After a reconnect: what agents sent while the phone was away, oldest first,
 * and the last one there is. `seen` is the last one the phone knew of; null the
 * first time, when what is there already is no news.
 */
export function missedSent(unread: readonly UserNotification[], seen: number | null): { missed: SessionAlert[]; last: number } {
  const sent = unread.filter((item) => !isAutomatic(item.kind));
  const last = Math.max(seen ?? 0, ...unread.map((item) => item.id));
  const news = seen === null ? [] : sent.filter((item) => item.id > seen).sort((a, b) => a.id - b.id);
  return { missed: news.map(alertOf), last };
}

/** Where a tap goes: the change it asks to review while that waits, else the session. */
export function placeOf({ sessionId, diffId }: { sessionId: string; diffId?: string }, waiting: (diffId: string) => boolean): Href {
  return diffId && waiting(diffId) ? { pathname: '/ide-diff', params: { diffId } } : { pathname: '/session/[id]', params: { id: sessionId } };
}
