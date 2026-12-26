// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- A project's Sessions tab: Chat, Terminal or Cards, and the bar under the tabs ---
// The tab (data-tab "session", named Sessions) shows the project's sessions in
// one of three ways, remembered per project for as long as the app runs (never
// on disk, never sent to the phone), as the rest of a project's navigation is:
//
//   Chat      the chat of the session in focus (views/chat, in #chat-view),
//             instead of the terminals; they stay alive behind it. A plain
//             terminal session has no chat: with one in focus the terminal
//             shows, the Chat button is disabled and its title says why;
//   Terminal  the session the tab remembers, alone or in its layout of panes
//             (tile-view.ts), each pane with the session's own header (the
//             default);
//   Cards     the Session Overview limited to the project (views/overview,
//             openSessionOverview({ projectId })), drawn under the same header.
//
// The bar (#sessions-bar) is the first row of #terminal-area and shows while the
// project's page is around its sessions (#main.project-working, tiles.css). It
// holds the switch, what makes sense for the view on screen (Terminal: Add to
// split; Chat: nothing; Cards: Sort and "Filter & view", the overview's own panel in a
// popover, and Re-sort), the Commands and Improve prompt buttons of the session
// in focus (the very ones of #terminal-header, moved here while the bar shows
// and put back after), and "Stop N running" for the project's sessions, after a
// confirmation.
//
// An open session of the project can be dragged into the split, from its row in
// the project's drawer or from a pane's header (session-drag.ts).
//
// This module holds the state and the bar; the switches between the views are in
// tab-switching.ts, the chat view in chat-sync.ts, the popover in view-popover.ts.
//
// This was the classic script sessions-tab.js (R18b). Its names are page globals only in the tests'
// worlds (testing/page-names/views/sessions-tab/sessions-tab.ts). installSessionsTab() registers what
// it did when the page was loaded (one DOMContentLoaded listener: the bar and
// the drag listeners). The bar's children are a live React root on
// #sessions-bar (SessionsBar.tsx), rendered again (sync) by refreshSessionsBar
// from the state this module keeps; the "Filter & view" popover is a React root
// on its .ax-view-popover (the panel's own root goes in its .ovp-in-bar). The
// session in focus's buttons are moved into the bar's .ax-session-tools and back
// as before (they are #terminal-header's, not this root's), and the drop hint
// (#session-drop-hint, an empty positioned box) is the element it was.
//
// Reached through one-line hooks guarded with typeof: enterWorking and
// leaveWorking (projects-view.js) call syncSessionsBar, updateProjectStatusDots
// calls refreshSessionsBar, showProjectTab and showRememberedProjectView ask
// sessionsTabMode, and renderOverview shows the tab while the project has open
// sessions (projectHasOpenSessions). The Overview calls leaveProjectCards and
// refreshSessionOverview; tile-view.ts calls startSessionDrag and
// sessionsTabUnavailable. Never in a project window or a session window.
//
// What it used as page globals it imports (R23, R23g): the app's state from
// app/shell/state.ts, the overview, the tile view and the shell's functions, and
// what the projects views and the project flows make at install, read when a
// function runs: projectsUi and the project helpers (selectedProject,
// projectForSession, projectTabSession, setProjectTab, sessionTitle) and the
// flows (runningWorkInProject, confirmStopWork, stopRunningWork). showSession is
// the terminal manager's chain (a session window and the overview wrap it).
// Calls between this module's own published functions go through `own` at call
// time, so one a test replaced runs.
import { createElement } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import * as SessionViewModel from '../../../../shared/src/session-view-model';
import type { OverviewPrefs } from '../overview/session-overview-model';
import { present } from '../../../common/present';
import { elementOf } from '../../ui/event-target';
import { mountIsland } from '../../app/mount';
import { refreshSidebar } from '../../app/shell/sidebar-controls';
import { showSession } from '../../terminal/terminal-manager';
import { app, el, projectWindow, sessionMap, sessionWindow } from '../../app/shell/state';
import { showContextMenu } from '../../ui/context-menu';
import { projectFlows } from '../project-flows/island';
import { projectHelpers, projectsUi } from '../projects/helpers-island';
import { closeSessionOverview, ensureOverviewPrefs, isSessionOverviewOpen, openSessionOverview, overviewAppliedPrefs, overviewProjectScope, refreshSessionOverview, setOverviewPrefs } from '../overview/overview';
import { getOverviewSearch, hideOverviewPanelIn, overviewPanel, showOverviewPanelIn, typeOverviewSearch } from '../overview/panel';
import { hideAllViewers } from '../plans/controller';
import { enterWorking, showProjectOverview } from '../project-page/routing';
import { activeElementInPage } from '../sidebar/owner-document';
import { tileIds } from '../tiles/tile-layout-model';
import { placeTileDrop, placeTileSplit, tileDropTargetAt, tileState } from '../tiles/tile-view';
import { SessionsBar, initialSessionsBarState } from './SessionsBar';
import type { SessionsBarActions, SessionsBarState, SessionsTabMode } from './SessionsBar';
import { chatHostSource, chatShown, syncChatView } from './chat-sync';
import { SESSION_DRAG_TYPE, listenForSessionDrags, sessionDragSources, sessionDropTargets } from './session-drag';
import type { DragHost, SessionDrop } from './session-drag';
import { openTabSessions } from './tab-sessions';
import { isShellSession, tabSwitching } from './tab-switching';
import type { SwitchHost } from './tab-switching';
import { viewPopover } from './view-popover';
import type { PopoverHost } from './view-popover';
import type { ProjectOrId, RunningWork, SessionsTabState, TabProject, TabSession } from './sessions-tab-types';

export { chatHostSource } from './chat-sync';
export { SESSION_DRAG_TYPE } from './session-drag';

// ---- What the projects views and the project flows make at install, read when a function runs ----

/** The project helpers as this tab calls them, typed with its projects and sessions (a page without one has none of it). */
interface TabHelpers {
  selectedProject?(): TabProject | null;
  projectForSession(session: TabSession | null | undefined): { project?: TabProject } | null;
  projectTabSession(project: TabProject): TabSession | null | undefined;
  setProjectTab(project: TabProject, tab: string): void;
  sessionTitle(session: TabSession | null | undefined): string;
}
const helpers = (): TabHelpers => projectHelpers();
const projectForSession = (session: TabSession | null | undefined): { project?: TabProject } | null => helpers().projectForSession(session);
const sessionTitle = (session: TabSession | null | undefined): string => helpers().sessionTitle(session);

/** The project flows as this tab calls them. */
interface TabFlows {
  runningWorkInProject?(project: TabProject): { sessions: TabSession[]; busy: TabSession[] };
  confirmStopWork(project: TabProject, running: RunningWork): Promise<boolean> | boolean;
  stopRunningWork(running: RunningWork): Promise<unknown> | unknown;
}
const flows = (): TabFlows => projectFlows();

// enterWorking's projects are the page's own: a method takes one for this tab's narrower shape.
const working: { enter(project: TabProject): void } = { enter: (project: Parameters<typeof enterWorking>[0]) => enterWorking(project, null) };

const inWorkingPage = (): boolean => !!(projectsUi() as { working?: unknown }).working;

// ---- Constants and state ----

export const SESSIONS_TAB_MODES: readonly SessionsTabMode[] = ['chat', 'terminal', 'cards'];
// The buttons of the session in focus that live in the bar while it shows, in their order.
export const SESSIONS_BAR_SESSION_BUTTONS = ['dictate-control', 'command-catalog-btn', 'prompt-improver-btn'];

export const sessionsTab: SessionsTabState = {
  modes: new Map(),
  bar: null,
  viewPopover: null,
  dragId: null,
  armedRow: null,
};

/** What the bar's React root shows (refreshSessionsBar updates it). */
let barState: SessionsBarState = initialSessionsBarState(null);

export function sessionsTabUnavailable(): boolean {
  // A real window difference: the tab is the main window's own (never a project window or a session window).
  return !!projectWindow() || !!sessionWindow();
}

export const sessionsTabProjectId = (projectOrId: ProjectOrId): string | null =>
  (typeof projectOrId === 'string' ? projectOrId : projectOrId?.id) || null;

/** How the project's Sessions tab shows its sessions: 'terminal' (the default), 'chat' or 'cards'. */
export function sessionsTabMode(projectOrId: ProjectOrId): SessionsTabMode {
  return sessionsTab.modes.get(String(own.sessionsTabProjectId(projectOrId))) || 'terminal';
}

export function setSessionsTabMode(projectOrId: ProjectOrId, mode: string): void {
  const id = own.sessionsTabProjectId(projectOrId);
  const known = SESSIONS_TAB_MODES.find(each => each === mode);
  if (!id || !known) return;
  sessionsTab.modes.set(id, known);
}

/** The project's open sessions: a live terminal, not archived, of this project. */
export function projectOpenSessions(project: TabProject | null | undefined): TabSession[] {
  if (!project) return [];
  const sessions: TabSession[] = [];
  for (const [id, entry] of openTabSessions()) {
    if (entry.closed) continue;
    const session = sessionMap().get(id) || entry.session;
    if (!session || session.archived) continue;
    if (projectForSession(session)?.project?.id === project.id) sessions.push(session);
  }
  return sessions;
}

/** renderOverview's: the tab is there while the project has an open session, even with none remembered. */
export function projectHasOpenSessions(project: TabProject | null | undefined): boolean {
  return own.projectOpenSessions(project).length > 0;
}

/** Whether the project's Cards are on screen. */
export function projectCardsOpen(projectOrId: ProjectOrId): boolean {
  const id = own.sessionsTabProjectId(projectOrId);
  return !!id && isSessionOverviewOpen() && overviewProjectScope() === id;
}

// ---- Switching (tab-switching.ts) ----

const switchHost: SwitchHost = {
  own: () => own,
  working: inWorkingPage,
  enterWorking: project => working.enter(project),
  openCards: project => {
    hideAllViewers();
    working.enter(project);
    openSessionOverview({ projectId: project.id });
  },
  closeCards: () => closeSessionOverview('session'),
  // showSession runs its chain (terminal-manager's hook: a session window and the overview wrap it).
  showSession: sessionId => { showSession(sessionId); },
  remembered: project => helpers().projectTabSession(project),
  showOverviewTab: project => {
    helpers().setProjectTab(project, 'overview');
    showProjectOverview();
  },
  projectIdOf: session => projectForSession(session)?.project?.id,
  chatShown,
};

const switches = tabSwitching(switchHost);

export const showProjectCards = (project: TabProject | null | undefined): void => switches.showProjectCards(project);
export const showProjectTerminal = (project: TabProject | null | undefined, sessionId: string | null = null): void => switches.showProjectTerminal(project, sessionId);
export const showProjectChat = (project: TabProject | null | undefined, sessionId: string | null = null): void => switches.showProjectChat(project, sessionId);
export const leaveProjectCards = (projectId: string | null, sessionId: string | null): void => switches.leaveProjectCards(projectId, sessionId);

// ---- The bar ----

/** What the bar's buttons do (the classic script's listeners). */
const barActions: SessionsBarActions = {
  onSegClick(e: ReactMouseEvent<HTMLDivElement>) {
    const mode = present(elementOf(e.target), 'pressed element').closest<HTMLElement>('button')?.dataset.mode;
    const project = own.sessionsBarProject();
    if (!mode || !project) return;
    if (mode === 'cards') own.showProjectCards(project);
    else if (mode === 'chat') own.showProjectChat(project);
    else if (mode === 'terminal') own.showProjectTerminal(project);
  },
  onAdd: anchor => own.showAddToSplitMenu(anchor),
  onSort: value => setOverviewPrefs({ sort: { by: value } }),
  onDir: () => setOverviewPrefs({ sort: { dir: ensureOverviewPrefs().sort.dir === 'asc' ? 'desc' : 'asc' } }),
  onView: anchor => own.toggleSessionsViewPopover(anchor),
  onResort: () => refreshSessionOverview({ resort: true }),
  onStop: () => { void own.stopProjectSessions(own.sessionsBarProject()); },
};

const barSearch = { read: () => getOverviewSearch()?.query || '', type: typeOverviewSearch };
/** The bar drawn as `barState` says (sync: callers read it right after). */
function renderSessionsBar(patch: Partial<SessionsBarState> = {}): void {
  barState = { ...barState, ...patch };
  const bar = sessionsTab.bar;
  if (bar) mountIsland(bar, createElement(SessionsBar, { state: barState, actions: barActions, search: barSearch }), { sync: true });
}

export function buildSessionsBar(): void {
  if (sessionsTab.bar || own.sessionsTabUnavailable()) return;
  const area = el('terminalArea');
  if (!area) return;
  // The root's container: React draws its children.
  const bar = document.createElement('div');
  bar.id = 'sessions-bar';
  area.insertBefore(bar, area.firstChild);
  sessionsTab.bar = bar;
  // The bar is a project's: "Folder or project" is its folder alone.
  const sortChoices = SessionViewModel.sortChoices(true);
  barState = initialSessionsBarState(sortChoices as SessionsBarState['sortChoices']);
  renderSessionsBar();
}

/** The project whose page is around its sessions now, or null. */
export function sessionsBarProject(): TabProject | null {
  if (!inWorkingPage()) return null;
  return helpers().selectedProject?.() ?? null;
}

/** The buttons of the session in focus: into the bar while it shows, back into #terminal-header after. */
export function placeSessionsBarButtons(inBar: boolean): void {
  const slot = sessionsTab.bar?.querySelector('.ax-session-tools');
  const controls = document.getElementById('terminal-header-controls');
  if (!slot || !controls) return;
  for (const id of SESSIONS_BAR_SESSION_BUTTONS) {
    const button = document.getElementById(id);
    if (!button) continue;
    if (inBar) {
      if (button.parentNode !== slot) slot.appendChild(button);
      continue;
    }
    if (button.parentNode === controls) continue;
    // Where #terminal-header has them: before the file browser's toggle (or Stop), in this order.
    const after = SESSIONS_BAR_SESSION_BUTTONS.slice(SESSIONS_BAR_SESSION_BUTTONS.indexOf(id) + 1)
      .map(other => document.getElementById(other)).find(node => node?.parentNode === controls);
    const before = after || document.getElementById('project-files-btn') || document.getElementById('terminal-stop-btn');
    controls.insertBefore(button, before && before.parentNode === controls ? before : null);
  }
}

/** enterWorking and leaveWorking's: the bar follows whether the project's page is around its sessions. */
export function syncSessionsBar(): void {
  if (own.sessionsTabUnavailable()) return;
  if (!sessionsTab.bar) own.buildSessionsBar();
  const project = own.sessionsBarProject();
  if (!project) {
    own.placeSessionsBarButtons(false);
    own.closeSessionsViewPopover();
    // The terminal area is not the project's page now (a session of no project, the Overview...): never the chat.
    syncChatView(false, null);
  }
  own.refreshSessionsBar();
}

// ---- The chat (chat-sync.ts) ----

/** The session in focus when it is one of the project's, else null. */
function focusedSessionOf(project: TabProject): TabSession | null {
  const id = app.activeSessionId;
  const session = id ? (sessionMap().get(id) || openTabSessions().get(id)?.session) : null;
  return session && projectForSession(session)?.project?.id === project.id ? session : null;
}

/** The bar as the project and the view on screen are now. Cheap: called on every status poll. */
export function refreshSessionsBar(): void {
  const bar = sessionsTab.bar;
  if (!bar) return;
  const project = own.sessionsBarProject();
  if (!project) return;
  // A button made after the bar showed (the catalog's, at a start) comes in too.
  own.placeSessionsBarButtons(true);
  const cards = own.projectCardsOpen(project);
  // Chat needs an agent: a plain terminal session in focus keeps the terminal (the mode stays remembered).
  const focused = focusedSessionOf(project);
  const chatOk = !!focused && !isShellSession(focused);
  const inChat = !cards && own.sessionsTabMode(project) === 'chat' && chatOk ? focused : null;
  bar.classList.toggle('ax-cards', cards);
  bar.classList.toggle('ax-chat', !!inChat);
  syncChatView(!!inChat, inChat?.sessionId ?? null);
  const mode: SessionsTabMode = cards ? 'cards' : inChat ? 'chat' : 'terminal';
  // With the cards open there is no session in focus to tell: Chat is there when one open session has an agent.
  const chatAvailable = cards ? own.projectOpenSessions(project).some(s => !isShellSession(s)) : chatOk;
  const patch: Partial<SessionsBarState> = {
    mode,
    chatDisabledReason: chatAvailable ? null : (cards || !focused
      ? 'No session with a coding agent is open in this project, so there is no chat to show'
      : 'A plain terminal session has no chat: open a session with a coding agent to see its chat'),
    addDisabled: own.addToSplitCandidates(project).length === 0,
  };
  let sortValue: string | null = null;
  if (cards) {
    const prefs = ensureOverviewPrefs();
    const sort = bar.querySelector('.ax-sort');
    if (activeElementInPage() !== sort) sortValue = prefs.sort.by;
    patch.dirAsc = prefs.sort.dir === 'asc';
    const active = own.sessionsViewChoicesOn(overviewAppliedPrefs());
    patch.badgeHidden = active === 0;
    patch.badgeText = String(active);
  } else {
    own.closeSessionsViewPopover();
  }
  const running = own.projectRunningSessions(project);
  patch.stopHidden = running.sessions.length === 0;
  patch.stopText = `Stop ${running.sessions.length} running`;
  renderSessionsBar(patch);
  // The Sort's value, left alone while the list is in focus (React does not hold it).
  if (sortValue !== null) present(bar.querySelector<HTMLSelectElement>('.ax-sort'), '.ax-sort').value = sortValue;
}

/** How many choices hide sessions or search them: the filters set, Include closed, a search. */
export function sessionsViewChoicesOn(prefs: OverviewPrefs): number {
  const f = prefs.filters;
  let n = Number(f.status !== 'all') + Number(f.pinned !== 'all') + Number(f.clis.length > 0)
    + Number(f.period !== 'any') + Number(!!f.place);
  if (prefs.includeClosed) n++;
  if (getOverviewSearch()) n++;
  return n;
}

// ---- Add to split ----

/** The project's open sessions that are not on screen in the Split: the one in focus and its layout's panes. */
export function addToSplitCandidates(project: TabProject | null | undefined): TabSession[] {
  if (!project || own.projectCardsOpen(project)) return [];
  const focused = app.activeSessionId;
  const focusedSession = focused ? (sessionMap().get(focused) || openTabSessions().get(focused)?.session) : null;
  if (!focused || !focusedSession || projectForSession(focusedSession)?.project?.id !== project.id) return [];
  const shown = new Set([focused]);
  const tree = tileState.tree;
  if (tree && tileIds(tree).includes(focused)) for (const id of tileIds(tree)) shown.add(id);
  return own.projectOpenSessions(project).filter(s => !shown.has(s.sessionId) && !openTabSessions().get(s.sessionId)?.shadow);
}

export function showAddToSplitMenu(anchor: Element): void {
  const project = own.sessionsBarProject();
  const target = app.activeSessionId;
  const items = own.addToSplitCandidates(project).map(session => ({
    label: sessionTitle(session),
    onClick: () => { placeTileSplit(present(target, 'session in focus'), session.sessionId); },
  }));
  if (!items.length) return;
  showContextMenu(items, { anchor });
}

// ---- Stop N running ----

/** The project's running sessions, mid-turn ones marked; never its tasks (the header's Tasks has those). */
export function projectRunningSessions(project: TabProject | null | undefined): RunningWork {
  const work = project ? flows().runningWorkInProject?.(project) : undefined;
  if (!work) return { sessions: [], tasks: [], busy: [] };
  return { sessions: work.sessions, tasks: [], busy: work.busy };
}

export async function stopProjectSessions(project: TabProject | null | undefined): Promise<void> {
  const running = own.projectRunningSessions(project);
  if (!project || !running.sessions.length) return;
  if (!await flows().confirmStopWork(project, running)) return;
  await flows().stopRunningWork(running);
  refreshSidebar();
  own.refreshSessionsBar();
}

// ---- Filter & view (view-popover.ts) ----

const popoverHost: PopoverHost = {
  state: sessionsTab,
  own: () => own,
  markBarView: open => renderSessionsBar({ viewOpen: open }),
  panel: {
    available: () => typeof overviewPanel().showOverviewPanelIn === 'function',
    show: at => showOverviewPanelIn(at),
    hide: from => hideOverviewPanelIn(from),
  },
};

const popover = viewPopover(popoverHost);

export const toggleSessionsViewPopover = (anchor: HTMLElement): void => popover.toggleSessionsViewPopover(anchor);
export const onSessionsViewOutside = (e: Event): void => popover.onSessionsViewOutside(e);
export const onSessionsViewKey = (e: KeyboardEvent): void => popover.onSessionsViewKey(e);
export const closeSessionsViewPopover = (): void => popover.closeSessionsViewPopover();

// ---- Drag a session into the split (session-drag.ts) ----

const dragHost: DragHost = {
  state: sessionsTab,
  own: () => own,
  projectIdOf: session => projectForSession(session)?.project?.id,
  sessionTitle,
  targetAt: element => tileDropTargetAt(element),
  drop: (targetId, id, side) => placeTileDrop(targetId, id, side),
};

const sources = sessionDragSources(dragHost);
const targets = sessionDropTargets(dragHost);

export const canDropSession = (id: string | null | undefined, targetId: string | null | undefined): boolean => sources.canDropSession(id, targetId);
export const startSessionDrag = (e: DragEvent, id: string | null | undefined): void => sources.startSessionDrag(e, id);
export const armSessionRowDrag = (e: MouseEvent): void => sources.armSessionRowDrag(e);
export const disarmSessionRowDrag = (): void => sources.disarmSessionRowDrag();
export const onSessionRowDragStart = (e: DragEvent): void => sources.onSessionRowDragStart(e);
export const sessionDropHint = (): HTMLElement => targets.sessionDropHint();
export const hideSessionDropHint = (): void => targets.hideSessionDropHint();
export const sessionDropAt = (e: DragEvent): SessionDrop | null => targets.sessionDropAt(e);
export const isSessionDragOverTerminals = (e: DragEvent): boolean => targets.isSessionDragOverTerminals(e);
export const onSessionDragPass = (e: DragEvent): void => targets.onSessionDragPass(e);
export const onSessionDragOver = (e: DragEvent): void => targets.onSessionDragOver(e);
export const onSessionDrop = (e: DragEvent): void => targets.onSessionDrop(e);
export const endSessionDrag = (): void => targets.endSessionDrag();
export const onSessionDragLeaveWindow = (e: DragEvent): void => targets.onSessionDragLeaveWindow(e);

/** What the classic script did on DOMContentLoaded: the bar, and the drag listeners. */
export function onSessionsTabPageReady(): void {
  if (own.sessionsTabUnavailable()) return;
  own.buildSessionsBar();
  // The listeners call the module's functions through `own`, as the classic script's called its own page globals.
  listenForSessionDrags(own);
}

// ---- The page globals of the tests' worlds (testing/page-names) ----

/** Every function the classic script declared, as the page global it was. */
const functions = {
  sessionsTabUnavailable, sessionsTabProjectId, sessionsTabMode, setSessionsTabMode, projectOpenSessions,
  projectHasOpenSessions, projectCardsOpen, showProjectCards, showProjectTerminal, showProjectChat, leaveProjectCards, buildSessionsBar,
  sessionsBarProject, placeSessionsBarButtons, syncSessionsBar, refreshSessionsBar, sessionsViewChoicesOn,
  addToSplitCandidates, showAddToSplitMenu, projectRunningSessions, stopProjectSessions, toggleSessionsViewPopover,
  onSessionsViewOutside, onSessionsViewKey, closeSessionsViewPopover, canDropSession, startSessionDrag,
  sessionDropHint, hideSessionDropHint, sessionDropAt, isSessionDragOverTerminals, onSessionDragPass,
  onSessionDragOver, onSessionDrop, endSessionDrag, onSessionDragLeaveWindow, armSessionRowDrag,
  disarmSessionRowDrag, onSessionRowDragStart,
};

type SessionsTabPage = typeof functions;

/** The functions the calls between them go through: a test's world replaces one by assigning its name (testing/page-names). */
const own: SessionsTabPage = { ...functions };

/** The constants and the state object the classic script declared (SESSIONS_BAR_HTML is SessionsBar.tsx now). */
const constants = { SESSIONS_TAB_MODES, SESSIONS_BAR_SESSION_BUTTONS, sessionsTab, SESSION_DRAG_TYPE, chatHostSource };

/** What the tests' page names publish (testing/page-names/views/sessions-tab/sessions-tab.ts): the functions, the table the calls between them go through, and the constants. */
export const sessionsTabPage = { functions, calls: own, constants };

/** What sessions-tab.js did when it loaded: its DOMContentLoaded listener. */
export function installSessionsTab(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined' || !window.api) return;
  document.addEventListener('DOMContentLoaded', () => onSessionsTabPageReady(), { once: true });
}
