// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { inFront, onFront } from '@/notifications/front';

// The microphone opens only in front of the user. The system's own question
// takes the app out of the front, and the answer may come before it is back.

const BACK_MS = 1500;

export const NOT_IN_FRONT = 'The app was no longer in front, so the microphone was not opened. Tap it again.';

/** Whether the app is in front, now or in a moment. */
export function backInFront(): Promise<boolean> {
  if (inFront()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const end = (isBack: boolean) => {
      clearTimeout(limit);
      stop();
      resolve(isBack);
    };
    const limit = setTimeout(() => end(false), BACK_MS);
    const stop = onFront((front) => {
      if (front) end(true);
    });
  });
}
