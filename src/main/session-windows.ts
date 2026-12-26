// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// session-windows.js — a session shown in a window of its own.
//
// The window is index.html?sessionWindow=<id> (src/renderer/views/session-window/session-window.ts),
// opened from the main window. Each live session has an owner, the window
// whose xterm shows it: `session.owner` is null for the main window, or the
// webContents id of a session window. It is kept on the session object, so it
// follows a re-key (Codex's real id, a fork) by itself. A window that is gone
// counts as the main window.
//
// - A session's terminal output and its IDE events go only to its owner; the
//   main window's sink (main.js) skips them when that is not the main window.
// - A session window gets a few other events (SESSION_WINDOW_EVENTS); never
//   schedule-due (the schedule would run twice), the updater or remote-*.
// - Whichever window reattaches a session (open-terminal) takes it, and the
//   replay goes to that window in the same step, so no output comes in
//   between. A remote call (no window) leaves the owner as it is. The replay
//   ends with `terminal-replayed (sessionId)`, on the same path as its chunks:
//   open-terminal's answer can come before them, and the window holds its
//   terminal's replies to the queries in the replay until it has read them all
//   (src/renderer/views/session-window/session-window.ts).
// - Only the owner resizes or detaches the PTY; a remote call still may.
// - A closed session window leaves its sessions RETURNING: their output goes
//   to nobody until the main window reattaches them, and that replay brings it.
// - The windows open at a quit come back at the next start (app/open-windows.ts)
//   with those of their sessions that herdr-core kept running: describe() says
//   what is kept of them, openAgain() opens one.
// - `session-owner-changed (sessionId, ownerKind, mine)` tells each window
//   where a session is now: ownerKind 'main', 'window' or 'returning', and
//   whether the window that receives it is the owner.

import type { BrowserWindow, WebContents } from 'electron';
import { handle } from '../common/ipc/handle';
import type { HandleTarget } from '../common/ipc/handle';
import { page } from './app-paths';
import { fieldsOf, isList } from '../common/unknown-values';
import type { OpenSessionWindow } from './window-restore';

export const RETURNING = 'returning';


/** Channels that belong to one session (args[0] is its id): only its owner gets them. */
export const ROUTED_CHANNELS = ['terminal-data', 'mcp-open-diff', 'mcp-open-file', 'mcp-close-tab', 'mcp-close-all-diffs', 'mcp-diff-resolved'];

/** The other events a session window lives on. */
export const SESSION_WINDOW_EVENTS = [
  'projects-changed', 'harnesses-changed', 'global-settings-changed', 'session-detected', 'session-forked',
  'process-exited', 'cli-busy-state', 'cli-subagent-state', 'terminal-notification', 'command-catalog-updated',
  'installers-changed', 'file-changed', 'session-owner-changed', 'session-context', 'session-quiet', 'handoffs-changed', 'session-changes-changed', 'session-pull-requests-changed', 'sessions-later-changed',
  'prompt-improver-settings-changed', 'confirmations-changed',
];

/** What a session window asks the main window to start for it (a split in the window). */
const SESSION_WINDOW_RUN = new Set(['launchNewSession', 'openRawTerminalSession']);

export const SESSION_WINDOW_SPEC = { title: 'Session', width: 1000, height: 700, minWidth: 420, minHeight: 280, onTop: false };
const INDEX_PAGE = page('index.html');
const OFFSET = 24;

const routed = new Set<string>(ROUTED_CHANNELS);
const windowEvents = new Set<string>(SESSION_WINDOW_EVENTS);

/** A live session as far as the windows need it (main.js owns the full shape). */
export interface WindowedSession {
  /** null or missing: the main window; a webContents id: a session window; RETURNING: on its way back. */
  owner?: number | typeof RETURNING | null;
  realSessionId?: string;
  outputBuffer: string[];
  altScreen?: boolean;
  isPlainTerminal?: boolean;
  projectPath?: string;
  runtime?: string;
  exited?: boolean;
}

/** The window of a session window's page, and what it was opened for. */
interface SessionWindowEntry {
  win: BrowserWindow;
  sessionId: string;
  adopted: boolean;
  /** The name its panes' layout is kept under (`window:<scope>`): the session it was first opened for, also after a restart. */
  scope: string;
  /** Of a window opened again: the sessions its page, still loading, has not asked for yet. */
  awaits: Set<WindowedSession>;
}

interface WindowBounds { x: number; y: number; width: number; height: number }

/** A window of the last run as it opens again: its sessions that still run, the first one to be shown. */
interface KeptWindow { scope?: string; sessionIds?: string[]; bounds?: object }

export interface SessionWindowsDeps {
  createPageWindow: (kind: string, spec: typeof SESSION_WINDOW_SPEC, options: { bounds: WindowBounds; inactive: boolean }) => BrowserWindow;
  getMainWindow: () => BrowserWindow | null | undefined;
  activeSessions: Map<string, WindowedSession>;
  sessionNotices: {
    clientClosed(client: string): void;
    setViewing(client: string, sessionId: string | null | undefined): boolean;
  };
  emit: (channel: string, ...args: unknown[]) => void;
  bringForward: (win: BrowserWindow) => void;
  changed: () => void;
  quitting: () => boolean;
  log: { error(message: string): void };
}

/** What a session window's page is told of its session, and of the window it was before a restart. */
function pageQuery(sessionId: string, session: WindowedSession | null, kept: KeptWindow | null): Record<string, string> {
  const query: Record<string, string> = { sessionWindow: sessionId };
  if (kept?.scope) Object.assign(query, { windowScope: kept.scope, windowSessions: (kept.sessionIds ?? []).slice(1).join('\n') });
  if (!session) return query;
  if (session.projectPath) query.projectPath = session.projectPath;
  query.kind = session.isPlainTerminal ? 'terminal' : 'cli';
  if (session.runtime && !session.isPlainTerminal) query.runtime = session.runtime;
  return query;
}

/**
 * A window in the list. One opened again has its sessions at once, before its page asks for them: at the start the
 * main window takes back every running session it finds free, and it would take these too.
 */
function windowEntry(win: BrowserWindow, sessionId: string, kept: KeptWindow | null, sessionFor: (id: string) => WindowedSession | null): SessionWindowEntry {
  const awaits = new Set((kept?.sessionIds ?? []).map(sessionFor).filter(session => session !== null));
  for (const session of awaits) session.owner = win.webContents.id;
  return { win, sessionId, adopted: false, scope: kept?.scope ?? sessionId, awaits };
}

/**
 * Whether the window `next` (null: the main one) becomes the session's owner. While the page of a window opened again
 * has not asked for it, the main window does not; that page does when it asks, though the session is its already.
 */
function takes(session: WindowedSession, next: number | null, windows: Map<number, SessionWindowEntry>): boolean {
  const previous = session.owner ?? null;
  const awaits = windows.get(Number(previous))?.awaits;
  return awaits?.has(session) ? next !== null && awaits.delete(session) : previous !== next;
}

/** A window with its sessions that still run, the one it was opened for first; that one alone when it has taken none yet. */
function describeWindow({ sessionId, scope, win }: SessionWindowEntry, sessions: Map<string, WindowedSession>, idOf: (session: WindowedSession) => string | null): OpenSessionWindow {
  const ids = [...new Set(sessions.values())].filter(s => s.owner === win.webContents.id && !s.exited).map(s => idOf(s)).filter(id => id !== null);
  ids.sort((a, b) => Number(b === sessionId) - Number(a === sessionId));
  return { win, scope, sessionIds: ids.length ? ids : [sessionId] };
}

/**
 * deps, all required:
 *   createPageWindow(kind, spec, { bounds }) → a BrowserWindow (main.js)
 *   getMainWindow()                          the main window, or null
 *   activeSessions                           main's Map of live sessions
 *   sessionNotices                           session-notices.js: what a window shows counts as seen
 *   emit(channel, ...args)                   broadcast.js
 *   bringForward(win)                        shows a window again (main.js)
 *   changed()                                a window opened, closed or took a session (app/open-windows.ts)
 *   quitting()                               the app is quitting: its windows close to come back, so the main window,
 *                                            still open for a moment, is not told to take their sessions and panes
 *   log                                      { error }
 */
export function createSessionWindows({ createPageWindow, getMainWindow, activeSessions, sessionNotices, emit, bringForward, changed, quitting, log }: SessionWindowsDeps) {
  const windows = new Map<number, SessionWindowEntry>(); // webContents id → { win, sessionId (opened for), adopted }

  const live = (win: BrowserWindow | null | undefined): win is BrowserWindow => !!win && !win.isDestroyed() && !win.webContents.isDestroyed();
  const mainContents = (): WebContents | null => {
    const main = getMainWindow();
    return main && !main.isDestroyed() ? main.webContents : null;
  };
  // sessionNotices keeps what each client has on screen; a window is one.
  const client = (wcId: number): string => `session-window:${wcId}`;

  /** The live session behind an id, also under the real id a re-key gave it. */
  function sessionFor(id: unknown): WindowedSession | null {
    if (typeof id !== 'string' || !id) return null;
    const session = activeSessions.get(id);
    if (session) return session;
    for (const s of activeSessions.values()) if (s.realSessionId === id) return s;
    return null;
  }

  /** The id the windows know a session by. */
  function idOf(session: WindowedSession): string | null {
    if (session.realSessionId) return session.realSessionId;
    for (const [key, s] of activeSessions) if (s === session) return key;
    return null;
  }

  /** The session window this webContents belongs to, or null. */
  function entryOf(webContents: WebContents | null | undefined): SessionWindowEntry | null {
    if (!webContents) return null;
    const entry = windows.get(webContents.id);
    return entry && live(entry.win) && entry.win.webContents === webContents ? entry : null;
  }

  const isSessionWindow = (webContents: WebContents | null | undefined): boolean => !!entryOf(webContents);

  /** The owner's webContents, null for the main window (or a window that is gone), or RETURNING. */
  function ownerOf(session: WindowedSession | null): WebContents | typeof RETURNING | null {
    if (!session || session.owner == null) return null;
    if (session.owner === RETURNING) return RETURNING;
    const entry = windows.get(session.owner);
    return entry && live(entry.win) ? entry.win.webContents : null;
  }

  /** The session window that owns a session, or null. */
  function ownerWindow(sessionId: unknown): BrowserWindow | null {
    const owner = ownerOf(sessionFor(sessionId));
    return (owner && owner !== RETURNING ? windows.get(owner.id) : undefined)?.win ?? null;
  }

  /** The window that shows a session: its owner, or one opened for it that has not taken it yet. */
  function windowFor(sessionId: unknown): BrowserWindow | null {
    const owner = ownerWindow(sessionId);
    if (owner) return owner;
    for (const entry of windows.values()) {
      if (!entry.adopted && entry.sessionId === sessionId && live(entry.win)) return entry.win;
    }
    return null;
  }

  function ownerChanged(session: WindowedSession, kind: string): void {
    const id = idOf(session);
    if (id) emit('session-owner-changed', id, kind, kind === 'main');
  }

  /** A session window that no longer owns anything closes. */
  function closeIfEmpty(wcId: number): void {
    const entry = windows.get(wcId);
    if (!entry || !live(entry.win)) return;
    for (const s of activeSessions.values()) if (s.owner === wcId) return;
    entry.win.close();
  }

  /**
   * The window `sender` takes the session: a session window, or else the main
   * window. A null sender (a remote call) changes nothing. Returns whether the
   * owner changed.
   */
  function takeOwnership(session: WindowedSession | null | undefined, sender: WebContents | null | undefined): boolean {
    if (!session || !sender || sender.isDestroyed()) return false;
    const entry = entryOf(sender);
    const next = entry ? sender.id : null;
    const previous = session.owner;
    if (!takes(session, next, windows)) return false;
    session.owner = next;
    if (entry) entry.adopted = true;
    ownerChanged(session, entry ? 'window' : 'main');
    if (typeof previous === 'number') closeIfEmpty(previous);
    changed();
    return true;
  }

  /**
   * open-terminal on a live session: `sender` takes it, then the replay of its
   * buffer goes to the owner (the main window when that is the owner), in the
   * same synchronous step. Nothing while it is RETURNING. Returns the
   * webContents the replay went to, or null.
   */
  function reattach(sessionId: string, session: WindowedSession, sender: WebContents | null | undefined): WebContents | null {
    takeOwnership(session, sender);
    const owner = ownerOf(session);
    if (owner === RETURNING) return null;
    const target = owner || mainContents();
    if (!target) return null;
    // If TUI is in alternate screen mode, send escape to switch into it
    if (session.altScreen && !session.isPlainTerminal) target.send('terminal-data', sessionId, '\x1b[?1049h');
    // Send buffered output for reattach
    for (const chunk of session.outputBuffer) target.send('terminal-data', sessionId, chunk);
    // Hide cursor after buffer replay — the live PTY stream or resize nudge
    // will re-show it at the correct position, avoiding a stale cursor artifact
    if (!session.isPlainTerminal) target.send('terminal-data', sessionId, '\x1b[?25l');
    target.send('terminal-replayed', sessionId);
    return target;
  }

  /** Whether a resize or close from `sender` may act on the session: its owner's, or a remote one. */
  function mayControl(session: WindowedSession | null, sender: WebContents | null | undefined): boolean {
    if (!sender) return true;
    const owner = ownerOf(session);
    if (owner === RETURNING) return false;
    if (owner) return sender === owner;
    return !isSessionWindow(sender);
  }

  /** The main window's sink skips what belongs to a session another window owns, or one on its way back. */
  function routesAway(channel: string, args: unknown[]): boolean {
    if (!routed.has(channel)) return false;
    return ownerOf(sessionFor(args[0])) !== null;
  }

  /** broadcast.js destination for the session windows. */
  function windowSink(channel: string, args: unknown[]): void {
    if (!windows.size) return;
    if (routed.has(channel)) {
      const owner = ownerOf(sessionFor(args[0]));
      if (owner && owner !== RETURNING) owner.send(channel, ...args);
      return;
    }
    if (!windowEvents.has(channel)) return;
    const owner = channel === 'session-owner-changed' ? ownerOf(sessionFor(args[0])) : null;
    for (const { win } of windows.values()) {
      if (!live(win)) continue;
      if (channel === 'session-owner-changed') {
        win.webContents.send(channel, args[0], args[1], args[1] === 'window' && owner === win.webContents);
      } else {
        win.webContents.send(channel, ...args);
      }
    }
  }

  /** A window for the session at the main window's size, a little down and right, or where `kept` was; or the one it has. */
  async function open(sessionId: unknown, kept: KeptWindow | null = null): Promise<void> {
    if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 200) return;
    const existing = windowFor(sessionId);
    if (existing) {
      bringForward(existing);
      return;
    }
    const main = getMainWindow();
    if (!main || main.isDestroyed()) return;
    const b = main.getBounds();
    // A second one does not hide the first.
    const offset = OFFSET * ([...windows.values()].filter(e => live(e.win)).length + 1);
    const win = createPageWindow('session', SESSION_WINDOW_SPEC, {
      bounds: { x: b.x + offset, y: b.y + offset, width: b.width, height: b.height, ...kept?.bounds }, inactive: !!kept,
    });
    const wcId = win.webContents.id;
    windows.set(wcId, windowEntry(win, sessionId, kept, sessionFor));
    changed();
    // Its sessions are on their way back as soon as its page is gone, not only
    // at the window's closed event: no output streams to the main window in
    // between. onClosed acts once.
    win.webContents.once('destroyed', () => onClosed(wcId));
    win.on('closed', () => onClosed(wcId));
    try {
      await win.loadFile(INDEX_PAGE, { query: pageQuery(sessionId, sessionFor(sessionId), kept) });
    } catch (err) {
      // Closed before its page loaded: nothing to do.
      if (win.isDestroyed()) return;
      // Any other failure would leave a blank window that open() and focus()
      // keep bringing forward: it goes.
      log.error(`[session-windows] could not load the window of ${sessionId}: ${String(fieldsOf(err).message || err)}`);
      win.close();
    }
  }

  /** The open windows as the next start opens them again. */
  const describe = (): OpenSessionWindow[] => [...windows.values()].filter(e => live(e.win)).map(e => describeWindow(e, activeSessions, idOf));
  const runs = (sessionId: string): boolean => sessionFor(sessionId)?.exited === false;

  function focus(sessionId: unknown): boolean {
    const win = windowFor(sessionId);
    if (!win) return false;
    bringForward(win);
    return true;
  }

  function close(sessionId: unknown): boolean {
    const win = windowFor(sessionId);
    if (!win) return false;
    win.close();
    return true;
  }

  /** With the main window. */
  function closeAll(): void {
    for (const { win } of [...windows.values()]) if (!win.isDestroyed()) win.close();
  }

  /** A session window closed: its sessions are on their way back to the main window. */
  function onClosed(wcId: number): void {
    if (!windows.delete(wcId)) return;
    for (const session of new Set(activeSessions.values())) {
      if (session.owner !== wcId) continue;
      session.owner = RETURNING;
      if (!quitting()) ownerChanged(session, RETURNING);
    }
    sessionNotices.clientClosed(client(wcId));
    changed();
  }

  /** A session window asks the main window to start a session for it (session-window-run). */
  function run(sender: WebContents | null | undefined, name: unknown, args: unknown): boolean {
    const entry = entryOf(sender);
    if (!entry || typeof name !== 'string' || !SESSION_WINDOW_RUN.has(name) || !isList(args)) return false;
    const main = mainContents();
    if (!main) return false;
    main.send('session-window-run', name, args, entry.win.webContents.id);
    return true;
  }

  /** The main window hands a session to a session window, which adopts it by reattaching it (move-session-to-window); `token`: of the launch it was. */
  function move(sender: WebContents | null | undefined, sessionId: unknown, windowId: number, token?: unknown): boolean {
    if (!sender || sender !== mainContents()) return false;
    if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 200) return false;
    const entry = windows.get(windowId);
    if (!entry || !live(entry.win)) return false;
    entry.win.webContents.send('move-session-to-window', sessionId, ...(typeof token === 'string' && token.length <= 200 ? [token] : []));
    return true;
  }

  /** The session on a session window's screen, or null (session-window-viewing). */
  function viewing(sender: WebContents | null | undefined, sessionId: unknown): boolean {
    const entry = entryOf(sender);
    if (!entry) return false;
    const id = typeof sessionId === 'string' && sessionId && sessionId.length <= 200 ? sessionId : null;
    return sessionNotices.setViewing(client(entry.win.webContents.id), id);
  }

  return {
    ownerOf, ownerWindow, windowFor, isSessionWindow, takeOwnership, reattach, mayControl, routesAway, windowSink,
    open, openAgain: (kept: KeptWindow) => open(kept.sessionIds?.[0], kept), describe, runs, focus, close, closeAll, onClosed, run, move, viewing,
  };
}

/**
 * get-session-owners: the sessions session windows own now, by the id the
 * windows know them by. A main window that was loaded again asks, so it shows
 * them as being in their windows instead of taking them back.
 */
export function registerSessionOwners(ipcMain: HandleTarget, { activeSessions, sessionWindows }: {
  activeSessions: Map<string, WindowedSession>;
  sessionWindows: { ownerOf(session: WindowedSession): WebContents | typeof RETURNING | null };
}): void {
  handle(ipcMain, 'getSessionOwners', () => [...activeSessions].flatMap(([key, session]) => {
    const owner = sessionWindows.ownerOf(session);
    return owner && owner !== RETURNING ? [session.realSessionId || key] : [];
  }));
}
