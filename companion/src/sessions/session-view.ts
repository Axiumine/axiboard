// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback } from 'react';

import { hasSidebar, useTwoPanes } from '@/layout/hinge';
import { projectOfSession } from '@/projects/open-session';
import type { SessionView } from '@/projects/tabs';
import { useProjectUiStore } from '@/projects/ui-store';
import { sessionState } from '@/sessions/model';
import { ON_COMPUTER } from '@/shell/words';
import { useConnection } from '@/store/connection';

/**
 * Chat or terminal for a session being opened, and the function that keeps the
 * user's choice for its project. What was asked for wins, then the project's
 * last choice; without one a running session opens on its terminal on a
 * computer and on DeX, as on the desktop, and on its chat on a phone.
 */
export function useOpeningView(sessionId: string, asked: SessionView | undefined, inProject?: string) {
  const projectId = inProject ?? projectOfSession(sessionId);
  const remembered = useProjectUiStore((s) => (projectId ? s.byProject[projectId]?.sessionView : undefined));
  const running = useConnection((s) => sessionState(s.live[sessionId]) !== 'idle');
  const twoPanes = useTwoPanes();
  const desktopLike = ON_COMPUTER || (twoPanes && hasSidebar());
  const opening: SessionView = asked ?? remembered ?? (desktopLike && running ? 'terminal' : 'chat');
  const remember = useCallback(
    (view: SessionView) => {
      if (projectId) useProjectUiStore.getState().patch(projectId, { sessionView: view });
    },
    [projectId],
  );
  return { opening, remember };
}
