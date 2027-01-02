// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The islands entry of index.html (out/renderer/islands-index.js, built by Vite
// since R24: the page's one module script, run once the page is parsed, after
// the head's theme script). It installs window.__ax, the page's islands and
// shell, then the editor the page's own tags loaded until R24
// (app/install-page-vendors.ts). No module publishes page globals: each imports what it
// uses (testing/page-names gives the tests the old names).
import { installBridge } from '../state/bridge';
import { installLegacyPrimitives } from '../ui/legacy-primitives';
import { windowPinAtLoad } from '../ui/tool-window';
import { installPageVendors } from '../app/install-page-vendors';
import { selectProject } from '../views/projects/drawers-render';
import { withReveal } from '../views/sidebar/reveal';

import { installCommandsIsland } from '../views/commands/island';
import { installPromptImproverIsland } from '../views/prompt-improver/island';
import { installStarIsland } from '../views/star/island';
import { installEnvTab } from '../views/project-env/env-island';
import { installRemoteAccessIsland } from '../views/remote-access/island';
import { installRepoWebLinks } from '../views/project-env/island';
import { installSettingsIsland } from '../views/settings/island';
import { installGenUiDialog } from '../views/genui/island';
import { installStatsIsland } from '../views/stats/island';
import { installProcessViewerIsland } from '../views/task-manager/island';
import { installWebPagePanel } from '../views/web/island';
import { installGitWorkspace } from '../views/git-workspace/workspace';
import { installGitChanges } from '../views/git-changes/island';
import { installPullRequestsIsland } from '../views/pull-requests/island';
import { installRepoTabs, installWorktreesTab } from '../views/worktrees/island';
import { installActionsIsland } from '../views/actions/island';
import { installGitlabIsland } from '../views/gitlab/island';
import { installIssuesIsland } from '../views/issues/island';
import { installKnowledgeIsland } from '../views/knowledge/island';
import { installTerminals } from '../terminal';
import { installProjectFlows } from '../views/project-flows/island';
import { installNewProjectDialog } from '../views/new-project/island';
import { installDialogs } from '../views/dialogs/island';
import { installSchedulesIsland } from '../views/schedules/island';
import { installViewer } from '../views/viewer/install';
import { installGitGraph } from '../views/git-graph/island';
import { installGitGraphParts } from '../views/git-graph/parts-island';
import { installTranscript } from '../views/transcript/install';
import { installStoppedSession } from '../views/stopped-session/install';
import { installPlans } from '../views/plans/install';
import { installTaskRunner } from '../views/task-runner/task-runner';
import { installTileView } from '../views/tiles/tile-view';
import { installProjectHelpers } from '../views/projects/helpers-island';
import { installProjectList } from '../views/projects/list-island';
import { installFiles, installNotePanel } from '../views/files/install';
import { installFilePanel } from '../views/files/file-panel-install';
import { installProjectFilesTab } from '../views/project-files/island';
import { installProjectFilesSearch } from '../views/project-files/search-island';
import { installOverviewDock } from '../views/overview/dock';
import { installOverviewPanel } from '../views/overview/panel';
import { installOverviewGrid } from '../views/overview/grid-island';
import { installSessionOverview } from '../views/overview/overview';
import { chatHostSource, installSessionsTab } from '../views/sessions-tab/sessions-tab';
import { chatModeSource } from '../views/chat/chat-insert';
import { isInChatMode, showChat } from '../views/chat/chat-mode';
import { installSessionWindow } from '../views/session-window/session-window';
import { installSessionWindowHost } from '../views/session-window/host';
import { installSidebarSessions } from '../views/sidebar/sessions-install';
import { installTabFigures } from '../views/sidebar/TabFigures';
import { installAgentProfiles } from '../views/agent-profiles/install';
import { installNotifications } from '../views/notifications/install';
import { installAgentSetup } from '../views/agent-setup/install';
import { installSessionChanges } from '../views/session-changes/install';
import { installConfirmations } from '../views/confirmations/install';
import { installNeeds } from '../views/needs/install';
import { installStartPage } from '../views/start-page/install';
import { installDictation } from '../views/listening/install';
import { installSidebarWindow } from '../views/sidebar/install';
import { installChosenRemotes } from '../views/git-workspace/follow-remotes';
import { installProjectPage } from '../views/project-page/install';
import { installSessionMap } from '../views/session-map/install';
import { installNav } from '../app/nav/install';
import { installShortcuts } from '../app/shortcuts/install';
import { installNoteProject } from '../app/nav/note-project';
import { installAppContainers, installAppShell } from '../app/shell/install';
import { installDevBridge } from '../app/dev-bridge';
import { step } from '../app/step';
import { wirePage } from '../app/wire';

step('installBridge', () => {
  installBridge();
});
// What modules that must not import each other are given of one another (app/wire/), before any install calls them.
step('wirePage', wirePage);
// R22a: the page's containers (index.html's markup until R22a: app/shell/Containers.tsx), rendered at once, before any
// install looks an element up.
step('installAppContainers', () => {
  installAppContainers();
});
// R22a: the app shell (was legacy/app.js): its modules (app/shell/) import what they use, state.ts too, and what the script
// ran at its top level runs on the page's FIRST DOMContentLoaded listener, registered here before any other install
// registers one (the old app.js ran before every DOMContentLoaded listener, and the wrappers of session-window, overview and
// project-window wrap its functions there).
step('installAppShell', () => {
  installAppShell();
});

// R1: the Stats view and the Task Manager (loadStats, openProcessViewer, closeProcessViewer).
step('installStatsIsland', () => {
  installStatsIsland();
});
step('installProcessViewerIsland', () => {
  installProcessViewerIsland();
});
// R2: the Commands palette and the Improve prompt window (initCommandCatalog, openCommandPalette, initPromptImprover…).
step('installCommandsIsland', () => {
  installCommandsIsland();
});
step('installPromptImproverIsland', () => {
  installPromptImproverIsland();
});
// R5: the Settings page (openSettingsViewer, closeSettingsViewer, openLicensesDialog).
step('installSettingsIsland', () => {
  installSettingsIsland();
});
// The Generative UI dialog's host (openGenUiDialog), once per page: the main window and the session windows.
step('installGenUiDialog', () => {
  installGenUiDialog();
});
// The box under the projects list that asks for a star on GitHub.
step('installStarIsland', () => {
  installStarIsland();
});
// R14: the repository page button of the folder chips and the folder groups.
step('installRepoWebLinks', () => {
  installRepoWebLinks();
});
// R6: mobile app access (the phone button of the sidebar header and its dialog).
step('installRemoteAccessIsland', () => {
  installRemoteAccessIsland();
});
// R14: the Preload tab of a project page (renderEnvTab).
step('installEnvTab', () => {
  installEnvTab();
});
// R3: a pull request's page in a panel (openWebPagePanel).
step('installWebPagePanel', () => {
  installWebPagePanel();
});
// R11: the Git workspace shell and its shared helpers (gitTabState, projectGitView,
// renderProjectGitWorkspace, gitDiffLines, buildGitChangeTree, gitTreeRows, gitChangesConfirm…),
// the Changes view (renderProjectGitTab, gitChangesRefreshAfterCommit) and Commit Staged Changes
// (openCommitDialog, registerCommitInputAction, the Write commit message button).
step('installGitWorkspace', () => {
  installGitWorkspace();
});
step('installGitChanges', () => {
  installGitChanges();
});
step('installChosenRemotes', () => {
  installChosenRemotes();
});
// RF2: the UI primitives out of projects-view.js (showContextMenu and its helpers, the
// openCtxMenu global, showPromptDialog, bindScrollingTabs, addScrollArrows).
step('installLegacyPrimitives', () => {
  installLegacyPrimitives();
});
// R7: the repository tabs of the Git views (gitRepoTabsHtml, gitWireRepoTabs, gitRepoColors…,
// legacy git-repo-tabs.js) and the Worktrees tab (renderProjectWorktreesTab,
// applyWorktreeSessionCounts, its dialogs and actions, legacy project-worktrees-view.js).
step('installRepoTabs', () => {
  installRepoTabs();
});
step('installWorktreesTab', () => {
  installWorktreesTab();
});
// R8: the Actions view of the Git tab (renderProjectActionsTab, openActionsRun).
step('installActionsIsland', () => {
  installActionsIsland();
});
step('installIssuesIsland', () => {
  installIssuesIsland();
});
step('installGitlabIsland', () => {
  installGitlabIsland();
});
// R10a/R10b: the Pull Requests tab of the Git workspace (renderProjectPullRequestsTab) and the
// helpers the Actions tab borrows from it (prTabState, prSavedRemote, prOpenCheckMenu…).
step('installPullRequestsIsland', () => {
  installPullRequestsIsland();
});
// RF5: the terminals (terminal-gpu's session re-key subscriptions and terminal-manager's fit hand-over and
// unload listener), the modules the rest of the renderer imports, and the TerminalRegistry that <TerminalSlot> uses.
step('installTerminals', () => {
  installTerminals();
});
// R16: the project flows (promptNewTrack ... removeProjectFlow: rename, attach, detach, delete track, stop all, mark done,
// snooze, remove project) and their dialogs, from legacy projects-view.js.
step('installProjectFlows', () => {
  installProjectFlows();
});
// R16: the New project dialog (showNewProjectDialog, slugifyClient), from legacy projects-view.js.
step('installNewProjectDialog', () => {
  installNewProjectDialog();
});
// R16: the session dialogs and launch helpers (showNewSessionDialog, showResumeSessionDialog, showAddProjectDialog,
// showNewSessionPopover, launchTerminalSession, openRawTerminalSession, forkSession, resolveDefaultSessionOptions,
// runtimeLabel) and the session config form, from legacy dialogs.js and session-config-form.js.
step('installDialogs', () => {
  installDialogs();
});
// R16: the scheduled tasks (loadSchedules ... showScheduleDialog, schedule-due) and the New squad dialog
// (showSquadDialog), from legacy schedules.js and squad-dialog.js.
step('installSchedulesIsland', () => {
  installSchedulesIsland();
});
// R4: the viewers (ViewerPanel, createViewerToolbar, EditorTabs, JsonReader, openUnsupportedFile,
// the file entry menu…, legacy viewer-panel.js, viewer-toolbar.js, editor-tabs.js, json-reader.js, file-actions.js).
step('installViewer', () => {
  installViewer();
});
// R12a: the Git Graph tab (renderProjectGitGraphTab and every global of the legacy
// project-git-graph-view.js, git-graph-render.js and git-graph-layout.js's computeGitGraphLayout).
step('installGitGraph', () => {
  installGitGraph();
});
// R12b: the Git Graph dialogs, menus, settings drawer and compare view (gitGraphOpenDialog,
// gitGraphConfirmDestructive, gitGraphShow*Dialog, gitGraphBuild*Menu, gitGraphShowContextMenu,
// gitGraphRenderSettingsDrawer, gitGraphRenderCompareView, GG_COMPARE_MAX…; legacy
// git-graph-{compare,dialogs,menus,settings}.js).
step('installGitGraphParts', () => {
  installGitGraphParts();
});
// R15: the Plans tab (loadPlans, setPlansSearchMatch, openPlan, hideViewerPanels, hideAllViewers, hidePlanViewer…
// and currentPlanFilename…, legacy plans-memory-view.js and plans-list.js); its controls bind once the body is parsed.
step('installPlans', () => {
  installPlans();
});
// R15: the message viewer and the stopped session panel (createMessageSearch, openJsonlViewer, showJsonlViewer,
// renderJsonlEntries, renderJsonlText, jsonlSearch; selectSession, showStoppedSession, stoppedSessionShown,
// syncStoppedSession, hideStoppedSession, loadEarlierMessages; legacy message-search.js, jsonl-viewer.js and
// stopped-session.js); the find shortcut binds here, with no lookup of a body element.
step('installTranscript', () => {
  installTranscript();
});
step('installStoppedSession', () => {
  installStoppedSession();
});
// R17: the Session tab's split panes (tile-view.js: tileState, tileStore, mountTileTree, createTilePane, syncTileLayout, focusTilePane, the pane keys and #terminal-header's buttons...).
step('installTileView', () => {
  installTileView();
});
// R17: the project tasks (task-runner.js: the task buttons, showTaskPopover, the task log view, applyTaskRun, hydrateProjectTasks, restoreActiveTaskView, tasksByPath, activeTaskView...).
step('installTaskRunner', () => {
  installTaskRunner();
});
// R9: the Node Knowledge tab (renderKnowledgeTab, knOpenImpact…, legacy project-knowledge-*.js).
step('installKnowledgeIsland', () => {
  installKnowledgeIsland();
});
// R20a: the Projects view's state and helpers (projectsUi, PICONS, the project tree helpers, buildSessionRow,
// the status dots...) from legacy projects-view.js, and the session launch helpers of legacy session-launches.js.
step('installProjectHelpers', () => {
  installProjectHelpers();
});
// R20a: the sidebar's project list, drawers, order dragging and menus (renderProjectList, refreshProjectDrawers, selectProject,
// projectMenuItems, sessionMenuItems...) from legacy projects-view.js.
step('installProjectList', () => {
  installProjectList();
});
// R13b: the sidebar's Files tab (loadFiles, renderFiles, restoreFilesEditor, openFileHere, openFileInWindow, openDroppedFiles,
// applyFilesViewFileAction; legacy files-view.js and files-list.js) and the project note panel (openProjectNote,
// renderNoteWindow; legacy note-panel.js); the tab's controls bind once the body is parsed.
step('installFiles', () => {
  installFiles();
});
step('installNotePanel', () => {
  installNotePanel();
});
// R13b: the session file panel (initFilePanel, switchPanel, openFileInPanel, rekeyFilePanelState, setSessionMcpActive,
// toggleProjectBrowser, fileTabsKey, canManageBrowserEntry, applyBrowserFileAction and the accessors filePanelState and
// currentPanelSessionId; legacy file-panel.js); the shell (status-bar.ts) builds the panel with initFilePanel() once the body is parsed.
step('installFilePanel', () => {
  installFilePanel();
});
// R13a: the project page's Files tab (renderFilesTab, the tree, its menus and actions, the Timeline,
// legacy project-files-view.js) and its text search (openFilesSearch, renderFilesSearch, the
// Cmd/Ctrl+Shift+F/H/E shortcut, legacy project-files-search.js).
step('installProjectFilesTab', () => {
  installProjectFilesTab();
});
step('installProjectFilesSearch', () => {
  installProjectFilesSearch();
});
// R18a: the Session Overview's panel (session-overview-panel.js: the page's controls, showOverviewTab, refreshOverviewTab, the search and what it leaves out, showOverviewNewSession...); it listens at DOMContentLoaded, as it did.
step('installOverviewPanel', () => {
  installOverviewPanel();
});
// R18a: the Session Overview's dock (session-overview-dock.js: dockInOverview, overviewDock, saveOverviewDock, mountOverviewDock, drawOverviewDock, overviewSplitMenuItems, ovDock...); its re-key and busy-state listeners are registered here, before the app shell's.
step('installOverviewDock', () => {
  installOverviewDock();
});
// R18a: the Session Overview page itself (session-overview.js: openSessionOverview, closeSessionOverview, toggleSessionOverview, refreshSessionOverview, setOverviewPrefs, ovState, selectOverviewCard, overviewFocus, onAppRestored, overviewPrefs, overviewScope, sessionOverviewReady, overviewLifecycle...); its DOMContentLoaded listener (the saved choices, the showSession wrapper) is registered here, before project-window.js's and session-window.js's, and leaves those windows alone.
step('installSessionOverview', () => {
  installSessionOverview();
});
// R20b: the project page shell (legacy projects-view.js from "Main area" to the end, and project-window.js): the main area's
// routing and session hooks, the Overview page and its tabs (Plan, Todos, Settings), folder git state, track cards,
// the Move popover, a project's tab in a window of its own (PROJECT_WINDOW, PROJECT_WINDOW_RUN...). Installed after the
// Overview and before R18b's installs, so its DOMContentLoaded wrap (project windows) comes where project-window.js's tag put it:
// after the Overview's, before session-overview-closed/groups/pan's, sessions-tab's and session-window.js's.
step('installProjectPage', () => {
  installProjectPage();
});
// The session map: over the page, or all of it in a window of its own (views/session-map).
step('installSessionMap', () => {
  installSessionMap();
});
// What the widgets of a project's Overview open and change (views/overview/actions.ts).
step('installOverviewGrid', () => {
  installOverviewGrid();
});
// R18b: a project's Sessions tab (sessions-tab.js: sessionsTabMode, showProjectCards, showProjectTerminal, showProjectChat, leaveProjectCards, syncSessionsBar, refreshSessionsBar, startSessionDrag, sessionsTab...); it builds #sessions-bar and registers the drag listeners at DOMContentLoaded, as it did.
step('installSessionsTab', () => {
  installSessionsTab();
});
// The Sessions tab's Chat mode: the chat host (views/chat/chat-host) is its own chunk, loaded when Chat first shows.
chatHostSource.load = () => import('../views/chat/chat-host');
// Insert from the Commands window of its own brings the chat of a session in Chat mode on screen.
chatModeSource.holds = isInChatMode;
chatModeSource.show = showChat;
// R19: a session in a window of its own (session-window.js: SESSION_WINDOW, body.session-window, muteTerminalInput,
// beginTerminalReplay/endTerminalReplay, startSessionWindow, the relays to the main window, adoptMovedSession...): the
// terminal-replayed listener in every window; in a session window its window.api listeners, and at DOMContentLoaded it
// wraps the chains of launchNewSession, openRawTerminalSession, showSession and navigateSession (it replaced them on window).
step('installSessionWindow', () => {
  installSessionWindow();
});
// R19: the main window's side (session-window-host.js: popOutSession, sessionWindowMenuItems, markPoppedOut and the
// placeholder, bringBackSession, reattachHere, runForSessionWindow...); its listeners only in the main window.
step('installSessionWindowHost', () => {
  installSessionWindowHost();
});
// R21: the Sessions tab's list (sidebar.js, session-list.js, search-results.js: renderProjects, renderFlatSessions, isSessionRunning,
// archiveFolderSessions, hideWorktree, the star helpers, the pure list and search functions, and the sidebarSearchShown accessor);
// SESSION_STATUS_FILTERS and SESSION_PIN_FILTERS are made from SessionViewModel when first read.
step('installSidebarSessions', () => {
  installSidebarSessions();
});
// R22a: the mouse's back button (noteScreen, the NavBack history; legacy nav-history.js and nav-back.js). It reads
// the window's mode (app/shell/window-mode.ts, the old PROJECT_WINDOW and SESSION_WINDOW) when it installs, as the script did when it loaded; before installSidebarWindow, which stays last.
step('installNav', () => {
  installNav();
});
// Each project's note shows only while that project is in front.
step('installNoteProject', () => {
  installNoteProject();
});
// The keyboard shortcuts of Settings › Shortcuts (app/shortcuts): those no other part of the page listens to.
step('installShortcuts', () => {
  installShortcuts();
});
// The notification center: its bell in the sidebar's strip and the bubble it opens.
step('installNotifications', () => {
  installNotifications();
});
// The dialog of a project's agent setup, opened by the warning's notification.
step('installAgentSetup', () => {
  installAgentSetup();
});
// Which sessions changed something in Axiboard, for their menus, and what a session shows with open_in_axiboard.
step('installSessionChanges', () => {
  installSessionChanges();
});
// The questions of sessions that wait for the user's yes or no.
step('installConfirmations', () => {
  installConfirmations();
});
// “Needs you”, first in the sidebar, and the start page of the main area with no session.
step('installNeeds', () => {
  installNeeds();
});
step('installStartPage', () => {
  installStartPage();
});
// Dictation: the microphone in the terminal's header, and the words that could not go where they were meant to.
step('installDictation', () => {
  installDictation();
});
// The Agents tab: its list in the sidebar and its page in the main area.
step('installAgentProfiles', () => {
  installAgentProfiles();
});
// The numbers on the icons of the sidebar's strip, once the shell has drawn the icons.
step('installTabFigures', () => {
  installTabFigures();
});
// R21: the sidebar in two windows (sidebar-bridge.js, files-drop.js, sidebar-tips.js, sidebar-undock.js): the page's
// sidebarBridge, made here, after every other install, where sidebar-bridge.js's tag was (the same listeners mirrored);
// at DOMContentLoaded, before its other listeners (where the three scripts ran last): the drop zone, the tab tooltips,
// the detach/attach buttons, the rail, the openers' wrap and the detach a previous run left. Keep it LAST.
step('installSidebarWindow', () => {
  installSidebarWindow();
});
// The pin of the window's #tool-window-pin (what tool-window.js ran when it loaded; index.html has none: it finds none).
step('windowPinAtLoad', () => {
  windowPinAtLoad();
});
// R24: what the page's vendor tags loaded after this bundle's: the editor (codemirror-bundle.js), in the registry
// the views ask (xterm, DOMPurify, marked and the JSONC parser are imported where they are used).
step('installPageVendors', () => {
  installPageVendors({ selectProject: withReveal('selectProject', selectProject) });
});
// R23g: window.__ax.dev, the shell's state and the actions the run-desktop skill and the boot check drive.
step('installDevBridge', () => {
  installDevBridge();
});
