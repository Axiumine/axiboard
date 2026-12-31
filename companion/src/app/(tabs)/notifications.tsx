// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { UnderHeader } from '@/components/page/ComputerLine';
import { NotificationCenter } from '@/components/notifications/NotificationCenter';

/**
 * The Notifications tab: the computer's notification center, the same list the
 * bell of the desktop's sidebar opens. What is read, archived or deleted here
 * is there too.
 */
export default function NotificationsScreen() {
  return (
    <UnderHeader>
      <NotificationCenter />
    </UnderHeader>
  );
}
