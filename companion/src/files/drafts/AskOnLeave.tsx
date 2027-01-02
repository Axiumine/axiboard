// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { usePreventRemove } from 'expo-router';

/** Holds the screen while `isHeld`, until `leave` says it can go. */
export function AskOnLeave({ isHeld, leave }: { isHeld: boolean; leave: () => Promise<boolean> }) {
  usePreventRemove(isHeld, ({ repeat }) => {
    void leave().then((isLeft) => (isLeft ? repeat() : undefined));
  });
  return null;
}
