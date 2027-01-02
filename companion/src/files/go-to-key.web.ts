// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useRef } from 'react';

import { useShown } from '@/layout/shown';

/** Cmd+P on a Mac, Ctrl+P elsewhere, while the files of a project are on screen: heard before the fields, as on the desktop. */
export function useGoToFileKey(open: () => void): void {
  const isShown = useShown();
  const now = useRef(open);
  useEffect(() => {
    now.current = open;
  });
  useEffect(() => {
    if (!isShown) return;
    const mac = /Mac/.test(navigator.platform);
    const onKey = (event: KeyboardEvent) => {
      const main = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
      if (!main || event.shiftKey || event.altKey || event.code !== 'KeyP') return;
      event.preventDefault();
      event.stopPropagation();
      now.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isShown]);
}
