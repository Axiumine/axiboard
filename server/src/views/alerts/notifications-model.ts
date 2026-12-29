// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification centre as rows and keys. Its rules are the shared ones (@axiboard/shared/notifications-model).
import { aboutText, countText, kindLabel, type NotificationAction, type UserNotification } from '@axiboard/shared/notifications-model';
import { relativeTime } from '@axiboard/shared/session-rows';
import type { ViewTarget } from '../../ui/contract';
import type { ListRow } from '../../ui/kit';

/** The key of each move, for one notification; with shift, for the whole box. */
const KEYS: Readonly<Record<NotificationAction['to'], string>> = { read: 'm', unread: 'u', archived: 'a', deleted: 'x' };

export const keyOfAction = (action: NotificationAction, all: boolean): string => (all ? `shift+${KEYS[action.to]}` : KEYS[action.to]);

export function notificationRow(item: UserNotification, now = Date.now()): ListRow {
  const count = countText(item.count);
  const about = [aboutText(item), relativeTime(new Date(item.lastAt).toISOString(), now), count && `×${count}`].filter(Boolean).join(' · ');
  return { title: item.title, detail: about, mark: item.kind === 'attention' ? '!' : item.kind === 'finished' ? '✓' : '•', tone: item.kind === 'attention' ? 'warning' : item.box === 'unread' ? 'accent' : 'muted' };
}

/** What the selected one says, under the list. */
export function notificationText(item: UserNotification): string {
  const files = (item.files ?? []).map((file) => `${file.name}${file.gone ? ' (gone)' : ''}`);
  return [kindLabel(item.kind), item.body, files.length ? `Files: ${files.join(', ')}` : ''].filter(Boolean).join('\n');
}

/** Where Enter goes; null for one that is about no place (a text another device sent). */
export function notificationPlace({ sessionId, diffId, setup }: UserNotification): { view: string; target: ViewTarget } | null {
  if (diffId) return { view: 'alerts.changes', target: { focusOn: { diffId } } };
  if (setup) return { view: 'alerts.setup', target: { projectId: setup } };
  return sessionId ? { view: 'terminal.live', target: { sessionId } } : null;
}
