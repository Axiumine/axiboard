// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { UserNotification } from '@axiboard/shared/notifications-model';

export function demoNotifications(now: number): UserNotification[] {
  const note = (id: number, minutes: number, rest: Pick<UserNotification, 'kind' | 'sessionId' | 'title' | 'body' | 'session' | 'project' | 'box'>): UserNotification => ({
    id,
    count: 1,
    createdAt: now - minutes * 60_000,
    lastAt: now - minutes * 60_000,
    ...rest,
  });
  return [
    note(3, 9, { kind: 'attention', sessionId: 'demo-date-crash', title: 'Fix date picker crash', body: 'Which date should "one year ago" show for 29 February?', session: 'Fix date picker crash', project: 'Trail Notes', box: 'unread' }),
    note(2, 34, { kind: 'finished', sessionId: 'demo-order-form', title: 'Online order form', body: 'The order form is ready.', session: 'Online order form', project: 'Bakery Website', box: 'unread' }),
    note(1, 26 * 60, { kind: 'agent', sessionId: 'demo-release-notes', title: 'Release notes are ready', body: 'Version 2.1: two changes listed.', session: 'Write release notes', project: 'Trail Notes', box: 'read' }),
  ];
}
