// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main area and the sidebar's tabs: restoreTerminalArea (the grid, the
// active terminal or the placeholder), the Stats page, the click on a sidebar
// tab, the sidebar's collapse button and resize handle, the global keyboard
// shortcuts (the Session Overview, session navigation) and the xterm.js
// warm-up.
//
// Was legacy app.js lines 1362-1598 (R22a). app.js's state (the caches, the
// active tab and session, openSessions, the elements) is state.ts's; the other
// modules' functions are imported (R23c), loadStats the Stats island's; Terminal
// and FitAddon are xterm's packages (R23g).
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import { queryInPage, queryAllInPage, listenOnBothWindows } from '../../views/sidebar/page-lookups';
import { elementOf } from '../../ui/event-target';
import { appendToPageBody } from '../../ui/overlay-target';
import { registerKeys } from '../keymap/keymap';
import { SIDEBAR_MIN_WIDTH, app, el, openSessions, pageElement } from './state';
import { safeFit } from '../../terminal/terminal-manager';
import { closeSessionOverview } from '../../views/overview/overview';
import { leaveProjectViews, showProjectHome } from '../../views/project-page/routing';
import { restoreFilesEditor } from '../../views/files/files-view';
import { handleSessionNavKey, initGridObservers, isSessionNavKey, isTextEditingTarget, toggleGridView } from '../../views/grid/grid-view';
import { refreshSidebar } from './sidebar-controls';
import { clearTabSearch, lightTabs, rememberTab, sameList, showListOf } from './sidebar-areas';
import { isShortcut, sessionStep } from '../shortcuts/bindings';
import { overviewPanel, showOverviewTab } from '../../views/overview/panel';
import { isListTab, wireListSwitch } from './list-switch';
import { closeListOver, pressedInColumn, wireCompactSidebar } from '../../views/sidebar/compact';
import { withReveal } from '../../views/sidebar/reveal';
import { loadStats } from '../../views/stats/island';
import { showNewProjectDialog } from '../../views/new-project/NewProjectDialog';
import { restoreTerminalArea } from './terminal-area';
import { hideAgentViewer } from './agent-viewer';
import { showAgentPage, showAgentsList } from '../../views/agent-profiles/agents-page';

export { restoreTerminalArea } from './terminal-area';
export { showSidebarList } from './sidebar-areas';

// --- Tab switching ---
// Sessions and Projects share the main area: the grid, the active terminal,
// or the placeholder.
function showStatsPageNow(): void {
  closeSessionOverview('page');
  el('placeholder').style.display = 'none';
  el('terminalArea').style.display = 'none';
  el('planViewer').style.display = 'none';
  el('memoryViewer').style.display = 'none';
  el('settingsViewer').style.display = 'none';
  el('processViewer').style.display = 'none';
  hideAgentViewer();
  el('statsViewer').style.display = 'flex';
  void loadStats();
}

/** showStatsPage as the page calls it: the detached sidebar's press first brings the main window forward. */
export function showStatsPage(): void {
  withReveal('showStatsPage', showStatsPageNow)();
}

/** This module's functions by name, for the tests' page globals (testing/page-names/app/shell/install.ts, which adds the reveal); nothing publishes them in the app. */
export const globals = { restoreTerminalArea, showStatsPage: showStatsPageNow };

/** The sidebar's tab picked again: Sessions brings its page back; Projects and Stats, when a page covered theirs. */
function reclickTab(tabName: string, pageHadUnderline: boolean): void {
  // Already the sidebar's tab. Sessions: its page comes back over whatever
  // covers it (a session's messages, a task's log, Settings), and one on
  // screen stays as it is. Agents: the agent's page comes back the same way.
  // Projects and Stats: their own page comes back over the Task Manager or
  // Global settings. Plans and Files leave the main area as it is, as when
  // they are picked from another tab.
  if (tabName === 'sessions') showOverviewTab();
  else if (tabName === 'agents') showAgentPage();
  else if (pageHadUnderline) {
    if (tabName === 'projects') showProjectHome();
    else if (tabName === 'stats') showStatsPageNow();
  }
}

/** The list of the tab picked, and its page in the main area; Plans and Files leave that as it is. */
function showPickedTab(tabName: string): void {
  showListOf(tabName, tabName === 'projects' ? showProjectHome : undefined);
  if (tabName === 'sessions') showOverviewTab();
  else if (tabName === 'stats') showStatsPageNow();
  else if (tabName === 'agents') showAgentsList();
  else if (tabName === 'memory') restoreFilesEditor();
}

function onTabClick(tab: HTMLElement): void {
  const tabName = tab.dataset.tab;
  // The Task Manager and Global settings share the tab styling but open a page instead.
  if (!tabName) return;
  closeListOver();
  // Any other tab of the strip takes the underline back from their page.
  const pageHadUnderline = !!queryInPage('#sidebar-tabs .sidebar-tab.open.selected');
  queryAllInPage('#sidebar-tabs .sidebar-tab.selected').forEach((t) => t.classList.remove('selected'));
  if (tabName === app.activeTab) {
    reclickTab(tabName, pageHadUnderline);
    return;
  }
  // Leaving the Projects tab takes its page and Session tab with it; so does
  // leaving the Sessions tab, where a project's session opens on that tab too.
  const wasList = isListTab(app.activeTab);
  if (wasList) leaveProjectViews();
  app.activeTab = tabName;
  rememberTab(tabName);
  lightTabs(tabName);

  // One search for the list, whatever page is beside it.
  const keepsSearch = wasList && isListTab(tabName);
  if (!keepsSearch) clearTabSearch();
  showPickedTab(tabName);
}

/** A row picked in the list while the Terminals are on screen: it opens under its project, as from the Projects tab. */
function leaveTerminalsOnPick(event: Event): void {
  const target = elementOf(event.target);
  if (app.activeTab !== 'sessions' || !target?.closest('.session-item, .pane-session, .proj-row') || target.closest('button, input')) return;
  closeSessionOverview('session');
  moveToTab('projects');
}

/** A tab becomes the one in use, for what is picked in its list: its own page is not shown, as the pick opens one. */
function moveToTab(tabName: string): void {
  app.activeTab = tabName;
  rememberTab(tabName);
  lightTabs(tabName);
}

/** Something was picked in a list looked at over the page of another tab: from here on that tab is in use. */
function pickedFrom(tabName: string): void {
  if (sameList(tabName, app.activeTab)) return;
  if (isListTab(app.activeTab)) leaveProjectViews();
  else if (app.activeTab === 'agents') hideAgentViewer();
  moveToTab(tabName);
}

function wireList(): void {
  el('sidebarContent').addEventListener('click', leaveTerminalsOnPick, true);
  el('projectsContent').addEventListener('click', leaveTerminalsOnPick, true);
  // After the combo's own listener, which keeps the grouping: the sessions are grouped by it too.
  queryInPage('#projects-group-select')?.addEventListener('change', () => refreshSidebar());
  wireListSwitch({ redraw: () => refreshSidebar(), newProject: () => void showNewProjectDialog(), newSession: (anchor) => overviewPanel().showOverviewNewSession(anchor) });
}

/** The drag is over: the handle and the pointer as before, the terminal refitted, the width saved. */
function endSidebarResize(sidebar: HTMLElement, handle: HTMLElement): void {
  handle.classList.remove('dragging');
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
  // Refit active terminal
  const entry = !app.gridViewActive && app.activeSessionId ? openSessions.get(app.activeSessionId) : undefined;
  if (entry) safeFit(entry);
  // Save sidebar width to settings
  const width = parseInt(sidebar.style.width);
  if (width) void window.api.saveSidebarWidth(width);
}

/** The narrowest sidebar still holds the whole tab strip (style.css #sidebar min-width): SIDEBAR_MIN_WIDTH (state.ts). */
function wireSidebarResize(): void {
  const sidebar = pageElement('sidebar');
  const handle = pageElement('sidebar-resize-handle');
  let dragging = false;

  handle.addEventListener('mousedown', (e) => {
    e.preventDefault();
    dragging = true;
    handle.classList.add('dragging');
    document.body.style.cursor = 'col-resize';
    // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_username -- a CSS property that stops text selection, not a user name or a secret
    document.body.style.userSelect = 'none';
  });

  // Registered after the bridge existed, the drag has always been heard in the sidebar's window too.
  listenOnBothWindows('window', 'mousemove', (e: MouseEvent) => {
    if (!dragging) return;
    // Never narrower than the tab strip: all seven tabs, the phone and the collapse button.
    const width = Math.min(600, Math.max(SIDEBAR_MIN_WIDTH, e.clientX));
    sidebar.style.width = `${width}px`;
  });

  listenOnBothWindows('window', 'mouseup', () => {
    if (!dragging) return;
    dragging = false;
    endSidebarResize(sidebar, handle);
  });
}

/** The Session Overview and session navigation. */
function wireSessionShortcuts(): void {
  // Global keyboard shortcuts (covers non-terminal focus)
  // When a terminal is focused, xterm's customKeyEventHandler fires first and sets
  // e._handled to prevent the document listener from double-firing the same action.
  // Registered after the bridge existed: heard in the detached sidebar's window too.
  registerKeys({
    id: 'session-shortcuts',
    target: 'document',
    phase: 'bubble',
    windows: 'both',
    handler: (e) => {
      if ((e as KeyboardEvent & { _handled?: boolean })._handled) return;
      // Cmd/Ctrl+Shift+G, until the user changes it → the Session Overview
      if (isShortcut('session-overview', e)) {
        e.preventDefault();
        toggleGridView();
        return;
      }
      // Session navigation: Previous and Next session, Cmd+Arrow. Arrows typed
      // into a text field or editor move its cursor instead.
      if (isTextEditingTarget(elementOf(e.target)) && isSessionNavKey(e) && !sessionStep(e)) return;
      handleSessionNavKey(e);
    },
  });
}

/** Warm up xterm.js renderer so first terminal open is fast. */
function warmUpTerminal(): void {
  setTimeout(() => {
    // R22a: becomes React in the next step.
    const warmEl = document.createElement('div');
    warmEl.style.cssText = 'position:absolute;left:-9999px;width:400px;height:200px;';
    appendToPageBody(warmEl);
    const warmTerm = new Terminal({ cols: 80, rows: 10 });
    const warmFit = new FitAddon();
    warmTerm.loadAddon(warmFit);
    warmTerm.open(warmEl);
    warmTerm.write(' ');
    requestAnimationFrame(() => {
      warmTerm.dispose();
      warmEl.remove();
    });
  }, 100);
}

/**
 * Runs the statements of app.js's lines 1362-1598 that are not declarations,
 * in order: the sidebar tab clicks, initGridObservers, the sidebar toggle and
 * resize, the keyboard shortcuts and the xterm.js warm-up timeout.
 */
export function startTabs(): void {
  queryAllInPage<HTMLElement>('.sidebar-tab').forEach((tab) => {
    tab.addEventListener('click', (event) => {
      if (!pressedInColumn(tab, event)) onTabClick(tab);
    });
  });

  // Plans & viewer helpers → views/plans/controller.tsx

  // Grid view → grid-view.js
  // Initialize grid observers now that DOM refs are ready
  initGridObservers();

  // JSONL viewer (renderJsonlText, formatDuration, makeCollapsible, renderJsonlEntry, showJsonlViewer) → jsonl-viewer.js

  // Stats view (loadStats, buildUsageSection, buildDailyBarChart, buildHeatmap, calculateStreak, buildStatsSummary) → stats-view.js

  // Files tab and its editor → files-view.js; files dropped on the sidebar → files-drop.js

  // Dialogs (resolveDefaultSessionOptions, forkSession, showNewSessionPopover,
  // showNewSessionDialog, showResumeSessionDialog, showAddProjectDialog, launchTerminalSession) → dialogs.js

  // --- The switches over the lists ---
  wireList();
  // --- Sidebar toggle ---
  wireCompactSidebar({ picked: pickedFrom });
  // --- Sidebar resize ---
  wireSidebarResize();
  // --- Keyboard shortcuts: the Session Overview, session navigation ---
  wireSessionShortcuts();

  warmUpTerminal();
}
