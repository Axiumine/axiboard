// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Escape that no view and no field takes goes back: to the place before, else to the side bar.
import { EmbeddedTerminalRenderable, type KeyEvent } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useEffect, useRef } from 'react';

/** Calls `run` for a key that `takes` answers true for, when no terminal and no handler used it. */
export function useUntakenKey(takes: (event: KeyEvent) => boolean, run: () => void): void {
  const renderer = useRenderer();
  const latest = useRef({ takes, run });
  latest.current = { takes, run };
  useEffect(() => {
    const heard = (event: KeyEvent): void => {
      if (!latest.current.takes(event)) return;
      if (renderer.currentFocusedRenderable instanceof EmbeddedTerminalRenderable) return;
      // Once every handler of this key has had it: one that used it said so.
      queueMicrotask(() => {
        if (!event.defaultPrevented) latest.current.run();
      });
    };
    renderer.keyInput.on('keypress', heard);
    return () => {
      renderer.keyInput.off('keypress', heard);
    };
  }, [renderer]);
}

/** `back` while the main area has the keyboard and nothing above it: a terminal gets its escape, and keeps it. */
export function useEscapeBack(enabled: boolean, back: () => void): void {
  useUntakenKey((event) => event.name === 'escape' && enabled, back);
}
