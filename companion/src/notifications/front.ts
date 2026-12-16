// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { AppState } from 'react-native';

// Whether the user is looking at the app: on a phone, it is on screen. On a
// computer a window can be in sight and not looked at: front.web.ts.

export const inFront = (): boolean => AppState.currentState === 'active';

/** Hears the app come to the front and leave it. Returns the unsubscribe. */
export function onFront(listener: (front: boolean) => void): () => void {
  const subscription = AppState.addEventListener('change', (state) => listener(state === 'active'));
  return () => subscription.remove();
}
