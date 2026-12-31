// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useRef } from 'react';

import type { TileSide } from '@axiboard/shared/tile-layout-types';
import { sideOfKey } from './arrows';

/**
 * The desktop's keys: Cmd+Alt+Arrows on a Mac, Ctrl+Alt+Arrows elsewhere. Those pressed in a terminal are sent by its page
 * (TerminalView's onPaneKey); these are the ones pressed anywhere else.
 */
export function usePaneKeys(move: ((side: TileSide) => void) | null): void {
  const latest = useRef(move);
  useEffect(() => {
    latest.current = move;
  });
  useEffect(() => {
    const mac = /Mac/.test(navigator.platform);
    const onKey = (event: KeyboardEvent) => {
      const main = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
      const side = sideOfKey(event.key);
      if (!main || !event.altKey || event.shiftKey || !side || !latest.current) return;
      event.preventDefault();
      event.stopPropagation();
      latest.current(side);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}
