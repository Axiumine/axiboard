// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Escape that no view and no field takes goes back: to the place before, else to the side bar.
import { EmbeddedTerminalRenderable, type KeyEvent } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useEffect, useRef } from 'react';

/** `back` while the main area has the keyboard and nothing above it: a terminal gets its escape, and keeps it. */
export function useEscapeBack(enabled: boolean, back: () => void): void {
  const renderer = useRenderer();
  const latest = useRef({ enabled, back });
  latest.current = { enabled, back };
  useEffect(() => {
    const heard = (event: KeyEvent): void => {
      if (event.name !== 'escape' || !latest.current.enabled) return;
      if (renderer.currentFocusedRenderable instanceof EmbeddedTerminalRenderable) return;
      // Once every handler of this key has had it: one that used it said so.
      queueMicrotask(() => {
        if (!event.defaultPrevented) latest.current.back();
      });
    };
    renderer.keyInput.on('keypress', heard);
    return () => {
      renderer.keyInput.off('keypress', heard);
    };
  }, [renderer]);
}
