// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Projects view's navigation: each project's tab and the session it remembers (helpers.ts puts them together).
import { present } from '../../../common/present';
import type { HelpersEnv } from './env';
import { PROJECT_WORKSPACE_TABS, saveProjectsUi } from './ui-state';
import type { PProject, PSession, ProjectNavigation } from './types';

type ProjectOrId = PProject | string | null | undefined | { id?: string };

interface NavigationPeers {
  projectNavigation(projectOrId: ProjectOrId): ProjectNavigation;
}

interface SessionPeers extends NavigationPeers {
  projectForSession(session: PSession | null | undefined): { project: PProject; byCwd: boolean } | null;
}

const idOf = (projectOrId: ProjectOrId): string | undefined => (typeof projectOrId === 'string' ? projectOrId : projectOrId?.id);

/** The record of a remembered session, or null when nothing of it can be shown: no terminal, and not shown by its messages. */
function shownSession(env: HelpersEnv, sessionId: string | null): { session: PSession | undefined } | null {
  const openSessions = env.openSessions;
  if (!sessionId || openSessions === undefined) return null;
  const entry = openSessions.get(sessionId);
  if (!entry && !(typeof env.stoppedSessionShown === 'function' && env.stoppedSessionShown(sessionId))) return null;
  return { session: env.sessionMap.get(sessionId) || entry?.session };
}

export function navigationHelpers(env: HelpersEnv, h: () => NavigationPeers) {
  return {
    saveProjectsUi(): void {
      saveProjectsUi(env.projectsUi);
    },

    // --- Navigation: each project's tab and remembered session ---

    projectTab(projectOrId: ProjectOrId = env.projectsUi.selectedProjectId): string {
      const projectId = idOf(projectOrId);
      return h().projectNavigation(projectId).tab;
    },

    setProjectTab(projectOrId: ProjectOrId, tab: string): void {
      const projectId = idOf(projectOrId);
      if (!projectId || !PROJECT_WORKSPACE_TABS.has(tab)) return;
      h().projectNavigation(projectId).tab = tab;
      if (typeof env.noteScreen === 'function') env.noteScreen(); // the mouse's back button (nav-back.js)
    },

    projectNavigation(projectOrId: ProjectOrId = env.projectsUi.selectedProjectId): ProjectNavigation {
      const projectId = idOf(projectOrId);
      if (!projectId) return { tab: 'overview', sessionId: null };
      const navigation = env.projectsUi.navigationByProject.get(projectId) ?? { tab: 'overview', sessionId: null };
      env.projectsUi.navigationByProject.set(projectId, navigation);
      return navigation;
    },

    /**
     * The page is about to show a tab other than Session. The session stays
     * remembered, so the Session tab can bring it back.
     */
    rememberProjectOverview(projectOrId: ProjectOrId): void {
      const state = h().projectNavigation(projectOrId);
      if (state.tab === 'session') state.tab = 'overview';
    },

    rememberProjectSession(projectOrId: ProjectOrId, sessionId: string | null | undefined): void {
      if (!sessionId) return;
      const state = h().projectNavigation(projectOrId);
      state.tab = 'session';
      state.sessionId = sessionId;
    },
  };
}

export function sessionStateHelpers(env: HelpersEnv, h: () => SessionPeers) {
  return {
    /** Keep remembered sessions valid when a newly launched/forked CLI gets its real id. */
    rekeyProjectSessionState(oldId: string | null | undefined, newId: string | null | undefined): void {
      if (!oldId || !newId || oldId === newId) return;
      for (const state of env.projectsUi.navigationByProject.values()) {
        if (state.sessionId === oldId) state.sessionId = newId;
      }
    },

    /** A destroyed terminal cannot be restored as a project's selected session. */
    forgetProjectSessionState(sessionId: string): void {
      for (const state of env.projectsUi.navigationByProject.values()) {
        if (state.sessionId !== sessionId) continue;
        if (state.tab === 'session') state.tab = 'overview';
        state.sessionId = null;
      }
    },

    /**
     * The session the project's Session tab would show, or null when the tab has
     * nothing to show: no remembered session, or one whose terminal is gone. A
     * stopped session last shown by its messages (stopped-session.js) needs none.
     */
    projectTabSession(project: PProject): PSession | null {
      const shown = shownSession(env, h().projectNavigation(project).sessionId);
      if (!shown || h().projectForSession(shown.session)?.project.id !== project.id) return null;
      return present(shown.session, 'session');
    },

    /** Bring back the session projectTabSession gave, as it was last shown: its messages, or its terminal. */
    showTabSession(session: PSession): void {
      if (typeof env.stoppedSessionShown === 'function' && env.stoppedSessionShown(session.sessionId)) env.showStoppedSession(session);
      else env.showSession(session.sessionId);
    },
  };
}
