// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useState } from 'react';

import { hasSessionsTab, sessionsModeFor, type ProjectTab, type SessionsMode, type SessionView } from '@/projects/tabs';
import { useProjectUi } from '@/projects/ui-store';
import { useLeaveTab, type ProjectNav } from './useProjectTab';

/** Where a page of a project starts: on a tab and, in Sessions, on a session. */
export type HeldStart = { tab: ProjectTab; session?: string; view?: SessionView };

/**
 * The tab and the session of a project's page that has no address: the panel beside the session map, and a window of its own.
 * It starts where it was asked and keeps its place to itself. The project's own screen can be there at the same time (under the
 * map, in the main window), and each remembering its tab for the other would never end.
 */
export function useHeldTab(projectId: string, hasAny: boolean, start: HeldStart): ProjectNav {
  const [held, setHeld] = useState<HeldStart & { mode?: SessionsMode }>({ ...start, ...(start.session ? { mode: 'session' } : {}) });
  const [remembered] = useProjectUi(projectId, (ui) => ui.session ?? null);
  const [chosenMode] = useProjectUi(projectId, (ui) => ui.sessionsMode);
  const sessionId = held.session ?? remembered;
  const mode = held.mode ?? chosenMode;
  const hasSessions = hasSessionsTab({ sessionId, running: hasAny, mode });
  // A Sessions tab with nothing to show is Overview.
  const tab = held.tab === 'session' && !hasSessions ? 'overview' : held.tab;
  const change = useCallback((next: Partial<typeof held>) => setHeld((now) => ({ ...now, ...next })), []);
  const leaveTab = useLeaveTab(projectId, tab);
  const selectTab = useCallback(
    (next: ProjectTab) => {
      if (next === 'overview') change({ tab: next });
      else leaveTab(() => change({ tab: next }));
    },
    [change, leaveTab],
  );
  const openSession = useCallback((id: string, view?: SessionView) => leaveTab(() => change({ tab: 'session', session: id, view, mode: 'session' })), [change, leaveTab]);
  const showMode = useCallback((next: SessionsMode) => change({ mode: next }), [change]);
  const chooseView = useCallback(() => change({ view: undefined }), [change]);
  return { tab, sessionId, view: held.view, selectTab, openSession, hasSessions, mode: sessionsModeFor(sessionId, mode), showMode, chooseView };
}
