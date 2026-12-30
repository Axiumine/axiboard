// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opening and leaving the Session Overview (overview.ts), and the sessions shown from elsewhere.
//
// showSession is wrapped on DOMContentLoaded, as the
// project window does: while the page is open, or another page covers it on
// the Sessions tab, a session shown from elsewhere opens "normally", in its
// project's Session tab. Settings, Folder settings and the Task Manager close
// back onto the page they covered (reopenCoveredOverview, one line in
// SettingsPanel.tsx closeSettingsViewer and the Task Manager's
// controller.ts).
import type { ShowSessionFn } from '../../terminal/terminal-manager';
import { elementOf } from '../../ui/event-target';
import { knownSessions, helpers, openTerminals, outer, ovState, own, panel, pendingStarts, vars } from './overview-state';
import type { OverviewResults, OverviewSession } from './overview-types';
import { takeStartedHere } from './started-here';

/** Whether the app's start is over (onAppRestored): until then the Sessions tab does not open the page. */
export function isSessionOverviewReady(): boolean {
  return vars.ready;
}

export function isSessionOverviewOpen(): boolean {
  return !!vars.lifecycle && vars.lifecycle.isOpen();
}

/**
 * Show the page: every session's, or with `scope` ({ projectId }) a project's
 * own in its Sessions tab. The page open on another scope closes first.
 * Opening every session's hides every other page, which asks it to close: the
 * lifecycle ignores that.
 */
export function openSessionOverview(scope: { projectId?: string | null } | null = null): void {
  if (own.sessionOverviewUnavailable()) return;
  const projectId = scope?.projectId || null;
  if (own.isSessionOverviewOpen()) {
    if (own.overviewProjectScope() === projectId) return;
    own.closeSessionOverview('scope');
  }
  own.setOverviewScope(projectId ? { projectId } : null);
  vars.lifecycle ||= outer.createOverviewLifecycle({ mount: own.mountSessionOverview, unmount: own.unmountSessionOverview });
  vars.lifecycle.open();
}

/** `reason`: 'page' (another page took the main area), 'session' (a session opens normally). */
export function closeSessionOverview(reason?: unknown): void {
  vars.lifecycle?.close(reason);
}

/** The Sessions tab is on screen and this page is its own: the start is over, and this is the main window. */
export function overviewOwnsSessionsTab(): boolean {
  return vars.ready && outer.app.activeTab === 'sessions' && !own.sessionOverviewUnavailable();
}

/**
 * Settings, Folder settings and the Task Manager open over the page, which
 * closes ('page'), and on Close restore what they think they covered: the
 * active session's terminal, which the page took. On the Sessions tab the page
 * comes back instead. True when it is open again: the viewer has nothing more
 * to restore. A task's log shown on the tab stays (the viewer restores it).
 */
export function reopenCoveredOverview(): boolean {
  const covered = ovState.covered;
  ovState.covered = false;
  if (!covered || own.isSessionOverviewOpen() || !own.overviewOwnsSessionsTab()) return false;
  if (outer.activeTaskView()) return false;
  own.openSessionOverview();
  return own.isSessionOverviewOpen();
}

/**
 * The Overview's toggle, for the grid's header: a page without the Overview has none (the grid's goldens). The grid
 * hands on whatever it answers, so a test's toggle may answer something.
 */
export function overviewToggle(): { toggleSessionOverview: () => unknown } {
  return { toggleSessionOverview };
}

/** Cmd/Ctrl+Shift+G: open the focused session normally, or come to the page. */
export function toggleSessionOverview(): void {
  if (own.sessionOverviewUnavailable()) return;
  if (own.isSessionOverviewOpen()) {
    const id = outer.app.activeSessionId;
    own.openSessionNormally(id && openTerminals().has(id) ? id : null);
    return;
  }
  outer.queryInPage('.sidebar-tab[data-tab="sessions"]')?.click();
  own.openSessionOverview();
}

/** The Projects tab is pointed at this session, so it shows no other one first. */
function pointProjectsAt(id: string): void {
  const session = knownSessions().get(id) || openTerminals().get(id)?.session;
  const project = session ? own.overviewProjectOf(session) : null;
  if (!project) return;
  outer.projectsUi().selectedProjectId = project.id;
  helpers().rememberProjectSession(project.id, id);
  helpers().saveProjectsUi();
}

/** Opens the Projects tab on the session: showSession shows it, or this does when the tab did not. */
function showOnProjectsTab(id: string, projectsTab: HTMLElement | null): void {
  pointProjectsAt(id);
  // The tab would catch up on changes seen while away and show its page later,
  // past the guard below: catch up here instead.
  const away = outer.app.projectsChangedWhileAway;
  if (away) outer.app.projectsChangedWhileAway = false;
  const exit = { id, shown: false };
  ovState.exit = exit;
  try {
    projectsTab?.click();
  } finally {
    ovState.exit = null;
  }
  if (away) void outer.loadProjects();
  if (!exit.shown) (ovState.originalShowSession || showSessionNow)(id);
}

/**
 * Leave the page the way every session opens from outside it: the Projects
 * tab, on the session's project and its Session tab. A session with no project
 * opens on its own, as it always did. Without a session, the tab's own page.
 *
 * Opening the tab shows what it remembers (showProjectHome), so it is pointed at
 * this session first, and no other session is shown on the way: showing one
 * would mark it seen and clear what it had to say.
 */
export function openSessionNormally(id: string | null): void {
  // A project's Cards: the session opens in the tab's Split, under the same header.
  if (vars.scope) {
    outer.leaveProjectCards(vars.scope.projectId, id);
    return;
  }
  own.closeSessionOverview('session');
  const projectsTab = outer.queryInPage('.sidebar-tab[data-tab="projects"]');
  if (id) {
    showOnProjectsTab(id, projectsTab);
    return;
  }
  const already = outer.app.activeTab === 'projects';
  projectsTab?.click();
  if (already) outer.showProjectHome();
}

/** showSession as the page has it now (a session window or the overview's own wrapper replaces it at run time). */
// showSession runs its chain (its owner's hook; this page wraps it in onOverviewPageReady).
const showSessionNow: ShowSessionFn = (sessionId, ...rest) => outer.showSession(sessionId, ...rest);

/** The next showSession of this id focuses its card here instead of leaving (a session resumed from the page). */
export function overviewAdopt(id: string | null | undefined): void {
  if (id) ovState.adopted.add(id);
}

export function refreshSessionOverview({ resort = false }: { resort?: boolean } = {}): void {
  if (!own.isSessionOverviewOpen()) return;
  own.renderSessionOverview({ resort });
}

/**
 * What the last render counted, for the search's results bar (the Sessions
 * tab): `total`, the sessions through the filters as the header counts them,
 * and `runningIds`, the running cards, which "Stop N running" stops. Null
 * while the page is closed.
 */
export function overviewLastResults(): OverviewResults | null {
  return ovState.results;
}

/**
 * Terminals made while the page is open (createTerminalEntry adds them to
 * #terminals); true when there are some. One made for a session launched just
 * now (pending, no PTY yet: not a resumed one, nor a terminal from an earlier
 * run) is new: the next render puts it on top of its group (newIds). It joins a
 * search only when the page is asked to show it (takeStartedHere).
 */
export function noteNewTerminals(records: MutationRecord[]): boolean {
  const added: (Node | HTMLElement)[] = records.flatMap((r) => [...r.addedNodes]).filter((n) => elementOf(n)?.classList.contains('terminal-container'));
  for (const entry of openTerminals().values()) {
    if (!added.includes(entry.element)) continue;
    ovState.bornHere.add(entry);
    noteLaunched(sessionIdOf(entry));
  }
  return added.length > 0;
}

/** The id of a terminal's session; a test's world may hold an entry with none. */
const sessionIdOf = (entry: { session?: OverviewSession }): string | undefined => entry.session?.sessionId;

function noteLaunched(id: string | undefined): void {
  const pending = id ? pendingStarts().get(id) : null;
  if (id && pending && !pending.restored && !outer.app.activePtyIds.has(id)) ovState.newIds.add(id);
}

export function scheduleOverviewRefresh(): void {
  if (ovState.frame) return;
  ovState.frame = requestAnimationFrame(() => {
    ovState.frame = 0;
    own.refreshSessionOverview();
  });
}

// ---- Start, and sessions shown from elsewhere ----

/** The end of the app's start (app/shell/init.ts): the terminals are back, so the Sessions tab may open the page. */
export function onAppRestored(): void {
  if (own.sessionOverviewUnavailable()) return;
  vars.ready = true;
  if (outer.app.activeTab !== 'sessions' || outer.activeTaskView()) return;
  // The active session may still be resuming: when it shows, it shows here.
  const id = outer.app.activeSessionId;
  if (id && !openTerminals().has(id)) own.overviewAdopt(id);
  own.openSessionOverview();
}

/** A session shown while the page is open or covered: whether it was started or resumed from it, and so stays on it. */
function staysHere(sessionId: string, open: boolean): boolean {
  if (!open && !(ovState.covered && own.overviewOwnsSessionsTab())) return false;
  return takeStartedHere(ovState, sessionId, { open, keep: (id) => panel().keepInOverviewSearch?.(id) });
}

/** Leaving for a session (openSessionNormally): the Projects tab shows no other one. */
function showLeaving(exit: { id: string; shown: boolean }, original: ShowSessionFn, sessionId: string, rest: unknown[]): unknown {
  if (sessionId !== exit.id) return undefined;
  exit.shown = true;
  return original(sessionId, ...rest);
}

/** showSession while the page is open or covered; `original` is the one it wraps. */
function showOverOverview(original: ShowSessionFn, sessionId: string, rest: unknown[]): unknown {
  if (ovState.exit) return showLeaving(ovState.exit, original, sessionId, rest);
  // Resumed from the page, or started while it is open: it stays on it, also while another page covers it.
  const open = own.isSessionOverviewOpen();
  if (staysHere(sessionId, open)) {
    if (open) own.overviewFocus(sessionId);
    else outer.setActiveSession(sessionId);
    return undefined;
  }
  if (!open) return showCovered(original, sessionId, rest);
  // A project's Cards: a session with a card or a pane here is focused there.
  if (vars.scope && sessionId && ovState.root?.contains(own.overviewHolderOf(sessionId) || null)) own.overviewFocus(sessionId);
  else own.openSessionNormally(sessionId);
  return undefined;
}

/** Another page covers it on the Sessions tab (the Task Manager, Settings): the same way out. */
function showCovered(original: ShowSessionFn, sessionId: string, rest: unknown[]): unknown {
  if (!sessionId || !own.overviewOwnsSessionsTab()) return original(sessionId, ...rest);
  own.openSessionNormally(sessionId);
  return undefined;
}

/** What the classic script did on DOMContentLoaded: read the saved choices, then wrap showSession. */
export function onOverviewPageReady(): void {
  own.ensureOverviewPrefs();
  if (own.sessionOverviewUnavailable()) return;
  // showSession's owner (terminal/terminal-manager.ts) runs this around the showSession of the moment, as the
  // classic script's replacement of the old page global did.
  outer.wrapShowSession((original) => {
    ovState.originalShowSession = original;
    return function showSessionOverOverview(sessionId: string, ...rest: unknown[]) {
      return showOverOverview(original, sessionId, rest);
    };
  });
}
