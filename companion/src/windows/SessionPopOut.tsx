// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useContext } from 'react';

import { InWindow } from '@/windows/in-window';
import { useCanOpenWindows } from '@/windows/open';
import { openSessionWindow } from '@/windows/session-windows';

export const SESSION_WINDOW = 'Open in new window';

/** Opens a session in a window of its own, from its header as on the desktop; null where there are no windows, and in one already. */
export function useSessionPopOut(sessionId: string | undefined): (() => void) | null {
  const canOpen = useCanOpenWindows();
  const isInWindow = useContext(InWindow);
  return sessionId && canOpen && !isInWindow ? () => openSessionWindow(sessionId) : null;
}
