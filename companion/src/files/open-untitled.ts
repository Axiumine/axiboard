// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';

import { openWindow, useCanOpenWindows } from '@/windows/open';
import { newUntitledHref } from './untitled';

/** Opens a new file with no name: in a window of its own, as on the desktop, where there are windows. */
export function useNewUntitled(): () => void {
  const canOpen = useCanOpenWindows();
  return () => {
    const href = newUntitledHref() as { params: Record<string, string> };
    if (!canOpen || !openWindow({ kind: 'untitled', params: href.params })) router.push(href as never);
  };
}
