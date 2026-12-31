// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect } from 'react';

import { ON_COMPUTER } from '@/shell/words';
import { onDesktopEvent, useConnection } from '@/store/connection';
import type { TileLayout } from '@axiboard/shared/tile-layout-types';
import { rekeyPanes, splitScope, useLayout } from './store';

/** The split that holds a session, on a computer; `window` is the session whose own window this is. */
export function useSplit(sessionId: string, window?: string): { scope: string; layout: TileLayout | null } {
  const computer = useConnection((s) => s.desktop?.deviceId);
  // The computer is passed, not read inside: a render remembers what a call gave for the same arguments.
  const scope = splitScope(window, computer);
  const saved = useLayout(scope, sessionId);
  const layout = ON_COMPUTER ? saved : null;

  // A fork, or a Codex session that got its real id, keeps its pane.
  useEffect(() => {
    if (!ON_COMPUTER) return;
    return onDesktopEvent((event, args) => {
      if (event === 'session-detected' || event === 'session-forked') rekeyPanes(args[0], args[1]);
    });
  }, []);
  return { scope, layout };
}
