// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { BOXES, actionsFor, type NotificationAction, type NotificationBox } from '@axiboard/shared/notifications-model';

/** To the left, or to the right. */
export type Side = -1 | 1;

/**
 * Where a swipe takes a notification: to the box whose tab is beside its own, on the side the finger goes. Null where there
 * is none, or its box has no button for it: a swipe never deletes.
 */
export function swipeAction(box: NotificationBox, side: Side): NotificationAction | null {
  const beside = BOXES[BOXES.findIndex(({ key }) => key === box) + side]?.key;
  return actionsFor(box).one.find(({ to }) => to === beside) ?? null;
}
