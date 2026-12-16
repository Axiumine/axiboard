// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { HeaderButton } from '@/components/HeaderButton';
import { useCenterDialogs } from '@/notifications/dialogs';
import { useCapability } from '@/store/connection';

import { SendSheet } from './SendSheet';
import { SentSheet } from './SentSheet';

/** The dialogs of the notification center, over whatever screen is open: once in the app, and once in its window of its own. */
export function NotificationDialogs() {
  const shown = useCenterDialogs((s) => s.shown);
  if (!shown) return null;
  return shown.kind === 'send' ? <SendSheet problem={shown.problem} /> : <SentSheet item={shown.item} />;
}

/** Whether the computer in use knows Send: an older one does not. */
export const useCanSend = (): boolean => useCapability('send-notification');

/** The button of a header that opens Send; nothing with a computer from before it. */
export function SendHeaderButton() {
  const openSend = useCenterDialogs((s) => s.openSend);
  return useCanSend() ? <HeaderButton variant="primary" icon="paper-plane-outline" label="Send" accessibilityLabel="Send a text or files to your devices" onPress={() => openSend()} /> : null;
}
