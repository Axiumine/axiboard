// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// For the buttons of one call to main: off while it is on its way, so a second click does not send it again.
import { useRef, useState } from 'react';

export function useOneAtATime(): [boolean, (call: () => Promise<unknown>) => Promise<void>] {
  // The ref holds at once; the state only draws the buttons off.
  const isRunning = useRef(false);
  const [isBusy, setBusy] = useState(false);
  const run = async (call: () => Promise<unknown>): Promise<void> => {
    if (isRunning.current) return;
    isRunning.current = true;
    setBusy(true);
    try {
      await call();
    } finally {
      isRunning.current = false;
      setBusy(false);
    }
  };
  return [isBusy, run];
}
