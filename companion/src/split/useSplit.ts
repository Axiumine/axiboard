// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useMemo } from 'react';

import { ON_COMPUTER } from '@/shell/words';
import { onDesktopEvent, useConnection } from '@/store/connection';
import type { TileLayout } from '@axiboard/shared/tile-layout-types';
import { layoutOf, rekeyPanes, splitScope, useSplitState } from './store';

/** The split that holds a session, on a computer; `window` is the session whose own window this is. */
export function useSplit(sessionId: string, window?: string): { scope: string; layout: TileLayout | null } {
  const version = useSplitState((s) => s.version);
  const computer = useConnection((s) => s.desktop?.deviceId);
  const scope = useMemo(() => splitScope(window), [window, computer]); // eslint-disable-line react-hooks/exhaustive-deps -- the scope names the computer in use
  const layout = useMemo(() => (ON_COMPUTER ? layoutOf(scope, sessionId) : null), [scope, sessionId, version]); // eslint-disable-line react-hooks/exhaustive-deps -- `version` counts the store's changes

  // A fork, or a Codex session that got its real id, keeps its pane.
  useEffect(() => {
    if (!ON_COMPUTER) return;
    return onDesktopEvent((event, args) => {
      if (event === 'session-detected' || event === 'session-forked') rekeyPanes(args[0], args[1]);
    });
  }, []);
  return { scope, layout };
}
