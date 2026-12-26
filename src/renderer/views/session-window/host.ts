// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Sessions in windows of their own, seen from the main window ---
// A session window (session-window.ts) owns the terminals of its sessions:
// their output goes there only. The main window keeps its own terminal of each
// as a shadow: it stays in openSessions, so re-keys, exits and the lists work
// as before, but it gets nothing and answers nothing (entry.shadow,
// muteTerminalInput). Its container gets .popped-out and holds the placeholder
// "In its own window · Bring back · Show window", so the placeholder is
// wherever the terminal would be: the single view, a pane, a card of the
// Session Overview or a pane docked beside them.
//
// - Open in new window (popOutSession): #terminal-header's button
//   (tile-view.ts), the overview card's (views/overview), and an item of the
//   session menus (splitMenuItems and overviewCardMenuItems take
//   sessionWindowMenuItems). For a session in a window: Show window and Bring
//   back.
// - Bring back closes the window. Its sessions come back (ownerKind
//   'returning') and are reattached here: reset, reattach with the replay,
//   then a resize to the size of the terminal here, also when it is hidden
//   (unless no layout here ever fitted it). The window's panes come back too,
//   in place of the placeholder (graftTile).
// - A session window's splits are started here, without being shown, and
//   handed over (session-window-run, move-session-to-window).
// - What a window shows counts as seen here through main, as a phone's does
//   (remote-viewing, the shell's remoteViewing): nothing to do for it here.
//
// Only the main window does any of it: a project window has no terminals, and
// a session window does not send its sessions on to another one.
//
// This was the classic script session-window-host.js (R19).
// Its names (popOutButton too, a button whose label is a React root; the placeholder's
// own buttons are PopOutPlaceholder.tsx's) are page globals only in the tests' worlds.
// installSessionWindowHost(), in the main window, does what it did when
// loaded: drops the window layouts left from before and registers its
// window.api listeners. The placeholder is a live React root on its
// .session-popout-placeholder, put in the terminal's container (beside the
// xterm it covers, which stays where it is); its drag events stop on it, as
// before, through listeners on that element (a root's container takes no
// props).
//
// What it used as page globals it imports (R23): the app's state from
// app/shell/state.ts, session-window.ts, the terminal manager, the tile view
// and the overview's dock. launchNewSession and openRawTerminalSession are
// chains (a session window wraps them at DOMContentLoaded).
// Calls between this module's own published functions go through `own` at call
// time (a test's world replaces one by assigning its name: testing/page-names).
import { launchNewSession } from '../../app/shell/open-session';
import { openRawTerminalSession, tellStartFailed, tellTerminalFailed } from '../dialogs/session-launch';
import { answerOfStart } from '../../app/shell/answer-of-start';
import { maybe } from '../../../common/maybe';
import { createElement } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { loadProjects } from '../../app/shell/projects';
import { app, openSessions, projectWindow, sessionMap, sessionWindow } from '../../app/shell/state';
import { pageGpu } from '../../terminal/terminal-gpu';
import { createTerminalEntry, safeFit, terminalWriteBuffers } from '../../terminal/terminal-manager';
import { terminalInitialRows } from '../../terminal/terminal-zoom';
import { ICONS } from '../../ui/icons';
import { setSessionMcpActive } from '../files/file-panel';
import { overviewDock, saveOverviewDock } from '../overview/dock';
import { isSessionOverviewOpen, refreshSessionOverview } from '../overview/overview';
import { tileIds } from '../tiles/tile-layout-model';
import { newTileLayoutId, refreshTileHeaderButtons, refreshTileView, syncTileLayout, tileCurrentId, tileState, tileViewState } from '../tiles/tile-view';
import { PopOutPlaceholder } from './PopOutPlaceholder';
import { dropClosedWindowLayouts } from './restored-window';
import { dropStaleWindowLayouts, endTerminalReplay, holdTerminalReplies, muteTerminalInput, rememberSessionRekey } from './session-window';
import type { ReplayEntry } from './session-window';
import type { OpenTerminalAnswer, SessionWindowArgs } from '../../../common/ipc/types';
import { present } from '../../../common/present';
import type { TerminalEntry } from '../../terminal/terminal-manager';
import type { Terminal } from '@xterm/xterm';

// ---- Types ----

interface HostSession {
  sessionId: string;
  archived?: number | boolean;
  type?: string;
  projectPath?: string;
  projectId?: string | null;
  trackId?: string | null;
  [key: string]: unknown;
}

interface Disposable { dispose?: () => void }

/** An openSessions entry, the fields this file reads and sets. */
interface HostEntry extends ReplayEntry {
  session: HostSession;
  element: HTMLElement;
  fitAddon: TerminalEntry['fitAddon'];
  terminal: ReplayEntry['terminal'] & {
    reset(): void;
    cols: number;
    rows: number;
    resize(cols: number, rows: number): void;
    onResize?: (listener: () => void) => Disposable | undefined;
  } & Partial<Pick<Terminal, 'textarea'>>;
  popOutPlaceholder?: HTMLElement | null;
  popOutFocusGuard?: () => void;
  unfitted?: boolean;
  reattaching?: boolean;
}

interface MenuItem {
  label: string;
  icon?: string;
  onClick: () => unknown;
}

// launchNewSession and openRawTerminalSession run their chains (their owners' hooks: a session window relays
// them to the main window).

/** The open sessions and the shell's lookups as this module types them. */
const hostEntries = (): Map<string, HostEntry> => openSessions;
const hostSessions = (): Map<string, HostSession> => sessionMap();


export function sessionWindowsHere(): boolean {
  // A real window difference: only the main window moves sessions into windows of their own.
  return typeof window !== 'undefined' && !!window.api?.openSessionWindow
    && !projectWindow()
    && !sessionWindow();
}

export function runSessionWindowAction(label: string, action: () => unknown): Promise<unknown> {
  return Promise.resolve().then(action).catch((err: unknown) => console.warn(`[session window] ${label} failed:`, err));
}

/** Open in new window: the session moves to a window of its own; the window it is in already comes forward. */
export function popOutSession(id: string): boolean {
  const session = hostSessions().get(id) || hostEntries().get(id)?.session;
  if (!own.sessionWindowsHere() || !session || session.archived) return false;
  void own.runSessionWindowAction('Open in new window', () => window.api.openSessionWindow(id));
  return true;
}

export function showSessionWindow(id: string): Promise<unknown> {
  return own.runSessionWindowAction('Show window', () => window.api.focusSessionWindow(id));
}

/** Bring back: its window closes, and its sessions come back here. With no window left, it is reattached at once. */
export function bringBackSession(id: string): Promise<unknown> {
  return own.runSessionWindowAction('Bring back', async () => {
    if (await window.api.closeSessionWindow(id)) return;
    if (app.activePtyIds.has(id)) await own.reattachHere(id);
  });
}

/** The session menus' items: Open in new window, or for a session in a window Show window and Bring back. */
export function sessionWindowMenuItems(session: HostSession | null | undefined): MenuItem[] {
  const id = session?.sessionId;
  if (!id || session.archived || !own.sessionWindowsHere()) return [];
  const icon = ICONS.popOut(14);
  if (hostEntries().get(id)?.shadow) {
    return [
      { label: 'Show window', icon, onClick: () => own.showSessionWindow(id) },
      { label: 'Bring back', onClick: () => own.bringBackSession(id) },
    ];
  }
  return [{ label: 'Open in new window', icon, onClick: () => own.popOutSession(id) }];
}

// ---- The shadow and its placeholder ----

/** A button of the placeholder, alone (the placeholder draws its own in PopOutPlaceholder.tsx): its label is a React root. */
export function popOutButton(className: string, label: string, onClick: () => void): HTMLButtonElement {
  // The root's container: React draws the label.
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `${className} tile-resume-btn`;
  mountIsland(button, label, { sync: true });
  button.addEventListener('click', e => {
    e.stopPropagation();
    onClick();
  });
  return button;
}

/** "In its own window · Bring back · Show window", over the terminal it stands for. */
export function buildPopOutPlaceholder(entry: HostEntry): HTMLElement {
  const id = () => entry.session.sessionId;
  // The root's container: React draws its children.
  const placeholder = document.createElement('div');
  placeholder.className = 'session-popout-placeholder';
  mountIsland(placeholder, createElement(PopOutPlaceholder, {
    onBringBack: () => { void own.bringBackSession(id()); },
    onShowWindow: () => { void own.showSessionWindow(id()); },
  }), { sync: true });
  // A file dropped on it would be typed into the session, which is elsewhere.
  for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
    placeholder.addEventListener(type, e => e.stopPropagation());
  }
  return placeholder;
}

/** An Overview card's window button says what it does, as the menus do. */
export function paintCardWindowButton(card: Element | null | undefined, sessionId: string): void {
  const button = card?.querySelector<HTMLElement>('.ov-btn-window');
  if (!button) return;
  const label = hostEntries().get(sessionId)?.shadow ? 'Show window' : 'Open in new window';
  button.title = label;
  button.setAttribute('aria-label', label);
}

/** Another window shows the session now: the terminal here is a shadow under the placeholder. */
export function markPoppedOut(entry: HostEntry): void {
  entry.shadow = true;
  // Live there: a terminal that had ended here (its exit banner) is not one openSession starts again.
  entry.closed = false;
  muteTerminalInput(entry);
  const container = entry.element;
  container.classList.add('popped-out');
  // On screen under the placeholder, it draws nothing: no WebGL context for it (terminal-gpu).
  pageGpu()?.hold(entry.session.sessionId, true, entry.terminal);
  if (!entry.popOutPlaceholder) {
    entry.popOutPlaceholder = own.buildPopOutPlaceholder(entry);
    container.appendChild(entry.popOutPlaceholder);
  }
  if (!entry.popOutFocusGuard) {
    // The keys go to the placeholder, not to the terminal under it (showSession focuses the terminal).
    entry.popOutFocusGuard = () => {
      if (entry.shadow) // Show window, not Bring back: an Enter meant for the terminal must not close the session's window.
      entry.popOutPlaceholder?.querySelector<HTMLElement>('.session-popout-show')?.focus();
    };
    entry.terminal.textarea?.addEventListener('focus', entry.popOutFocusGuard);
  }
  if (container.contains(document.activeElement)) entry.popOutFocusGuard();
  paintCardWindowButton(container.parentElement, entry.session.sessionId); // its card's, on the Overview
  refreshTileHeaderButtons();
}

export function clearPoppedOut(entry: HostEntry): void {
  if (!entry.shadow) return;
  entry.shadow = false;
  muteTerminalInput(entry);
  entry.element.classList.remove('popped-out');
  pageGpu()?.hold(entry.session.sessionId, false, entry.terminal);
  const placeholder = entry.popOutPlaceholder;
  if (placeholder) {
    unmountIsland(placeholder, { sync: true });
    placeholder.remove();
  }
  entry.popOutPlaceholder = null;
  paintCardWindowButton(entry.element.parentElement, entry.session.sessionId);
  refreshTileHeaderButtons();
}

/** The terminal here of a session the main window has none of yet (it was never opened here), made hidden. */
export function terminalHere(id: string): HostEntry | null | undefined {
  const entry = hostEntries().get(id);
  if (entry) return entry;
  const session = hostSessions().get(id);
  const made: HostEntry | null = session ? createTerminalEntry(session) : null;
  own.markUnfitted(made);
  return made;
}

/** The columns xterm makes a terminal with (its rows: terminalInitialRows). */
const XTERM_COLS = 80;

/**
 * A terminal made here and never shown has its starting size, which no layout
 * here gave it: reattachHere does not size the PTY from it. Its first fit
 * changes that size, which sizes the PTY (terminal-manager onResize), and from
 * then on it counts as laid out. One already at another size was fitted before
 * it was marked (the Overview's card of a split the window asked for).
 */
export function markUnfitted(entry: HostEntry | null | undefined): void {
  if (!entry || entry.unfitted !== undefined) return;
  if (entry.terminal.cols !== XTERM_COLS || entry.terminal.rows !== terminalInitialRows()) return;
  entry.unfitted = true;
  const listener = entry.terminal.onResize?.(() => {
    entry.unfitted = false;
    listener?.dispose?.();
  });
}

/**
 * The session is the main window's again: what its shadow holds goes
 * (reset), it is reattached with the replay, read without answering
 * (holdTerminalReplies), and the PTY is sized to its terminal here: fitted
 * first when it is laid out, else at the size its layout here last gave it.
 * A hidden one must be sized now: the PTY still has the session window's
 * size, and the fit that shows it again, to the same size, does nothing
 * (xterm's resize ignores an unchanged size, so onResize never fires). One
 * never fitted here (markUnfitted) waits for its first fit, which changes its
 * size. One that cannot be reattached says why in its terminal, as
 * openSession does.
 */
export async function reattachHere(id: string): Promise<OpenTerminalAnswer | null | undefined> {
  const entry = own.terminalHere(id);
  if (!entry || entry.reattaching) return null;
  entry.reattaching = true;
  try {
    const pending = terminalWriteBuffers.get(id);
    if (pending) {
      clearTimeout(pending.timerId);
      cancelAnimationFrame(pending.rafId);
      terminalWriteBuffers.delete(id);
    }
    entry.terminal.reset();
    holdTerminalReplies(entry);
    const s = entry.session;
    const plain = s.type === 'terminal';
    const result = maybe(await answerOfStart(() => window.api.openTerminal(s.sessionId, s.projectPath, plain,
      plain ? { type: 'terminal', projectId: s.projectId || null, trackId: s.trackId || null } : null)));
    endTerminalReplay(entry, result);
    if (!result?.ok) {
      const reason = result?.error || 'it could not be reattached';
      console.warn('[session window] Bring back failed for', id, reason);
      entry.terminal.write(`\r\nError: ${reason}\r\n`);
      entry.closed = true;
      own.clearPoppedOut(entry);
      return result;
    }
    entry.closed = false;
    own.clearPoppedOut(entry);
    setSessionMcpActive(s.sessionId, !!result.mcpActive);
    const box = entry.element.getBoundingClientRect();
    const laidOut = box.width > 0 && box.height > 0;
    if (laidOut) safeFit(entry);
    if (laidOut || !entry.unfitted) window.api.resizeTerminal(s.sessionId, entry.terminal.cols, entry.terminal.rows);
    return result;
  } finally {
    entry.reattaching = false;
  }
}

// ---- A main window loaded again ----

/**
 * The sessions of `sessions` with no window of their own. One that is in a
 * session window gets its shadow and placeholder here: reattaching it, or
 * starting it, would take it out of that window.
 */
export async function shadowSessionsInWindows<S extends HostSession>(sessions: S[]): Promise<S[]> {
  if (!sessions.length || !own.sessionWindowsHere()) return sessions;
  let owned: Set<string>;
  try {
    owned = new Set(await window.api.getSessionOwners());
  } catch (err) {
    console.warn('[session window] Could not ask main which sessions are in windows:', err);
    return sessions;
  }
  for (const session of sessions) {
    if (!owned.has(session.sessionId) || hostEntries().has(session.sessionId)) continue;
    const made: HostEntry = createTerminalEntry(session);
    // No replay comes: it is not reattached here.
    endTerminalReplay(made, null);
    own.markUnfitted(made);
    own.markPoppedOut(made);
  }
  return sessions.filter(session => !owned.has(session.sessionId));
}

// ---- A closed window's panes ----

/**
 * The panes of the window session `id` was in come back into this window's
 * layouts: in place of the placeholder (where one of its sessions is in a
 * layout here, or docked beside the overview's cards), or as a layout of their
 * own. Once per window: its layout goes. The ids it held, or null.
 */
export function graftSessionWindowLayout(id: string): string[] | null {
  // A page without the tile view (the session window goldens' pages without tiles): nothing to graft. Asked when
  // called, as the script did; every window of the app has it.
  const tiles = tileViewState();
  if (typeof tiles.tileStore !== 'function' || typeof tiles.graftTile !== 'function') return null;
  const store = tiles.tileStore();
  const layouts = store.all();
  const away = layouts.find(l => l.scope.startsWith('window:') && tileIds(l.tree).includes(id));
  if (!away) return null;
  const ids = tileIds(away.tree);
  store.drop(away.id);
  const anchorIn = (tree: Parameters<typeof tileIds>[0]) => ids.find(sid => tileIds(tree).includes(sid));
  const graftNodes = tiles.graftTile;
  const home = layouts.find(l => l.scope === 'main' && anchorIn(l.tree));
  const dock = overviewDock();
  if (home) store.set(home.id, graftNodes(home.tree, anchorIn(home.tree), away.tree), 'main');
  else if (dock && anchorIn(dock)) saveOverviewDock(graftNodes(dock, anchorIn(dock), away.tree));
  else store.set(newTileLayoutId(), away.tree, 'main');
  return ids;
}

/** What is on screen takes the panes that came back: the overview, the layout drawn, or the session shown alone. */
export function showReturnedPanes(ids: string[]): void {
  if (isSessionOverviewOpen()) {
    refreshSessionOverview();
  } else if (tileState.tree && ids.some(id => tileIds(tileState.tree).includes(id))) {
    refreshTileView();
  } else {
    const active = app.activeSessionId;
    if (active && ids.includes(active) && hostEntries().get(active)?.element.classList.contains('visible')) syncTileLayout(active);
  }
}

/** Its window closed: the session comes back here, with the window's panes. */
export async function onSessionReturning(id: string): Promise<void> {
  const ids = own.graftSessionWindowLayout(id);
  if (ids) own.showReturnedPanes(ids);
  await own.reattachHere(id);
}

/** session-owner-changed, in the main window. */
export function onSessionOwnerChangedHere(id: string, ownerKind: string): Promise<void> | null {
  if (ownerKind === 'returning') return own.onSessionReturning(id);
  const entry = ownerKind === 'window' ? own.terminalHere(id) : hostEntries().get(id);
  if (!entry) return null;
  if (ownerKind === 'window') own.markPoppedOut(entry);
  else own.clearPoppedOut(entry);
  return null;
}

/** The session goes to the window; a launch with its token, so the window knows which one it is. */
const handOver = (id: string, windowId: unknown, token: string | null) => window.api.moveSessionToWindow(id, windowId, ...(token ? [token] : []));

/** Whether the session window named a session: its row, with its id. */
const isSessionRow = (row: SessionWindowArgs[0]): row is NonNullable<SessionWindowArgs[0]> & { sessionId: string } => !!row?.sessionId;

/**
 * A session window's start (session-window-run): the session starts here,
 * not shown, and moves to the window, which adopts it. A new terminal joins
 * the lists as one started here would.
 */
export async function runForSessionWindow(name: string, args: SessionWindowArgs | null | undefined, windowId: unknown): Promise<void> {
  if (!Array.isArray(args)) return;
  let id: unknown = null;
  let token: string | null = null; // of a launch: the window that asked knows it by this
  let existing: HostEntry | null = null; // a terminal it already had here, maybe laid out
  if (name === 'launchNewSession') {
    const [project, sessionOptions, opts] = args;
    // A start that fails is told to the window that asked for it, at once (it would wait for a session that never comes),
    // by the token (relayId) it sent with the start: it may have asked for another one meanwhile.
    const { relayId, ...options } = opts || {};
    token = typeof relayId === 'string' ? relayId : null;
    id = await launchNewSession(present(project, 'folder to start in'), sessionOptions, { ...options, focus: false, onFailed: error => tellStartFailed(windowId, token, error) });
  } else if (name === 'openRawTerminalSession') {
    const [session] = args;
    const known = isSessionRow(session) ? session : null;
    existing = known ? hostEntries().get(known.sessionId) || null : null;
    const result = known ? await openRawTerminalSession(known, { show: false }) : null;
    tellTerminalFailed(windowId, session, result);
    if (result?.ok) {
      id = present(known, 'session').sessionId;
      void loadProjects();
    }
  }
  if (typeof id !== 'string' || !id) return;
  // Started unseen: no layout here has sized a terminal made for it now.
  const entry = hostEntries().get(id);
  if (entry !== existing) own.markUnfitted(entry);
  await handOver(tileCurrentId(id), windowId, token);
}

// ---- The page globals of the tests' worlds (testing/page-names) ----

/** Every function the classic script declared, as the page global it was. */
const functions = {
  sessionWindowsHere, runSessionWindowAction, popOutSession, showSessionWindow, bringBackSession,
  sessionWindowMenuItems, popOutButton, buildPopOutPlaceholder, markPoppedOut, clearPoppedOut, terminalHere, markUnfitted,
  reattachHere, graftSessionWindowLayout, showReturnedPanes, onSessionReturning, onSessionOwnerChangedHere,
  runForSessionWindow,
};

type HostPage = typeof functions;

/** The functions the calls between them go through. */
const own: HostPage = { ...functions };

/** What the tests' page names publish (testing/page-names/views/session-window/host.ts): the functions and the table the calls between them go through. */
export const sessionWindowHostPage = { functions, calls: own };

/** What session-window-host.js did when loaded, in the main window only. */
export function installSessionWindowHost(): void {
  if (!own.sessionWindowsHere()) return;
  // The layouts of the session windows that do not come back with this main window are left from before.
  void dropClosedWindowLayouts(dropStaleWindowLayouts);
  window.api.onSessionOwnerChanged((id, ownerKind) => Promise.resolve(own.onSessionOwnerChangedHere(id, ownerKind))
    .catch((err: unknown) => console.warn('[session window] Could not follow the session', id, err)));
  window.api.onSessionWindowRun((name, args, windowId) => own.runForSessionWindow(name, args, windowId)
    .catch((err: unknown) => console.warn(`[session window] ${name} for a session window failed:`, err)));
  // A session that ended is in no window: its terminal here shows how it ended.
  window.api.onProcessExited(id => {
    const entry = hostEntries().get(id);
    if (entry?.shadow) own.clearPoppedOut(entry);
  });
  // For a window that opens while its session changes id (session-window.ts currentSessionId).
  window.api.onSessionDetected((oldId, newId) => rememberSessionRekey(oldId, newId));
  window.api.onSessionForked((oldId, newId) => rememberSessionRekey(oldId, newId));
}
