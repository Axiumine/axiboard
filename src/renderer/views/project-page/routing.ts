// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main area: which project view to show, the project's page around a session, the header
// height the terminal sits under (legacy projects-view.js, "Main area: which project view to show"
// to showProjectOverview). Calls between these functions, and to the rest of the page, are looked up
// when they run (shell-calls.ts, and shell-page.ts for the rest of the page), so a mocked or wrapped
// function is the one called.
import { commitListModel } from '../projects/list-model';
import { call, maybe, state } from './shell-page';
import { own } from './shell-calls';
import { asSession, mainEl, projectViewerEl, ui } from './shell-state';
import { present } from '../../../common/present';
import { projectForTab } from '../git-workspace/vcs-scope';
import { followVisit } from './project-visit';
import { redrawTrackCard } from './TrackCard';
import type { ShellProject, ShellSession } from './shell-state';
import { activeElementInPage, queryAllInPage } from '../sidebar/owner-document';
import { screenOpens } from '../../app/nav/note-screen';
import { app, el, openSessions, sessionMap } from '../../app/shell/state';

/** Hide every piece of project chrome. Called by hideAllViewers and the other openers. */
export function hideProjectChrome(): void {
  screenOpens();
  maybe.closeSessionOverview?.('page');
  const viewer = projectViewerEl();
  if (viewer) viewer.style.display = 'none';
  own.leaveWorking();
  followVisit();
}

/** Restore this project's own last view without relaunching a closed session. */
export function showRememberedProjectView(): void {
  const project = call.selectedProject();
  if (project) {
    const nav = call.projectNavigation(project);
    const tabMode = maybe.sessionsTabMode;
    if (nav.tab === 'session' && !app.gridViewActive && tabMode && tabMode(project) === 'cards') {
      maybe.showProjectCards(project);
      return;
    }
    const session = nav.tab === 'session' && !app.gridViewActive ? call.projectTabSession(project) : null;
    if (session) {
      call.showTabSession(session);
      return;
    }
    own.showProjectOverview();
    return;
  }
  call.hideAllViewers();
  el('placeholder').style.display = '';
}

/** The main area for the Projects tab: that project's remembered view. */
export function showProjectHome(): void {
  own.showRememberedProjectView();
}

/** Called when the user leaves the Projects tab, or the Sessions tab, which shows a project's page around its sessions. */
export function leaveProjectViews(): void {
  // A project's Cards (sessions-tab.js) belong to its page: they go with it.
  if (maybe.overviewProjectScope?.()) maybe.closeSessionOverview?.('page');
  const viewer = projectViewerEl();
  if (viewer) viewer.style.display = 'none';
  own.leaveWorking();
  followVisit();
}

/**
 * Re-render whatever project view is on screen (after loadProjects).
 *
 * A running session writes its transcript constantly and every write reaches
 * the renderer as projects-changed, so `reason: 'sessions'` means "only the
 * sessions moved". That patches the page in place instead of rebuilding it:
 * a full rebuild throws away the Plan tab, an open Add-todo field and any
 * inline edit several times a minute. A real project change (rename, attach,
 * brief or plan write) still re-renders the page.
 */
export function refreshProjectViews({ reason = 'project' }: { reason?: string } = {}): void {
  call.renderProjectList();
  // The Sessions tab shows a project's page too, around a session of the project (onSessionShown).
  if (app.activeTab !== 'projects' && app.activeTab !== 'sessions') return;
  const viewer = projectViewerEl();
  if (ui().working) refreshWorkingPage(reason);
  else if (viewer && viewer.style.display !== 'none') refreshShownPage(viewer, reason);
  call.updateProjectStatusDots();
}

/** The project of the session around which the working layout is; the selected one when that session has none. */
function workingProject(): ShellProject | null | undefined {
  const session = app.activeSessionId ? sessionMap().get(app.activeSessionId) : null;
  const info = call.projectForSession(session ? asSession(session) : null);
  // A stopped or closed session leaves the page header and the Session tab
  // in place, the way the Sessions tab keeps its list. The area under the
  // tabs shows whatever that tab would show: the placeholder, or the
  // terminal behind its exit banner.
  return info?.project || call.selectedProject();
}

/** The working layout: the header over the terminal is patched or drawn again, or the layout is left. */
function refreshWorkingPage(reason: string): void {
  const project = workingProject();
  if (!project) {
    own.leaveWorking();
    return;
  }
  if (reason === 'sessions') own.applySessionStatus(project);
  else own.renderOverview();
  own.ensureWorkingTerminalVisible(project);
}

/** The project page on screen, without a terminal under it. */
function refreshShownPage(viewer: HTMLElement, reason: string): void {
  const project = call.selectedProject();
  if (!project) {
    viewer.style.display = 'none';
    el('placeholder').style.display = '';
    followVisit();
  } else if (reason === 'sessions' || own.editingInPage()) own.applySessionStatus(project);
  else redrawKeepingFocus(viewer);
}

/** A save re-renders the page; keep the field the user is in. */
function redrawKeepingFocus(viewer: HTMLElement): void {
  const active = activeElementInPage();
  const focusId = active && viewer.contains(active) ? active.id : null;
  own.renderOverview();
  const again = focusId ? viewer.querySelector<HTMLElement>('#' + CSS.escape(focusId)) : null;
  if (again && again !== activeElementInPage()) again.focus();
}

/** The session whose terminal the working layout is to show; none when something else has the area under the page. */
function workingSessionId(): string | null {
  if (!ui().working || app.gridViewActive || state.activeTaskView() || !app.activeSessionId) return null;
  // The project's Cards hold the terminals (sessions-tab.js).
  if (maybe.isSessionOverviewOpen?.()) return null;
  // The transcript occupies the same content pane as the terminal.
  if (el('jsonlViewer').style.display !== 'none') return null;
  return app.activeSessionId;
}

/** The open terminal of a session of `project`, or of one the project's page remembers; none otherwise. */
function terminalOf(project: ShellProject, sessionId: string) {
  const entry = openSessions.get(sessionId);
  const session = sessionMap().get(sessionId) || entry?.session;
  const rememberedHere = call.projectNavigation(project).tab === 'session' && call.projectNavigation(project).sessionId === sessionId;
  if (!entry || (call.projectForSession(session ? asSession(session) : null)?.project.id !== project.id && !rememberedHere)) return null;
  return entry;
}

/** The working class of the main area and the page over the terminal, put back when something took them; true when one was. */
function repairPage(): boolean {
  let repaired = false;
  const main = mainEl();
  if (!main.classList.contains('project-working')) {
    main.classList.add('project-working');
    repaired = true;
  }
  const viewer = present(projectViewerEl(), 'project page');
  if (viewer.style.display === 'none') {
    viewer.style.display = 'flex';
    own.renderOverview();
    repaired = true;
  }
  return repaired;
}

/** The terminal area and the session's terminal in it, shown when they are not; true when one was put back. */
function repairTerminal(terminal: HTMLElement): boolean {
  let repaired = false;
  if (el('terminalArea').style.display === 'none') {
    el('terminalArea').style.display = '';
    repaired = true;
  }
  if (!terminal.classList.contains('visible')) {
    document.querySelectorAll('.terminal-container.visible').forEach((el) => el.classList.remove('visible'));
    terminal.classList.add('visible');
    repaired = true;
  }
  return repaired;
}

/** The terminal's own header in place of the placeholder. */
function showTerminalHeader(): void {
  el('placeholder').style.display = 'none';
  const header = document.getElementById('terminal-header');
  if (header && header.style.display === 'none') header.style.display = '';
}

/**
 * Project refreshes rebuild the page header, not the terminal. Keep the live
 * terminal as an explicit invariant anyway: another viewer can leave the
 * terminal area hidden, and a class lost during a surrounding re-render
 * otherwise produces a blank Session tab until the row is clicked again.
 */
export function ensureWorkingTerminalVisible(project: ShellProject, { refit = false }: { refit?: boolean } = {}): void {
  const sessionId = workingSessionId();
  if (!sessionId) return;
  const entry = terminalOf(project, sessionId);
  if (!entry) return;
  const pageRepaired = repairPage();
  const terminalRepaired = repairTerminal(entry.element);
  showTerminalHeader();
  // A repair can change the terminal's available geometry even when none of
  // its visibility classes changed. Refit on that path so xterm's canvas
  // cannot remain sized for the pre-project layout and look blank.
  if (pageRepaired || terminalRepaired || refit) call.fitAndScroll(entry);
}

/**
 * True while the user is typing a todo on the page. Neither input carries an
 * id, so the focus restore above cannot bring them back; nothing may rebuild
 * the page under them.
 */
export function editingInPage(): boolean {
  const active = activeElementInPage();
  if (!active || !projectViewerEl()?.contains(active)) return false;
  return active.classList.contains('ws-todo-input') || active.classList.contains('ws-todo-edit');
}

/** The tasks running in the project, on the Tasks button. */
function patchTaskBadge(viewer: HTMLElement, project: ShellProject): void {
  const running = call.runningTasksFor(project);
  const badge = viewer.querySelector<HTMLElement>('#ws-tasks .project-task-count');
  if (badge) {
    badge.textContent = running ? String(running) : '';
    badge.style.display = running ? '' : 'none';
  }
}

/** The Worktrees tab counts the sessions running in each worktree. */
function recountWorktrees(project: ShellProject): void {
  const tab = call.projectTab(project);
  const shown = projectForTab(project, tab);
  if ((tab === 'git' || tab === 'hg') && maybe.projectGitView?.(shown) === 'worktrees') maybe.applyWorktreeSessionCounts?.(shown);
}

/** Draw a track card of the Overview again when its sessions moved. */
function patchTrackCard(card: HTMLElement, project: ShellProject): void {
  const key = String(card.dataset.trackKey);
  const track = key === 'general' ? null : (project.tracks || []).find((t) => t.id === key);
  if (key !== 'general' && !track) return;
  const next = own.cardSessionKey(own.sessionsOfTrack(project, key));
  if (next === card.dataset.sessionKey) return;
  // A card of the Overview's tree is drawn again in place; one built on its own is replaced.
  if (!redrawTrackCard(card, { project, track: track ?? null })) card.replaceWith(own.buildTrackCard(project, track ?? null));
}

/**
 * Patch the project page for a session change: the header dot and task badge,
 * and any track card whose sessions moved. Everything else — the Overview's
 * other widgets, the Plan tab, the Files tab — is left alone, in the same
 * spirit as applyGitStatus. updateProjectStatusDots does the dots
 * themselves right after this.
 */
export function applySessionStatus(project: ShellProject): void {
  const viewer = projectViewerEl();
  if (!viewer) return;
  call.updateProjectHeaderStatus(project);
  patchTaskBadge(viewer, project);
  recountWorktrees(project);
  // Only the Overview tab shows sessions; the others do not care.
  if (call.projectTab(project) !== 'overview') return;
  for (const card of viewer.querySelectorAll<HTMLElement>('.tcard[data-track-key]')) patchTrackCard(card, project);
}

// --- Session hook: keep the project around the terminal ---

/**
 * Called at the end of showSession(). Opens the project's Session tab, or
 * leaves it. From the Sessions tab too: a project's session opens under its
 * project's header and tabs, and the sidebar stays on its list.
 */
export function onSessionShown(sessionId: string): void {
  if (app.activeTab !== 'projects' && app.activeTab !== 'sessions') return;
  if (app.gridViewActive) {
    own.leaveWorking();
    return;
  }
  const session = sessionMap().get(sessionId);
  const info = session && call.projectForSession(session);
  if (!session || !info) {
    own.leaveWorking();
    return;
  }
  own.enterWorking(info.project, asSession(session));
}

/** Messages use the working layout too, including sessions with no live PTY. */
export function onMessagesShown(session: ShellSession): void {
  if (app.activeTab !== 'projects' && app.activeTab !== 'sessions') return;
  const info = call.projectForSession(session);
  if (info) own.enterWorking(info.project, session);
}

/** Called by showTaskLog. A task log opens on the Session tab, under the project's header. */
export function onTaskLogShown(): void {
  if (app.activeTab !== 'projects') return;
  const project = call.selectedProject();
  if (!project) return;
  own.enterWorking(project, null);
}

/**
 * Show the Session tab: the page header and tabs stay, and the terminal (or
 * the messages, or a task log) fills the area under them.
 */
export function enterWorking(project: ShellProject, session: ShellSession | null): void {
  if (ui().selectedProjectId !== project.id) {
    ui().selectedProjectId = project.id;
    // The list is a React tree (D1): its rows read .selected from selectedProjectId when it renders.
    commitListModel();
  }
  if (session) {
    ui().trackByProject[project.id] = session.trackId || 'general';
    call.rememberProjectSession(project, session.sessionId);
    // A session shown on its own, or in its split: that is the tab's Terminal, unless the tab was left in Chat.
    if (maybe.sessionsTabMode?.(project) !== 'chat') maybe.setSessionsTabMode?.(project, 'terminal');
  } else {
    call.projectNavigation(project).tab = 'session';
  }
  call.saveProjectsUi();
  const wasWorking = ui().working;
  ui().working = true;
  mainEl().classList.add('project-working');
  const viewer = projectViewerEl();
  if (viewer) {
    viewer.style.display = 'flex';
    own.renderOverview();
    own.syncWorkingHeaderHeight();
  }
  // The drawers mark the session on screen.
  call.refreshProjectDrawers();
  // The Sessions tab's bar (sessions-tab.js).
  maybe.syncSessionsBar?.();
  if (!wasWorking) requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
}

/**
 * The terminal starts under the page header and tabs, whose height depends
 * on the folder chips. Measured, not guessed: a stale value would hide the
 * first terminal rows or leave a gap.
 */
let headerHeight = 0;

/** The measured header height (legacy `workingHeaderHeight`: other scripts read it, and may assign it). */
export const workingHeaderHeight = {
  get: (): number => headerHeight,
  set: (value: number): void => {
    headerHeight = value;
  },
};

export function syncWorkingHeaderHeight(): boolean {
  const viewer = projectViewerEl();
  if (!ui().working || !viewer || viewer.style.display === 'none') return false;
  const height = Math.round(viewer.getBoundingClientRect().height);
  if (!height || height === headerHeight) return false;
  headerHeight = height;
  mainEl().style.setProperty('--ws-head-h', `${height}px`);
  return true;
}

/** The terminal follows the header: refit it when the header grows or shrinks (projects-view.js did it as it loaded). */
export function observeProjectViewer(): void {
  const start = (): void => {
    const viewer = projectViewerEl();
    if (!viewer || typeof ResizeObserver !== 'function') return;
    new ResizeObserver(() => {
      if (own.syncWorkingHeaderHeight()) window.dispatchEvent(new Event('resize'));
    }).observe(viewer);
  };
  if (projectViewerEl() || document.readyState !== 'loading') start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
}

export function leaveWorking(): void {
  if (!ui().working) return;
  ui().working = false;
  mainEl().classList.remove('project-working');
  maybe.syncSessionsBar?.();
  requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
}

/** The Session tab as it was left: its Cards, or the open sessions when it remembers none (sessions-tab.js); false when it is neither. */
function showSessionsAsLeft(project: ShellProject): boolean {
  const tabMode = maybe.sessionsTabMode;
  if (!tabMode) return false;
  if (tabMode(project) === 'cards') {
    maybe.showProjectCards(project);
    return true;
  }
  if (call.projectTabSession(project) || !maybe.projectHasOpenSessions?.(project)) return false;
  if (tabMode(project) === 'chat') maybe.showProjectChat(project);
  else maybe.showProjectTerminal(project);
  return true;
}

/**
 * Open a tab of the selected project's page. The Session tab brings back the
 * session it remembers; any other tab leaves the session running behind it.
 */
export function showProjectTab(project: ShellProject, tab: string): void {
  if (tab !== 'session') {
    showPageTab(project, tab);
    return;
  }
  // Chat, Terminal or Cards, as the tab was left.
  if (showSessionsAsLeft(project)) return;
  const session = call.projectTabSession(project);
  if (session) {
    call.showTabSession(session);
    return;
  }
  // The Session tab can stay on screen for a task log with no session behind it.
  if (!ui().working) showPageTab(project, 'overview');
}

/** A tab other than Session: only the project's id is read. */
export function showPageTab(project: { id: string }, tab: string): void {
  call.setProjectTab(project, tab);
  const viewer = projectViewerEl();
  if (ui().working || !viewer || viewer.style.display === 'none') own.showProjectOverview();
  else own.renderOverview();
}

// --- Overview page ---

export function showProjectOverview(): void {
  const project = call.selectedProject();
  if (!project) return;
  call.rememberProjectOverview(project);
  own.leaveWorking();
  call.hideAllViewers();
  el('terminalArea').style.display = 'none';
  el('placeholder').style.display = 'none';
  queryAllInPage('.session-item.active').forEach((el) => el.classList.remove('active'));
  present(projectViewerEl(), 'project page').style.display = 'flex';
  own.renderOverview();
}
