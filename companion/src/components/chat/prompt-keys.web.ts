// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect } from 'react';

/** The desktop's keys: Cmd+Shift+Comma and Period on a Mac, Ctrl+Shift elsewhere. A chat out of sight takes none. */
export function usePromptKeys(step: (direction: -1 | 1) => void): void {
  useEffect(() => {
    const mac = /Mac/.test(navigator.platform);
    const onKey = (event: KeyboardEvent) => {
      const main = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
      if (!main || !event.shiftKey || event.altKey || (event.code !== 'Comma' && event.code !== 'Period')) return;
      event.preventDefault();
      event.stopPropagation();
      step(event.code === 'Comma' ? -1 : 1);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [step]);
}
