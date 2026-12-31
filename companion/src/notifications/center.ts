// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Href } from 'expo-router';

import { isAutomatic, type UserNotification } from '@axiboard/shared/notifications-model';
import { sentSummary } from '@axiboard/shared/send-model';
import type { SessionAlert } from '@axiboard/shared/remote/dto-files';

import { readAlert } from './model';

// The computer's notification center on the phone: which of its notifications
// become ones of the system here (the sessions' own do through their alerts,
// model.ts), and where a tap on one goes. Its rules and words are the
// desktop's (@axiboard/shared/notifications-model).

const PREFIX = 'notification:';

/** What an agent sent, or another device, has a system notification of its own, beside its session's. */
export const sentId = (id: number): string => `${PREFIX}${id}`;

export function sentOf(identifier: string): number | null {
  const id = identifier.startsWith(PREFIX) ? Number(identifier.slice(PREFIX.length)) : Number.NaN;
  return Number.isSafeInteger(id) ? id : null;
}

/** An alert here; one of what another device sent has all of it, to open with no computer to ask. */
export type CenterAlert = SessionAlert & { sent?: UserNotification; agent?: string };

/** A notification of the center as the computer announces it (session-alert). */
export function alertOf(item: UserNotification): CenterAlert {
  const { id, sessionId, title, body, session, lastAt, setup, agent } = item;
  const alert = { sessionId, kind: 'attention' as const, title, at: lastAt, notificationId: id, ...(setup ? { setup } : {}), ...(agent ? { agent } : {}) };
  return item.kind === 'sent' ? { ...alert, body: sentSummary(body, item.files ?? []), sent: item } : { ...alert, body: body || session };
}

/** What another device sent, as the computer tells it or a system notification carries it; null for anything else. */
export function readSent(value: unknown): UserNotification | null {
  if (!value || typeof value !== 'object') return null;
  const { kind, id, title, body, files } = value as Partial<UserNotification>;
  const whole = kind === 'sent' && typeof id === 'number' && typeof title === 'string' && typeof body === 'string' && (files === undefined || Array.isArray(files));
  return whole ? (value as UserNotification) : null;
}

/** The alert a system notification was shown for: a session's, or what another device sent. */
export function readShown(data: unknown): CenterAlert | null {
  const sent = readSent((data as { sent?: unknown } | null | undefined)?.sent);
  return sent ? alertOf(sent) : readAlert(data);
}

/**
 * After a reconnect: what agents and devices sent while the phone was away, oldest first,
 * and the last one there is. `seen` is the last one the phone knew of; null the
 * first time, when what is there already is no news.
 */
export function missedSent(unread: readonly UserNotification[], seen: number | null): { missed: CenterAlert[]; last: number } {
  const sent = unread.filter((item) => !isAutomatic(item.kind));
  const last = Math.max(seen ?? 0, ...unread.map((item) => item.id));
  const news = seen === null ? [] : sent.filter((item) => item.id > seen).sort((a, b) => a.id - b.id);
  return { missed: news.map(alertOf), last };
}

/** Where a tap goes: the change it asks to review while that waits, else the session. */
export function placeOf({ sessionId, diffId }: { sessionId: string; diffId?: string }, waiting: (diffId: string) => boolean): Href {
  return diffId && waiting(diffId) ? { pathname: '/ide-diff', params: { diffId } } : { pathname: '/session/[id]', params: { id: sessionId } };
}
