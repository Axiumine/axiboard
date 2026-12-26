// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect } from 'react';

import { usePalette } from './store';

/** The desktop's keys, on a computer: Cmd+Shift+P on a Mac, Ctrl+Shift+P elsewhere. Heard before the terminal and the fields. */
export function usePaletteKey(): void {
  useEffect(() => {
    const mac = /Mac/.test(navigator.platform);
    const onKey = (event: KeyboardEvent) => {
      const main = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
      if (!main || !event.shiftKey || event.altKey || event.code !== 'KeyP') return;
      event.preventDefault();
      event.stopPropagation();
      usePalette.setState((s) => ({ open: !s.open }));
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}
