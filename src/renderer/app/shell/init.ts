// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Boot: restore the saved settings, follow settings changed elsewhere, load the
// projects and restore what the user was working on (tab, task view, raw
// terminals, grid, active session), take a session another window opens or a
// notification click, and reload the sidebar when the files change.
//
// Was legacy app.js lines 1599-1718 (R22a). app.js's state (the active tab and
// session, openSessions, sessionMap, sidebarContent, the window's mode) is
// state.ts's; the other modules' functions are imported (R23c): showSession,
// openSession and launchNewSession go through the chains a session or project
// window replaces (replaceable.ts), as do selectSession and
// openRawTerminalSession. The head scripts' window.AccentColor,
// window.AppTheme and window.AppFont are looked up when used; the editor's
// preferences come from the editor registry (app/page-vendors.ts).
import { listTab } from './list-in-sight';
import { queryInPage } from '../../views/sidebar/page-lookups';
import { maybe } from '../../../common/maybe';
import { fieldsOf, isRecord, textOr } from '../../../common/unknown-values';
import { optionalApi } from '../../state/optional-api';
import { app, el, openSessions, pageElement, projectWindow, sessionMap, sessionWindow } from './state';
import { startAnswerIn } from './answer-of-start';
import { showProjectWindow } from '../../views/project-page/project-window';
import { startSessionWindow } from '../../views/session-window/session-window';
import { showSidebarList } from './tabs';
import { rememberedTab, saveExpandedSlugs, setActiveSession } from './core';
import { activeTaskView, restoreActiveTaskView } from '../../views/task-runner/task-runner';
import { showGridView } from '../../views/grid/grid-view';
import { runSessionsAction } from '../../views/overview/actions';
import { goToMapTarget } from '../../views/session-map/map-open';
import { onAppRestored } from '../../views/overview/overview';
import { showFirstSteps } from '../../views/onboarding/open';
import { revealSessionInProjects } from '../../views/project-page/reveal';
import { refreshSidebar } from './sidebar-controls';
import { loadProjects, restorePersistedTerminalProcesses } from './projects';
import { afterActiveSessionsPoll } from './running';
import { attachRunningSessions } from './attach-running';
import { persistedTerminalSessions, showSession } from '../../terminal/terminal-manager';
import { shadowSessionsInWindows } from '../../views/session-window/host';
import { selectSession } from '../../views/stopped-session/stopped-session';
import { openRawTerminalSession, tellTerminalFailed } from '../../views/dialogs/session-launch';
import { loadFiles } from '../../views/files/files-view';
import { launchNewSession, openSession } from './open-session';
import { restartForWindow } from './restart-session';
import { openConversation, openStartedSession } from '../../views/activity/openers';
import { pageEditor } from '../page-vendors';
import { step, stepAsync } from '../step';
import { openAgentPage } from '../../views/agent-profiles/agents-page';
import { openTrialDraft } from '../../views/agent-profiles/save-as-trial';

type Rec = Record<string, unknown>;

/** What the head's theme scripts put on window (other bundles: read when used). */
interface SettingsSyncs {
  AccentColor?: { sync(global: Rec): void };
  AppTheme?: { sync(global: Rec): void };
  AppFont?: { sync(global: Rec): void };
}
const w = (): SettingsSyncs => window;

/**
 * At start, the session opened again is in sight in the sidebar: its project's
 * drawer open in Projects, its folder open in Sessions.
 */
export function revealActiveSessionInSidebar(): void {
  if (!app.activeSessionId) return;
  revealSessionInProjects(app.activeSessionId);
  const item = maybe(el('sidebarContent'))?.querySelector(`.session-item[data-session-id="${CSS.escape(app.activeSessionId)}"]`);
  if (!item) return;
  const list = item.closest('.project-sessions');
  const header = list?.previousElementSibling;
  if (header?.classList.contains('collapsed')) header.classList.remove('collapsed');
  const slug = item.closest('.slug-group.collapsed');
  if (slug) {
    slug.classList.remove('collapsed');
    saveExpandedSlugs();
  }
  item.scrollIntoView({ block: 'nearest' });
}

/** This module's functions by name, for the tests' page globals (testing/page-names/app/shell/install.ts); nothing publishes them in the app. */
export const globals = { revealActiveSessionInSidebar };

/** Brings back the session that was active: its terminal when it runs, else its messages (it is not started again). */
function restoreActiveSession(): void {
  // Raw terminals were reopened before this, but deliberately left hidden until this
  // point, so an already-open entry still needs showSession().
  if (!app.activeSessionId) return;
  const session = sessionMap().get(app.activeSessionId);
  if (session?.archived) {
    setActiveSession(null);
  } else if (session) {
    if (openSessions.has(app.activeSessionId)) showSession(app.activeSessionId);
    else void selectSession(session);
    revealActiveSessionInSidebar();
  } else setActiveSession(null);
}

/**
 * The start once the projects are read: a project or session window starts its own page, the main window opens the tab
 * the user was last working in and restores the task view, the raw terminals, the running sessions, the grid and the active session. Each step
 * is on its own: one that fails (a terminal that cannot be opened) is reported (app/step.ts) and the next ones still run,
 * and the Overview is told the restore is over whatever happened, or it would never get ready. When the projects could
 * not be read, the steps that need them are left out: the task view, the grid and the active session would find nothing
 * and end what was saved (a session not in the list is taken for one that is gone).
 */
async function restoreWorkspace(): Promise<void> {
  const loaded = await stepAsync('load the projects', () => loadProjects());
  if (projectWindow()) {
    step('project window', showProjectWindow);
    return;
  }
  if (sessionWindow()) {
    await stepAsync('session window', startSessionWindow);
    return;
  }
  step('last tab', () => {
    const lastTab = rememberedTab();
    // The tab of the start is the Terminals: with them, the list is shown here.
    if (lastTab === app.activeTab) showSidebarList();
    else queryInPage(`.sidebar-tab[data-tab="${lastTab}"]`)?.click();
  });
  if (loaded) await stepAsync('task view', restoreActiveTaskView);
  // A main window loaded again: what is in a window of its own is not taken back.
  await stepAsync('sessions in windows', () => shadowSessionsInWindows(persistedTerminalSessions()));
  await stepAsync('raw terminals', restorePersistedTerminalProcesses);
  if (loaded) {
    // The sessions herdr-core kept running, and the ones main started: a terminal each, hidden, before the grid is built.
    await stepAsync('running sessions', () => attachRunningSessions());
    afterActiveSessionsPoll((ids) => {
      void attachRunningSessions(ids);
    });
    // Restore grid view preference before opening sessions so they enter grid mode
    step('grid view', () => {
      if (!activeTaskView() && app.gridViewActive) showGridView();
    });
    step('active session', restoreActiveSession);
  }
  step('overview', onAppRestored);
  await stepAsync('first steps', showFirstSteps);
}

// Live-reload sidebar when filesystem changes are detected
let projectsChangedTimer: ReturnType<typeof setTimeout> | null = null;
// The strongest reason seen while the debounce window is open: projectsChangedReason (state.ts).
// projectsChangedWhileAway is projectsChangedWhileAway.

const isSessionRef = (value: unknown): value is { sessionId?: string } => isRecord(value) && (value.sessionId === undefined || typeof value.sessionId === 'string');

const isCallable = (value: unknown): value is (...args: unknown[]) => unknown => typeof value === 'function';

/** The saved settings, null when there are none. */
async function savedSettings(): Promise<Rec | null> {
  const saved = await window.api.getSetting('global');
  return isRecord(saved) ? saved : null;
}

/**
 * What a project window asks this window to do: one of the openers, by name, with its arguments. A raw terminal
 * that does not start is told to that window at once, which draws its row as running until then. A terminal that was
 * to be shown (the default) is shown with its failure here, where this window came forward: that window hears no reason.
 */
function runForProjectWindow(name: unknown, args: unknown, windowId: unknown): void {
  const run: unknown = Reflect.get(
    {
      openSession,
      selectSession,
      showSession,
      launchNewSession,
      openRawTerminalSession,
      openConversation,
      openAgentPage,
      openTrialDraft,
      openStartedSession,
      restartSession: (id: string, how?: { isShown?: boolean }) => restartForWindow(id, how, windowId),
      runSessionsAction,
      goToMapTarget,
    },
    String(name),
  );
  if (!isCallable(run) || !Array.isArray(args)) return;
  const list: unknown[] = args;
  const started: unknown = run(...list);
  if (name !== 'openRawTerminalSession') return;
  const session = isSessionRef(list[0]) ? list[0] : undefined;
  const shownHere = fieldsOf(list[1]).show !== false;
  void Promise.resolve(started).then((result) => tellTerminalFailed(windowId, session, startAnswerIn(result), shownHere));
}

/** The saved app theme, accent colour, fonts and editor choices win over the copies the page was painted with. */
function syncSavedLooks(global: Rec): void {
  w().AccentColor?.sync(global);
  w().AppTheme?.sync(global);
  w().AppFont?.sync(global);
  // The editor's choices (localStorage) meet the saved ones: the first time, they are saved.
  pageEditor()?.cmEditorPrefs?.sync(global);
}

/** The saved sidebar width, and how many sessions the sidebar shows, of which age, with or without their counts. */
function applySidebarSettings(global: Rec): void {
  if (global.sidebarWidth) {
    pageElement('sidebar').style.width = `${textOr(global.sidebarWidth)}px`;
  }
  if (global.visibleSessionCount) {
    app.visibleSessionCount = Number(global.visibleSessionCount);
  }
  if (global.sessionMaxAgeDays) {
    app.sessionMaxAgeDays = Number(global.sessionMaxAgeDays);
  }
  app.hideSidebarMessageCount = global.sidebarMessageCount === false;
}

/** The saved settings applied at start: theme, accent, fonts, editor, sidebar width, how many sessions show. */
async function restoreSettings(): Promise<void> {
  const global = await savedSettings();
  syncSavedLooks(global || {});
  if (global) applySidebarSettings(global);
}

/** The settings that change which sessions the sidebar lists, or what their rows show. */
function followListSettings(global: Rec, touched: Set<string>): void {
  if (touched.has('visibleSessionCount') && global.visibleSessionCount) app.visibleSessionCount = Number(global.visibleSessionCount);
  if (touched.has('sessionMaxAgeDays') && global.sessionMaxAgeDays) app.sessionMaxAgeDays = Number(global.sessionMaxAgeDays);
  if (touched.has('sidebarMessageCount')) app.hideSidebarMessageCount = global.sidebarMessageCount === false;
  if (['visibleSessionCount', 'sessionMaxAgeDays', 'sidebarMessageCount', 'disabledHarnesses'].some((k) => touched.has(k))) refreshSidebar();
}

/** What the head's theme scripts paint follows the settings among those touched. */
function followLooks(global: Rec, touched: Set<string>): void {
  if (touched.has('accentColor')) w().AccentColor?.sync(global);
  if (touched.has('appTheme')) w().AppTheme?.sync(global);
  if (touched.has('uiFont') || touched.has('codeFont')) w().AppFont?.sync(global);
}

/** A setting changed elsewhere (Settings here, the phone): follow it. `changed` names what the patch touched. */
function followSettingsChange({ settings, changed }: { settings?: Rec | null; changed?: string[] | null }): void {
  const global = settings || {};
  const touched = new Set(changed || []);
  followLooks(global, touched);
  if (touched.has('editorPrefs')) pageEditor()?.cmEditorPrefs?.sync(global);
  followListSettings(global, touched);
}

/**
 * Runs the statements of app.js's lines 1599-1718 that are not declarations,
 * in order: the settings restore, the settings-changed listener, the boot
 * restore after loadProjects, the main-window-only listeners and the
 * projects-changed listener.
 */
export function startInit(): void {
  // --- Init: restore settings ---
  void restoreSettings();

  // A test's preload may lack some of what only tells of a change.
  optionalApi()?.onGlobalSettingsChanged?.(followSettingsChange);

  void restoreWorkspace();

  // A session a project window opens or starts: here, where the terminals are
  // (project-window.js, main.js project-window-run).
  if (!projectWindow() && !sessionWindow()) {
    window.api.onProjectWindowRun(runForProjectWindow);
    // A session's system notification was clicked (main.js, openAlertSession).
    optionalApi()?.onOpenSessionAlert?.((sessionId) => {
      const session = sessionMap().get(sessionId);
      if (session) void selectSession(session);
      else if (openSessions.has(sessionId)) showSession(sessionId);
    });
    // A file opened with Axiboard from the system went into the opened files (main.js, app/open-with.ts):
    // the Files tab shows it at once when it is in sight; a later visit reloads it anyway.
    optionalApi()?.onOpenedFilesChanged?.(() => {
      if (listTab() === 'memory') void loadFiles({ keepSearch: true });
    });
  }

  window.api.onProjectsChanged((reason) => {
    // Debounce to avoid rapid re-renders during bulk changes
    if (projectsChangedTimer) clearTimeout(projectsChangedTimer);
    if (listTab() !== 'sessions' && listTab() !== 'projects') {
      app.projectsChangedWhileAway = true;
      return;
    }
    // A batch that mixes both is a project change: the wider refresh covers both.
    if (reason !== 'sessions') app.projectsChangedReason = 'project';
    projectsChangedTimer = setTimeout(() => {
      projectsChangedTimer = null;
      const only = app.projectsChangedReason;
      app.projectsChangedReason = 'sessions';
      void loadProjects({ reason: only });
    }, 300);
  });
}
