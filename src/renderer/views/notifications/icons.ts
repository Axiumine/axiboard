// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification center's drawings: the bell that opens it, and one for each
// kind of notification, in a 24 × 24 box. A number may take their lower part
// (ui/Figure.tsx), so what tells them apart is in the upper one.
import type { NotificationKind } from '../../../../shared/src/notifications-model';

const draw =
  (paths: string) =>
  (size: number): string =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

export const bellIcon = draw('<path d="M6 16V10a6 6 0 0 1 12 0v6l2 2H4z"/><path d="M12 4V2"/><path d="M10 21h4"/>');

const KIND_ICONS: Readonly<Record<NotificationKind, (size: number) => string>> = {
  // A question that waits.
  attention: draw('<circle cx="12" cy="12" r="10"/><path d="M12 6v6"/><path d="M12 16.5v.01"/>'),
  finished: draw('<circle cx="12" cy="12" r="10"/><path d="m8 11 3 3 5-6"/>'),
  agent: bellIcon,
  message: draw('<path d="M3 4h18v13H10l-5 4v-4H3z"/><path d="M7 9h10"/>'),
  sent: draw('<path d="M21 3 3 10l7 3 3 7z"/><path d="m21 3-11 10"/>'),
};

export function kindIcon(kind: NotificationKind, size: number): string {
  return KIND_ICONS[kind](size);
}
