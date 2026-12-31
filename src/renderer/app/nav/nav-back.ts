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
import { restoreTerminalArea } from '../shell/terminal-area';
import { setNoteScreen } from './note-screen';
import { showSession } from '../../terminal/terminal-manager';
import { showProjectHome } from '../../views/project-page/routing';
import { isOverviewUnsaved, leaveOverview } from '../../views/overview/edit/leave';
import { openAgentPage } from '../../views/agent-profiles/agents-page';
import { hasAgent, selectedAgentId } from '../../views/agent-profiles/agents-view-state';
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
  agentId?: string | null;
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

// After a click the screen may need a moment to settle (a page opens after
// reading its settings); the record waits for it.
const SETTLE_MS = 80;

type TabEntry = NavEntry & TabScreen;

const projectNavigation = (projectId: string): ProjectNavigationState => projectHelpers().projectNavigation(projectId) as ProjectNavigationState;

/** A page that covers the main area (Settings, the Task Manager), when one is on show. */
function pageOnShow(): Screen | null {
  const el = shownElement('settings-viewer');
  if (el) {
    const scope = el.dataset.scope || 'global';
    const projectPath = el.dataset.projectPath || '';
    return { key: `settings:${scope}:${projectPath}`, page: 'settings', scope, projectPath };
  }
  if (shownElement('process-viewer')) return { key: 'process', page: 'process' };
  return null;
}

function sessionsScreen(): Screen {
  const activeSessionId = app.activeSessionId;
  const sessionId = activeSessionId && openSessions.has(activeSessionId) ? activeSessionId : null;
  return { key: `sessions:${sessionId || ''}`, tab: 'sessions', sessionId };
}

function projectsScreen(): Screen {
  const projectId = projectsUi().selectedProjectId;
  if (!projectId) return { key: 'projects:', tab: 'projects', projectId: null };
  const state = projectNavigation(projectId);
  const projectTab = state.tab;
  const sessionId = projectTab === 'session' ? state.sessionId || null : null;
  return { key: `projects:${projectId}:${projectTab}:${sessionId || ''}`, tab: 'projects', projectId, projectTab, sessionId };
}

/** The Agents tab: the agent whose page is on screen, or the session opened from its list that covers the page. */
function agentsScreen(): Screen {
  if (shownElement('agent-viewer')) {
    const agentId = selectedAgentId.get();
    return { key: `agents:${agentId || ''}`, tab: 'agents', agentId };
  }
  const activeSessionId = app.activeSessionId;
  const sessionId = activeSessionId && openSessions.has(activeSessionId) ? activeSessionId : null;
  return { key: `agents:session:${sessionId || ''}`, tab: 'agents', sessionId };
}

/** The screen on show, as an entry for the history: { key, ... }. */
function currentScreen(): Screen {
  const page = pageOnShow();
  if (page) return page;
  const activeTab = app.activeTab;
  switch (activeTab) {
    case 'sessions':
      return sessionsScreen();
    case 'projects':
      return projectsScreen();
    case 'agents':
      return agentsScreen();
    case 'plans': {
      const filename = shownElement('plan-viewer') && currentPlan.filename ? currentPlan.filename : null;
      return { key: `plans:${filename || ''}`, tab: 'plans', filename };
    }
    default:
      return { key: activeTab, tab: activeTab };
  }
}

const tabButton = (tab: string): HTMLElement | null => queryInPage<HTMLElement>(`.sidebar-tab[data-tab="${tab}"]`);

function isProjectScreenGone(screen: TabEntry): boolean {
  if (screen.projectId && !projectHelpers().findTreeProject(screen.projectId)) return true;
  return screen.projectTab === 'session' && !(screen.sessionId && openSessions.has(screen.sessionId));
}

/** Whether what a tab's screen showed is gone: a closed session, a removed project or plan. */
function tabScreenGone(screen: TabEntry, plan: Plan | undefined): boolean {
  if (screen.tab === 'sessions') return !!screen.sessionId && !openSessions.has(screen.sessionId);
  if (screen.tab === 'projects') return isProjectScreenGone(screen);
  if (screen.tab === 'agents') return isAgentScreenGone(screen);
  return screen.tab === 'plans' && !!screen.filename && !plan;
}

/** The page of a project and, on its Session tab, the session it shows; the projects' home without a project. */
function showProjectScreen(screen: TabEntry): void {
  if (!screen.projectId) {
    showProjectHome();
    return;
  }
  projectHelpers().setProjectTab(screen.projectId, String(screen.projectTab));
  if (screen.sessionId) projectNavigation(screen.projectId).sessionId = screen.sessionId;
  withReveal('selectProject', selectProject)(screen.projectId);
}

/** A session that is closed, or an agent that was deleted. */
function isAgentScreenGone(screen: TabEntry): boolean {
  if (screen.sessionId) return !openSessions.has(screen.sessionId);
  return !!screen.agentId && !hasAgent(screen.agentId);
}

/** The page of an agent, or the session that covered it. */
function showAgentScreen(screen: TabEntry): void {
  if (screen.sessionId) showSession(screen.sessionId);
  else openAgentPage(screen.agentId ?? null);
}

/** The plan a Plans screen showed, when it is still among the plans. */
const planOfScreen = (screen: TabEntry): Plan | undefined => (screen.tab === 'plans' && screen.filename ? app.cachedPlans.find((known) => planKey(known) === screen.filename) : undefined);

/** A sidebar tab's screen again. Answers false when it is gone. */
async function restoreTabScreen(screen: TabEntry): Promise<boolean> {
  const plan = planOfScreen(screen);
  if (tabScreenGone(screen, plan)) return false;

  if (app.activeTab !== screen.tab) tabButton(screen.tab)?.click();

  switch (screen.tab) {
    case 'sessions':
      if (screen.sessionId) showSession(screen.sessionId);
      else restoreTerminalArea();
      break;
    case 'projects':
      showProjectScreen(screen);
      break;
    case 'agents':
      showAgentScreen(screen);
      break;
    case 'plans':
      if (plan) await withReveal('openPlan', openPlan)(plan);
      break;
  }
  return true;
}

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
  return restoreTabScreen(screen);
}

interface ScreenRecorder {
  /** The main area may have changed: record what it shows, once it settles. */
  readonly noteScreen: () => void;
  /** Record what it shows at once. */
  readonly recordNow: () => void;
}

/** Records the screen on show: once it settles after a change, or now. */
function screenRecorder(history: NavHistory<Screen>): ScreenRecorder {
  let settleTimer: ReturnType<typeof setTimeout> | undefined;

  function record(): void {
    settleTimer = undefined;
    try {
      history.record(currentScreen());
    } catch {
      /* the page may not be ready */
    }
  }

  return {
    noteScreen: () => {
      if (history.depth === 0 || history.going) return;
      clearTimeout(settleTimer);
      settleTimer = setTimeout(record, SETTLE_MS);
    },
    recordNow: () => {
      clearTimeout(settleTimer);
      record();
    },
  };
}

// --- The mouse: the back button (4th button), pointer to the right of the sidebar ---

const BACK_BUTTON = 3;

function rightOfSidebar(event: MouseEvent): boolean {
  const sidebar = byIdInPage('sidebar');
  if (!sidebar) return true;
  return event.clientX >= sidebar.getBoundingClientRect().right;
}

function listenToBackButton(history: NavHistory<Screen>, goBack: () => Promise<boolean>): void {
  // In the capture phase, before a terminal (xterm) or a page sees the button.
  function onMouseButton(event: Event): void {
    if (!isMouse(event) || event.button !== BACK_BUTTON || !rightOfSidebar(event)) return;
    if (history.depth === 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === 'mouseup') void goBack();
  }
  for (const type of ['mousedown', 'mouseup', 'auxclick']) listenOnThisWindow('window', type, onMouseButton, { capture: true });
}

// --- The setting ---

function followDepthSetting(history: NavHistory<Screen>, noteScreen: () => void): void {
  function applyDepth(value: unknown): void {
    history.setDepth(value);
    if (history.depth > 0 && !history.size) noteScreen();
  }
  const api = optionalApi();
  api
    ?.getSetting?.('global')
    .then((global) => {
      if (isRecord(global) && global.navBackDepth !== undefined) applyDepth(global.navBackDepth);
      else noteScreen();
    })
    .catch(() => noteScreen());
  api?.onGlobalSettingsChanged?.(({ settings, changed }) => {
    if ((changed || []).includes('navBackDepth')) applyDepth(settings && settings.navBackDepth);
  });
}

/** The mouse's back button and the screen history (the legacy nav-back.js, run when the islands install). */
export function installNavBack(): void {
  // A project's window (project-window.js) and a session's window
  // (session-window.js) have one page and no sidebar.
  if (projectWindow()) return;
  if (sessionWindow()) return;

  const history: NavHistory<Screen> = createNavHistory<Screen>();
  const { noteScreen, recordNow } = screenRecorder(history);

  async function goBack(): Promise<boolean> {
    if (!history.canBack() || (isOverviewUnsaved() && !(await leaveOverview()))) return false;
    // What is on show now may not be recorded yet.
    recordNow();
    const target = await history.back(restoreScreen);
    if (target) history.settle(currentScreen());
    return !!target;
  }

  listenToBackButton(history, goBack);

  // A click can change the screen without any opener of ours running (a
  // Close button, a tab of a page): look again after it.
  listenOnThisWindow('document', 'click', noteScreen, { capture: true });

  followDepthSetting(history, noteScreen);

  setNoteScreen(noteScreen);
  installedNavBack = { noteScreen, goBack, history };
}
