// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which dialog of the notification center is open: Send, or something another
// device sent. They are drawn beside the bubble (NotificationDialogs.tsx), not
// in it: a press outside closes the bubble, and would take what was written.
import type { UserNotification } from '../../../../shared/src/notifications-model';
import { ObservableValue } from '../../state/observable';

type CenterDialog = { kind: 'send' } | { kind: 'sent'; item: UserNotification };

export const centerDialog = new ObservableValue<CenterDialog | null>(null);

export function openSend(): void {
  centerDialog.set({ kind: 'send' });
}

export function openSent(item: UserNotification): void {
  centerDialog.set({ kind: 'sent', item });
}
