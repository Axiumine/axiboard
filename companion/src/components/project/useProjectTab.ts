// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams, useNavigation } from 'expo-router';
import type { NavigationProp } from 'expo-router/react-navigation';
import { useCallback, useEffect } from 'react';

import { afterOverview } from '@/overview/edit/leave';
import { useListUi } from '@/projects/list-ui';
import { hasSessionsTab, parseGitView, parseSessionView, parseTab, sessionsModeFor, type ProjectTab, type SessionsMode, type SessionView } from '@/projects/tabs';
import { useProjectUi } from '@/projects/ui-store';

type Params = { tab?: ProjectTab; session?: string; view?: SessionView };

export type ProjectNav = {
  tab: ProjectTab;
  /** The session the Session tab shows, or null when none was opened in this project. */
  sessionId: string | null;
  /** What the Session tab was asked to show first: the chat or the terminal. */
  view: SessionView | undefined;
  /** Whether the page has its Sessions tab, and whether that shows one session or the cards. */
  hasSessions: boolean;
  mode: SessionsMode;
  showMode: (mode: SessionsMode) => void;
  /** The user picked the chat or the terminal: what was asked for when the session opened no longer holds. */
  chooseView: () => void;
  selectTab: (tab: ProjectTab) => void;
  /** Show a session on the Session tab, as opening one on the desktop keeps you in the project. */
  openSession: (sessionId: string, view?: SessionView) => void;
};

/** Leaves the tab on show: an Overview that is being composed only once the user said what becomes of it. */
export function useLeaveTab(projectId: string, tab: ProjectTab): (go: () => void) => void {
  return useCallback(
    (go: () => void) => {
      if (tab === 'overview') afterOverview(projectId, go);
      else go();
    },
    [tab, projectId],
  );
}

/**
 * The project page's tab and session, and the functions that change them.
 * Opened without a tab (from the list) the page is on the tab it was last on,
 * Overview the first time; a `tab` param picks one, a `session` param the
 * session the Session tab shows, and the project remembers both. `running`
 * says that one of the project's sessions runs, which brings the Sessions tab
 * (on its cards) before any session was opened here.
 *
 * Changing tab sets this screen's params instead of pushing, so Back leaves
 * the project in one press. It goes through the screen's own navigation, not
 * `router.setParams`: on a Surface Duo the project can be the left screen with
 * another screen in front on the right, and `router` changes the screen in front.
 */
export function useProjectTab(projectId: string, running = false): ProjectNav {
  const params = useLocalSearchParams<{ tab?: string; session?: string; view?: string }>();
  const tabParam = params.tab;
  const sessionParam = typeof params.session === 'string' && params.session ? params.session : undefined;
  const [remembered, patchUi] = useProjectUi(projectId, (ui) => ui.tab);
  const [rememberedSession] = useProjectUi(projectId, (ui) => ui.session ?? null);
  const navigation = useNavigation<NavigationProp<Record<string, Params>>>();

  const sessionId = sessionParam ?? rememberedSession;
  const [chosenMode] = useProjectUi(projectId, (ui) => ui.sessionsMode);
  const hasSessions = hasSessionsTab({ sessionId, running, mode: chosenMode });
  // A Sessions tab with nothing to show is Overview.
  const asked = tabParam === undefined ? remembered : parseTab(tabParam);
  const tab = asked === 'session' && !hasSessions ? 'overview' : asked;
  useEffect(() => {
    if (tabParam !== undefined && tab !== remembered) patchUi({ tab });
  }, [tabParam, tab, remembered, patchUi]);
  useEffect(() => {
    if (sessionParam && sessionParam !== rememberedSession) patchUi({ session: sessionParam, sessionsMode: 'session' });
  }, [sessionParam, rememberedSession, patchUi]);
  // A link to an old tab (Git Graph, Worktrees) opens its view of the Git tab.
  useEffect(() => {
    const gitView = parseGitView(tabParam);
    if (gitView && parseTab(tabParam) === 'git') patchUi({ gitView });
  }, [tabParam, patchUi]);

  const leaveTab = useLeaveTab(projectId, tab);
  const selectTab = useCallback(
    (next: ProjectTab) => {
      const go = () => navigation.setParams({ tab: next });
      if (next === 'overview') go();
      else leaveTab(go);
    },
    [navigation, leaveTab],
  );
  const openSession = useCallback(
    (id: string, view?: SessionView) =>
      leaveTab(() => {
        // Highlighted in the Projects list too (on a Surface Duo, the left screen).
        useListUi.getState().reveal({ sessionId: id, projectId });
        patchUi({ session: id, tab: 'session', sessionsMode: 'session' });
        navigation.setParams({ tab: 'session', session: id, view });
      }),
    [leaveTab, navigation, patchUi, projectId],
  );
  const showMode = useCallback((mode: SessionsMode) => patchUi({ sessionsMode: mode }), [patchUi]);
  const chooseView = useCallback(() => navigation.setParams({ view: undefined }), [navigation]);
  return {
    tab,
    sessionId,
    view: parseSessionView(params.view),
    selectTab,
    openSession,
    hasSessions,
    mode: sessionsModeFor(sessionId, chosenMode),
    showMode,
    chooseView,
  };
}
