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
// the project's drawer or from a pane's header (the end of this file).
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
import { elementOf, nodeOf } from '../../ui/event-target';
import { mountIsland, unmountIsland } from '../../app/mount';
import { refreshSidebar } from '../../app/shell/sidebar-controls';
import { showSession } from '../../terminal/terminal-manager';
import { app, el, openSessions, projectWindow, sessionMap, sessionWindow } from '../../app/shell/state';
import { showContextMenu } from '../../ui/context-menu';
import { projectFlows } from '../project-flows/island';
import { projectHelpers, projectsUi } from '../projects/helpers-island';
import { appendToPageBody, placeOverlay } from '../../ui/overlay-target';
import { closeSessionOverview, ensureOverviewPrefs, isSessionOverviewOpen, openSessionOverview, overviewAppliedPrefs, overviewProjectScope, refreshSessionOverview, setOverviewPrefs } from '../overview/overview';
import { getOverviewSearch, hideOverviewPanelIn, overviewPanel, showOverviewPanelIn, typeOverviewSearch } from '../overview/panel';
import { hideAllViewers } from '../plans/controller';
import { enterWorking, showProjectOverview } from '../project-page/routing';
import { activeElementInPage, listenOnBothWindows } from '../sidebar/owner-document';
import { tileDropRect, tileDropSide, tileIds } from '../tiles/tile-layout-model';
import { placeTileDrop, placeTileSplit, tileDropTargetAt, tileState } from '../tiles/tile-view';
import { SessionsBar, SessionsViewPopover, initialSessionsBarState } from './SessionsBar';
import type { SessionsBarActions, SessionsBarState, SessionsTabMode } from './SessionsBar';

// ---- Types ----

interface TabSession { sessionId: string; archived?: number | boolean; [key: string]: unknown }
interface TerminalEntry {
  session?: TabSession;
  closed?: boolean;
  shadow?: unknown;
}
interface TabProject { id: string; name: string; [key: string]: unknown }
type ProjectOrId = TabProject | string | null | undefined;
interface RunningWork {
  sessions: TabSession[];
  tasks: never[];
  busy: TabSession[];
}
interface Rect { x: number; y: number; width: number; height: number }
interface ViewPopover {
  pop: HTMLElement;
  panel: HTMLElement;
  anchor: HTMLElement;
}

/** The tab's state, as the classic script's object (other code and tests read it). */
interface SessionsTabState {
  modes: Map<string, SessionsTabMode>; // projectId -> 'chat' | 'terminal' | 'cards'
  bar: HTMLElement | null; // #sessions-bar once built
  viewPopover: ViewPopover | null; // the "Filter & view" popover while it is open
  dragId: string | null; // the session being dragged towards the split
  armedRow: HTMLElement | null; // a drawer's row made draggable for the press under way
}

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

const openTabSessions = (): Map<string, TerminalEntry> => openSessions;

// showSession runs its chain (terminal-manager's hook: a session window and the overview wrap it).
const showSessionNow = (sessionId: string): void => { showSession(sessionId); };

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

// ---- Switching ----

/** Cards: the project's page around the overview of its sessions. */
export function showProjectCards(project: TabProject | null | undefined): void {
  if (!project || own.sessionsTabUnavailable()) return;
  own.setSessionsTabMode(project, 'cards');
  if (own.projectCardsOpen(project)) {
    // Still open, the page around them gone (another tab of the sidebar took it): it comes back.
    if (!(projectsUi() as { working?: unknown }).working) { working.enter(project); own.syncSessionsBar(); }
    return;
  }
  // Another page (or the overview of every session) gives way; then the page is the project's, working.
  hideAllViewers();
  working.enter(project);
  openSessionOverview({ projectId: project.id });
  own.syncSessionsBar();
}

/** A plain terminal session (a shell, no coding agent) has no chat. */
const isShellSession = (session: TabSession | null | undefined): boolean => session?.type === 'terminal';

/**
 * Terminal and Chat show a session the same way: the one asked for, the one
 * the tab remembers, the one in focus or another open session of the project
 * (for Chat, one with an agent first, as a shell has no chat); with none, the
 * project's Overview tab.
 */
function showProjectSession(project: TabProject, mode: 'chat' | 'terminal', sessionId: string | null): void {
  own.setSessionsTabMode(project, mode);
  const open = own.projectOpenSessions(project);
  const remembered = helpers().projectTabSession(project);
  const candidates = mode === 'chat' ? open.filter(s => !isShellSession(s)) : open;
  const pick = (sessionId && candidates.find(s => s.sessionId === sessionId))
    || (candidates.some(s => s.sessionId === remembered?.sessionId) ? remembered : null)
    || (candidates.some(s => s.sessionId === app.activeSessionId) ? candidates.find(s => s.sessionId === app.activeSessionId) : null)
    || candidates[0] || null;
  if (own.projectCardsOpen(project)) closeSessionOverview('session');
  // The chat view goes before the session is shown: its terminal is fitted (and its layout drawn) on screen.
  if (mode === 'terminal' && el('terminalArea')?.classList.contains('sessions-chat')) own.refreshSessionsBar();
  if (pick) {
    showSessionNow(pick.sessionId);
    // The chain of showSession reaches the bar (onSessionShown, enterWorking); the chat does not depend on it.
    if (mode === 'chat') own.refreshSessionsBar();
    return;
  }
  if (mode === 'chat') own.setSessionsTabMode(project, 'terminal');
  helpers().setProjectTab(project, 'overview');
  showProjectOverview();
}

/**
 * Terminal: the session the tab remembers, or another open session of the
 * project; with none, the project's Overview tab.
 */
export function showProjectTerminal(project: TabProject | null | undefined, sessionId: string | null = null): void {
  if (!project) return;
  showProjectSession(project, 'terminal', sessionId);
}

/**
 * Chat: the chat of the session the tab remembers, or of another open session
 * of the project that has an agent. The terminals stay alive behind it.
 */
export function showProjectChat(project: TabProject | null | undefined, sessionId: string | null = null): void {
  if (!project || own.sessionsTabUnavailable()) return;
  showProjectSession(project, 'chat', sessionId);
}

/**
 * The Overview's way out of a project's Cards (Show in Split, a double click, a
 * session shown from elsewhere): the cards close and `sessionId` shows as the
 * Terminal would. A session of another project opens in its own page, and this one
 * keeps its Cards for later.
 */
export function leaveProjectCards(projectId: string | null, sessionId: string | null): void {
  const session = sessionId ? (sessionMap().get(sessionId) || openTabSessions().get(sessionId)?.session) : null;
  const ours = !sessionId || projectForSession(session)?.project?.id === projectId;
  if (ours) own.setSessionsTabMode(projectId, 'terminal');
  closeSessionOverview('session');
  if (sessionId) { showSessionNow(sessionId); return; }
  const tree = app.cachedProjectTree as { projects?: TabProject[] } | null | undefined;
  const project = (tree?.projects || []).find(p => p.id === projectId);
  if (project) own.showProjectTerminal(project);
}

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
  if (!(projectsUi() as { working?: unknown }).working) return null;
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

// ---- The chat ----

/** The session in focus when it is one of the project's, else null. */
function focusedSessionOf(project: TabProject): TabSession | null {
  const id = app.activeSessionId;
  const session = id ? (sessionMap().get(id) || openTabSessions().get(id)?.session) : null;
  return session && projectForSession(session)?.project?.id === project.id ? session : null;
}

/** What the chat view hosts (views/chat/chat-host.tsx). */
export interface ChatHostHandle { setSession(sessionId: string | null): void; dispose(): void }

/**
 * Where the chat host comes from: islands/index.tsx sets `load` to a dynamic import of
 * views/chat/chat-host, so the chat's code is its own chunk, loaded the first time Chat
 * shows, and this module (which the golden harness bundles) does not reach it.
 */
export const chatHostSource: { load: (() => Promise<{ mountChatHost(el: HTMLElement): ChatHostHandle }>) | null } = { load: null };
let chatHost: ChatHostHandle | null = null;
let chatHostLoading = false;
let chatSessionId: string | null = null;

/**
 * The chat on or off, following the session in focus. On: #terminal-area gets
 * `sessions-chat` (the terminals and the grid hide, #chat-view shows) and the
 * host shows that session's chat; off: the terminals show again (refitted) and
 * the host is left without a session, so it reads nothing.
 */
function syncChatView(active: boolean, sessionId: string | null): void {
  const area = el('terminalArea');
  const wasActive = !!area?.classList.contains('sessions-chat');
  if (area) area.classList.toggle('sessions-chat', active);
  chatSessionId = active ? sessionId : null;
  if (chatHost) chatHost.setSession(chatSessionId);
  else if (active && !chatHostLoading && chatHostSource.load) {
    const container = document.getElementById('chat-view');
    if (container) {
      chatHostLoading = true;
      void chatHostSource.load().then(({ mountChatHost }) => {
        chatHost = mountChatHost(container);
        chatHost.setSession(chatSessionId);
      }).catch((error: unknown) => { console.error('The chat view did not load', error); }).finally(() => { chatHostLoading = false; });
    }
  }
  // The terminals were hidden: they are measured again once they are back.
  if (wasActive && !active) requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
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

// ---- Filter & view: the overview's panel in a popover ----

/** The "Filter & view" button shows whether its popover is open (the bar's state when it is the bar's). */
function markViewAnchor(anchor: HTMLElement, open: boolean): void {
  if (sessionsTab.bar && anchor.parentNode && sessionsTab.bar.contains(anchor) && anchor.classList.contains('ax-view')) {
    renderSessionsBar({ viewOpen: open });
    return;
  }
  anchor.setAttribute('aria-expanded', String(open));
  anchor.classList.toggle('active', open);
}

// The view popover's outside-press and Escape listeners (on this document and the sidebar window's).
let viewPopoverStops: Array<() => void> = [];

function stopViewPopoverListeners(): void {
  const stops = viewPopoverStops;
  viewPopoverStops = [];
  for (const stop of stops) stop();
}

export function toggleSessionsViewPopover(anchor: HTMLElement): void {
  if (sessionsTab.viewPopover) { own.closeSessionsViewPopover(); return; }
  // A page without the overview's panel (the sessions tab goldens' pages): no popover. Asked when called, as the
  // script did; every window of the app has it.
  if (typeof overviewPanel().showOverviewPanelIn !== 'function') return;
  // The root's container: React draws the panel's place in it.
  const pop = document.createElement('div');
  pop.className = 'ax-view-popover';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Filter and view');
  let panel: HTMLDivElement | null = null;
  placeOverlay(pop, 'menu');
  mountIsland(pop, createElement(SessionsViewPopover, { panelRef: node => { if (node) panel = node; } }), { sync: true });
  const view = pop.ownerDocument?.defaultView || window;
  const box = anchor.getBoundingClientRect();
  pop.style.top = `${Math.round(box.bottom + 6)}px`;
  pop.style.left = `${Math.round(Math.max(8, Math.min(box.left, view.innerWidth - pop.offsetWidth - 8)))}px`;
  pop.style.maxHeight = `${Math.max(200, Math.round(view.innerHeight - box.bottom - 24))}px`;
  const panelEl = present(panel || pop.querySelector<HTMLElement>('.ovp-in-bar'), '.ovp-in-bar');
  sessionsTab.viewPopover = { pop, panel: panelEl, anchor };
  markViewAnchor(anchor, true);
  showOverviewPanelIn(panelEl);
  // A press outside (the anchor toggles it itself) or Esc closes it.
  setTimeout(() => {
    if (sessionsTab.viewPopover?.pop !== pop) return;
    stopViewPopoverListeners();
    const stopOutside = listenOnBothWindows('document', 'mousedown', own.onSessionsViewOutside, { capture: true });
    const stopKey = listenOnBothWindows('document', 'keydown', own.onSessionsViewKey, { capture: true });
    viewPopoverStops = [stopOutside, stopKey];
  }, 0);
}

export function onSessionsViewOutside(e: Event): void {
  const open = sessionsTab.viewPopover;
  const target = nodeOf(e.target);
  if (!open || open.pop.contains(target) || open.anchor.contains(target)) return;
  // A menu the panel opened (a select's own list is native) is part of it.
  if (elementOf(target)?.closest('.context-menu')) return;
  own.closeSessionsViewPopover();
}

export function onSessionsViewKey(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || !sessionsTab.viewPopover) return;
  e.stopPropagation();
  const anchor = sessionsTab.viewPopover.anchor;
  own.closeSessionsViewPopover();
  anchor.focus();
}

export function closeSessionsViewPopover(): void {
  const open = sessionsTab.viewPopover;
  if (!open) return;
  sessionsTab.viewPopover = null;
  stopViewPopoverListeners();
  hideOverviewPanelIn(open.panel);
  unmountIsland(open.pop, { sync: true });
  open.pop.remove();
  markViewAnchor(open.anchor, false);
}

// ---- Drag a session into the split ----
// From a session's row in a project's drawer (the sidebar) or from a pane's
// header, onto a pane of the split or the session shown alone: the half under
// the pointer is lit (tileDropSide), and the drop puts the session there
// (placeTileDrop, tile-view.ts). Only an open session (a live terminal, not in a
// window of its own) of the same project as the one it is dropped on.

export const SESSION_DRAG_TYPE = 'application/x-axiboard-session';

/** Whether session `id` may be dropped beside `targetId`. */
export function canDropSession(id: string | null | undefined, targetId: string | null | undefined): boolean {
  if (!id || !targetId || id === targetId) return false;
  const entry = openTabSessions().get(id);
  if (!entry || entry.closed || entry.shadow) return false;
  const session = sessionMap().get(id) || entry.session;
  const target = sessionMap().get(targetId) || openTabSessions().get(targetId)?.session;
  if (!session || !target || session.archived) return false;
  const project = projectForSession(session)?.project?.id;
  return !!project && projectForSession(target)?.project?.id === project;
}

/** A drag starts with session `id` (a drawer's row, a pane's header); nothing starts for one that cannot go anywhere. */
export function startSessionDrag(e: DragEvent, id: string | null | undefined): void {
  const entry = id ? openTabSessions().get(id) : null;
  if (!id || !entry || entry.closed || entry.shadow) {
    // A pane's header (a stopped session) has nothing to drag; a row may still reorder its group.
    if (elementOf(e.currentTarget)?.classList.contains('tile-pane-header')) e.preventDefault();
    return;
  }
  sessionsTab.dragId = id;
  const data = present(e.dataTransfer, 'dataTransfer');
  data.setData(SESSION_DRAG_TYPE, id);
  if (!data.getData('text/plain')) data.setData('text/plain', sessionTitle(sessionMap().get(id) || entry.session));
  // A drawer's Pinned row also reorders its group: both are moves.
  data.effectAllowed = 'move';
}

/** The drop hint: an empty box the dragover places over the half it would go to (made once). */
export function sessionDropHint(): HTMLElement {
  let hint = document.getElementById('session-drop-hint');
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'session-drop-hint';
    hint.hidden = true;
    // Not an overlay: it stays in this page's body, over the panes.
    appendToPageBody(hint);
  }
  return hint;
}

export function hideSessionDropHint(): void {
  const hint = document.getElementById('session-drop-hint');
  if (hint) hint.hidden = true;
}

/** The drop under the pointer: { targetId, side, rect } when this drag may go there, else null. */
export function sessionDropAt(e: DragEvent): { targetId: string; side: string; rect: Rect } | null {
  const id = sessionsTab.dragId;
  if (!id) return null;
  const target = tileDropTargetAt(present(elementOf(e.target), 'element under the pointer'));
  if (!target?.rect || !own.canDropSession(id, target.id)) return null;
  const side = tileDropSide(target.rect, { x: e.clientX, y: e.clientY });
  return side ? { targetId: target.id, side, rect: present(tileDropRect(target.rect, side), 'half of the pane') } : null;
}

/** A session's drag over the terminals: theirs to place, never a file for the terminal under it to paste. */
export function isSessionDragOverTerminals(e: DragEvent): boolean {
  const types = e.dataTransfer?.types as ArrayLike<string> & { includes?: (type: string) => boolean } | undefined;
  return !!sessionsTab.dragId && !!types?.includes?.(SESSION_DRAG_TYPE)
    && !!elementOf(e.target)?.closest('#terminals');
}

/** dragenter and dragleave over the terminals stop here: a terminal would mark itself as a file drop. */
export function onSessionDragPass(e: DragEvent): void {
  if (own.isSessionDragOverTerminals(e)) e.stopPropagation();
}

export function onSessionDragOver(e: DragEvent): void {
  if (!own.isSessionDragOverTerminals(e)) { if (sessionsTab.dragId) own.hideSessionDropHint(); return; }
  e.stopPropagation();
  const drop = own.sessionDropAt(e);
  if (!drop) { own.hideSessionDropHint(); return; }
  e.preventDefault();
  present(e.dataTransfer, 'dataTransfer').dropEffect = 'move';
  const hint = own.sessionDropHint();
  Object.assign(hint.style, {
    left: `${drop.rect.x}px`, top: `${drop.rect.y}px`, width: `${drop.rect.width}px`, height: `${drop.rect.height}px`,
  });
  hint.hidden = false;
}

export function onSessionDrop(e: DragEvent): void {
  if (!own.isSessionDragOverTerminals(e)) {
    // Dropped anywhere else (a drawer's Pinned row reorders on its own): the drag is over.
    if (sessionsTab.dragId) setTimeout(own.endSessionDrag, 0);
    return;
  }
  e.stopPropagation();
  const drop = own.sessionDropAt(e);
  const id = String(sessionsTab.dragId); // there is one, or there is no drop
  own.endSessionDrag();
  if (!drop) return;
  e.preventDefault();
  placeTileDrop(drop.targetId, id, drop.side);
}

export function endSessionDrag(): void {
  sessionsTab.dragId = null;
  own.hideSessionDropHint();
  own.disarmSessionRowDrag();
}

/** The pointer left the window during a drag: no half is lit. */
export function onSessionDragLeaveWindow(e: DragEvent): void {
  if (sessionsTab.dragId && !e.relatedTarget) own.hideSessionDropHint();
}

/**
 * A press on a row of an open session in a project's drawer makes it draggable,
 * for this press only: the press ending (mouseup, or the drag's end) puts it back.
 * A Pinned row is draggable anyway, to reorder its group.
 */
export function armSessionRowDrag(e: MouseEvent): void {
  if (e.button !== 0) return;
  const target = elementOf(e.target);
  const row = target?.closest<HTMLElement>('#sidebar .pane-session[data-session-id]');
  if (!row || target?.closest('button')) return;
  const entry = openTabSessions().get(String(row.dataset.sessionId));
  if (entry && !entry.closed && !entry.shadow && !row.draggable) {
    row.draggable = true;
    sessionsTab.armedRow = row;
  }
}

export function disarmSessionRowDrag(): void {
  const row = sessionsTab.armedRow;
  sessionsTab.armedRow = null;
  if (row && !row.dataset.orderGroup) row.draggable = false;
}

export function onSessionRowDragStart(e: DragEvent): void {
  const row = elementOf(e.target)?.closest<HTMLElement>('#sidebar .pane-session[data-session-id]');
  if (row) own.startSessionDrag(e, row.dataset.sessionId);
}

// The row-drag listeners (on this document and the sidebar window's), added when the page is ready.
let rowDragStops: Array<() => void> = [];

/** What the classic script did on DOMContentLoaded: the bar, and the drag listeners. */
export function onSessionsTabPageReady(): void {
  if (own.sessionsTabUnavailable()) return;
  own.buildSessionsBar();
  // The listeners call the module's functions through `own`, as the classic script's called its own page globals.
  const page = own;
  // Added once the page is ready, after the sidebar bridge: the rows of a detached sidebar are dragged too.
  const drag = (type: string, handler: (event: DragEvent) => void, capture = false): (() => void) =>
    listenOnBothWindows('document', type, handler, { capture });
  for (const stop of rowDragStops) stop();
  rowDragStops = [
    drag('mousedown', page.armSessionRowDrag as (event: DragEvent) => void, true),
    drag('mouseup', page.disarmSessionRowDrag as (event: DragEvent) => void, true),
    drag('dragstart', page.onSessionRowDragStart),
    // Before the terminals' own drop handling (files dropped as paths).
    drag('dragenter', page.onSessionDragPass, true),
    drag('dragleave', page.onSessionDragPass, true),
    drag('dragleave', page.onSessionDragLeaveWindow),
    drag('dragover', page.onSessionDragOver, true),
    drag('drop', page.onSessionDrop, true),
    drag('dragend', page.endSessionDrag, true),
  ];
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
