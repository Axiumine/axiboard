// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// nav-back.ts — the mouse's back button goes back through the screens of the
// main area: the session on show, a project's page and its tab, a plan, the
// Settings page, the Task Manager, a sidebar tab. It acts with the pointer to
// the right of the sidebar; over the sidebar the button does nothing.
//
// nav-history.ts keeps the list of screens, and the Mouse Back Button Steps
// setting says how long it may grow (0 turns the button off). This module reads
// the screen on show from the renderer's own state, records it after anything
// changed it (noteScreen, called where a screen opens, and after a click), and
// brings an earlier one back by calling the same openers a click would.
//
// The shell's state (activeTab, activeSessionId, openSessions, cachedPlans) is
// app/shell/state.ts's; showSession, restoreTerminalArea, showProjectHome,
// selectProject, openPlan and the shown plan are imported (R23c), as are
// projectsUi, projectNavigation, setProjectTab and findTreeProject (the project
// helpers), openSettingsViewer and closeSettingsViewer (settingsMain()),
// openProcessViewer and closeProcessViewer (processViewerMain()). Everything is
// read when a screen is recorded or brought back, never at load.
import { planKey } from '../../views/plans/plan-key';
import { createNavHistory, type NavEntry, type NavHistory } from './nav-history';
import { byIdInPage, queryInPage, listenOnThisWindow } from '../../views/sidebar/page-lookups';
import { app, openSessions, projectWindow, sessionWindow } from '../shell/state';
import { projectHelpers, projectsUi } from '../../views/projects/helpers-island';
import { settingsMain } from '../../views/settings/SettingsPanel';
import { processViewerMain } from '../../views/task-manager/island';
import { restoreTerminalArea } from '../shell/tabs';
import { showSession } from '../../terminal/terminal-manager';
import { showProjectHome } from '../../views/project-page/routing';
import { isOverviewUnsaved, leaveOverview } from '../../views/overview/edit/leave';
import { selectProject } from '../../views/projects/drawers-render';
import { currentPlan, openPlan } from '../../views/plans/controller';
import type { Plan } from '../../views/plans/plans-list';
import { optionalApi } from '../../state/optional-api';
import { isRecord } from '../../../common/unknown-values';
import { withReveal } from '../../views/sidebar/reveal';

/** What nav-back.ts reads of a project's navigation state (projects-view.js). */
interface ProjectNavigationState {
  tab: string;
  sessionId?: string | null;
}

/** A screen of the main area, as the history keeps it: the Settings page, the Task Manager, or a sidebar tab. */
type Screen = NavEntry & (SettingsScreen | { page: 'process' } | TabScreen);

interface SettingsScreen {
  page: 'settings';
  scope: string;
  projectPath: string;
}

interface TabScreen {
  page?: undefined;
  tab: string;
  projectId?: string | null;
  projectTab?: string;
  sessionId?: string | null;
  filename?: string | null;
}

/** The Settings page's functions, called unguarded: none (a window without the page) throws, as calling an undefined name did. */
function settingsPage(): NonNullable<ReturnType<typeof settingsMain>> {
  const settings = settingsMain();
  if (!settings) throw new TypeError('openSettingsViewer is not a function');
  return settings;
}

/** The Task Manager's viewer, called unguarded: none throws, as calling an undefined name did. */
function processViewer(): NonNullable<ReturnType<typeof processViewerMain>> {
  const viewer = processViewerMain();
  if (!viewer) throw new TypeError('openProcessViewer is not a function');
  return viewer;
}

// The mouse's back button's noteScreen, once installNavBack has run (never in a
// project or a session window): the screen may have changed, record it.
let installedNoteScreen: (() => void) | null = null;
let installedNavBack: { noteScreen(): void; goBack(): Promise<boolean>; history: unknown } | null = null;

/** The element with this id when it is on show (it has a display of its own, not none). */
function shownElement(id: string): HTMLElement | null {
  const el = document.getElementById(id);
  return el && el.style.display !== 'none' && el.style.display !== '' ? el : null;
}

const isMouse = (event: Event): event is MouseEvent => 'button' in event;

/** The mouse's back button's functions and history, once installNavBack has run (never in a project or a session window), else null. */
export function currentNavBack(): { noteScreen(): void; goBack(): Promise<boolean>; history: unknown } | null {
  return installedNavBack;
}

/** The main area may have changed: nav-back records what it shows, once it settles (nothing before it installs). */
export function noteScreen(): void {
  installedNoteScreen?.();
}

/** The mouse's back button and the screen history (the legacy nav-back.js, run when the islands install). */
export function installNavBack(): void {
  // A project's window (project-window.js) and a session's window
  // (session-window.js) have one page and no sidebar.
  if (projectWindow()) return;
  if (sessionWindow()) return;

  const history: NavHistory<Screen> = createNavHistory<Screen>();
  // After a click the screen may need a moment to settle (a page opens after
  // reading its settings); the record waits for it.
  const SETTLE_MS = 80;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;

  const projectNavigation = (projectId: string): ProjectNavigationState => projectHelpers().projectNavigation(projectId) as ProjectNavigationState;

  /** The screen on show, as an entry for the history: { key, ... }. */
  function currentScreen(): Screen {
    const el = shownElement('settings-viewer');
    if (el) {
      const scope = el.dataset.scope || 'global';
      const projectPath = el.dataset.projectPath || '';
      return { key: `settings:${scope}:${projectPath}`, page: 'settings', scope, projectPath };
    }
    if (shownElement('process-viewer')) return { key: 'process', page: 'process' };
    const activeTab = app.activeTab;
    switch (activeTab) {
      case 'sessions': {
        const activeSessionId = app.activeSessionId;
        const sessionId = activeSessionId && openSessions.has(activeSessionId) ? activeSessionId : null;
        return { key: `sessions:${sessionId || ''}`, tab: 'sessions', sessionId };
      }
      case 'projects': {
        const projectId = projectsUi().selectedProjectId;
        if (!projectId) return { key: 'projects:', tab: 'projects', projectId: null };
        const state = projectNavigation(projectId);
        const projectTab = state.tab;
        const sessionId = projectTab === 'session' ? state.sessionId || null : null;
        return { key: `projects:${projectId}:${projectTab}:${sessionId || ''}`, tab: 'projects', projectId, projectTab, sessionId };
      }
      case 'plans': {
        const filename = shownElement('plan-viewer') && currentPlan.filename ? currentPlan.filename : null;
        return { key: `plans:${filename || ''}`, tab: 'plans', filename };
      }
      default:
        return { key: activeTab, tab: activeTab };
    }
  }

  function record(): void {
    settleTimer = undefined;
    try { history.record(currentScreen()); } catch { /* the page may not be ready */ }
  }

  /** The main area may have changed: record what it shows, once it settles. */
  function noteScreen(): void {
    if (history.depth === 0 || history.going) return;
    clearTimeout(settleTimer);
    settleTimer = setTimeout(record, SETTLE_MS);
  }

  const tabButton = (tab: string): HTMLElement | null => queryInPage<HTMLElement>(`.sidebar-tab[data-tab="${tab}"]`);

  /** Brings an earlier screen back. Answers false when it is gone (a closed session, a removed project). */
  async function restoreScreen(screen: Screen): Promise<boolean> {
    if (shownElement('settings-viewer')) settingsMain()?.closeSettingsViewer();
    if (shownElement('process-viewer')) processViewerMain()?.close();

    if (screen.page === 'settings') {
      await settingsPage().openSettingsViewer(screen.scope, screen.projectPath || undefined);
      return true;
    }
    if (screen.page === 'process') {
      processViewer().open();
      return true;
    }

    let plan: Plan | undefined;
    switch (screen.tab) {
      case 'sessions':
        if (screen.sessionId && !openSessions.has(screen.sessionId)) return false;
        break;
      case 'projects':
        if (screen.projectId && !projectHelpers().findTreeProject(screen.projectId)) return false;
        if (screen.projectTab === 'session' && !(screen.sessionId && openSessions.has(screen.sessionId))) return false;
        break;
      case 'plans':
        plan = screen.filename ? app.cachedPlans.find(known => planKey(known) === screen.filename) : undefined;
        if (screen.filename && !plan) return false;
        break;
    }

    if (app.activeTab !== screen.tab) tabButton(screen.tab)?.click();

    switch (screen.tab) {
      case 'sessions':
        if (screen.sessionId) showSession(screen.sessionId);
        else restoreTerminalArea();
        break;
      case 'projects':
        if (!screen.projectId) { showProjectHome(); break; }
        // The page and, on its Session tab, the session it shows.
        projectHelpers().setProjectTab(screen.projectId, String(screen.projectTab));
        if (screen.sessionId) projectNavigation(screen.projectId).sessionId = screen.sessionId;
        withReveal('selectProject', selectProject)(screen.projectId);
        break;
      case 'plans':
        if (plan) await withReveal('openPlan', openPlan)(plan);
        break;
    }
    return true;
  }

  async function goBack(): Promise<boolean> {
    if (!history.canBack() || (isOverviewUnsaved() && !await leaveOverview())) return false;
    // What is on show now may not be recorded yet.
    clearTimeout(settleTimer);
    record();
    const target = await history.back(restoreScreen);
    if (target) history.settle(currentScreen());
    return !!target;
  }

  // --- The mouse: the back button (4th button), pointer to the right of the sidebar ---

  const BACK_BUTTON = 3;

  function rightOfSidebar(event: MouseEvent): boolean {
    const sidebar = byIdInPage('sidebar');
    if (!sidebar) return true;
    return event.clientX >= sidebar.getBoundingClientRect().right;
  }

  // In the capture phase, before a terminal (xterm) or a page sees the button.
  function onMouseButton(event: Event): void {
    if (!isMouse(event) || event.button !== BACK_BUTTON || !rightOfSidebar(event)) return;
    if (history.depth === 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === 'mouseup') void goBack();
  }
  for (const type of ['mousedown', 'mouseup', 'auxclick']) listenOnThisWindow('window', type, onMouseButton, { capture: true });

  // A click can change the screen without any opener of ours running (a
  // Close button, a tab of a page): look again after it.
  listenOnThisWindow('document', 'click', noteScreen, { capture: true });

  // --- The setting ---

  function applyDepth(value: unknown): void {
    history.setDepth(value);
    if (history.depth > 0 && !history.size) noteScreen();
  }
  const api = optionalApi();
  api?.getSetting?.('global').then(global => {
    if (isRecord(global) && global.navBackDepth !== undefined) applyDepth(global.navBackDepth);
    else noteScreen();
  }).catch(() => noteScreen());
  api?.onGlobalSettingsChanged?.(({ settings, changed }) => {
    if ((changed || []).includes('navBackDepth')) applyDepth(settings && settings.navBackDepth);
  });

  installedNoteScreen = noteScreen;
  installedNavBack = { noteScreen, goBack, history };
}
