// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { DICTATION_MS } from '@axiboard/shared/dictation';

// Whether the screen is locked, on Linux: Electron does not say it there, so it
// is asked. Only while a microphone may be open, which is as long as a
// dictation lasts, and then until the screen is unlocked.

const EVERY_MS = 5_000;

/** Gives back what to call as a page opens the microphone. */
export function watchLock({ isLocked, onChange }: { isLocked: () => Promise<boolean>; onChange: (isLocked: boolean) => void }): () => void {
  let mayBeOpenUntil = 0;
  let wasLocked = false;
  let next: NodeJS.Timeout | undefined;
  const ask = async (): Promise<void> => {
    const now = await isLocked();
    if (now !== wasLocked) onChange(now);
    wasLocked = now;
    next = now || Date.now() < mayBeOpenUntil ? setTimeout(() => void ask(), EVERY_MS) : undefined;
  };
  return () => {
    mayBeOpenUntil = Date.now() + DICTATION_MS;
    next ??= setTimeout(() => void ask(), EVERY_MS);
  };
}
