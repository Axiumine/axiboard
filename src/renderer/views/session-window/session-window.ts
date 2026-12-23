// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- A session in a window of its own ---
// index.html?sessionWindow=<id> (main opens it, app/session-windows): the same
// page as the main window, with the terminal area alone (style.css
// body.session-window). It shows a session as the Session tab does: its
// header, its terminal and its split panes, whose layouts are kept under the
// scope 'window:<id>' (tile-view.ts tileState.scope). Reattaching a session is
// what takes its output (open-terminal makes the window that asks its owner),
// so at start the window opens its own session and nothing else: the shell's
// boot branch (app/shell/init.ts) calls startSessionWindow and returns, and the gates beside each
// PROJECT_WINDOW skip what only the main window does.
//
// The main window has the lists and starts the sessions: launchNewSession, and openRawTerminalSession for a terminal
// that is not running yet, are relayed to it (session-window-run). It starts the session without showing it, then hands
// it over (move-session-to-window), and this window adopts it by reattaching it. Only then does the relayed call
// resolve, so a split here (splitSession) places its new pane as it does in the main window, and the session has its
// launch on a row here too (launch-record.ts), so that Resume here starts it as it was started. A session another
// window takes leaves this one, and the window closes once its last session has ended. The window's title is the
// session's name, its pin keeps it above the others (tool-window.js), and the session on its screen counts as seen in
// the main window (setSessionWindowViewing).
//
// Every window, the main one too: a terminal that reattaches a live session
// gets the session's buffer replayed, and xterm would answer again every
// terminal query in it (cursor position, device attributes), typing stale
// replies into the program: a shell shows them at its prompt. Its replies are
// held from the moment the terminal is made (createTerminalEntry's hook) until
// xterm has read the whole replay, which main ends with terminal-replayed:
// open-terminal's answer can come before the replay's chunks, so it only says
// whether a replay comes at all (endTerminalReplay, after open-terminal in
// openSession and openRawTerminalSession). The main window's terminal of a
// session shown in a window answers nothing either (entry.shadow, host.ts).
// Both through xterm's disableStdin.
//
// This was the classic script session-window.js (R19). It has no view of its
// own: the window's terminal is shown by openSession/showSession as in the
// main window (terminal-manager, tile-view), and the pin button is the
// element tool-window.js's setupWindowPin fills. installSessionWindow()
// does what the script did when loaded (its names are page globals only in the tests' worlds): body.session-window, the terminal-replayed listener
// (every window), and in a session window the window.api listeners and the
// DOMContentLoaded listener that wraps the chains of launchNewSession,
// openRawTerminalSession, showSession and navigateSession, at the same moment
// the classic script replaced them on window (every module has been imported by
// then; callers go through the chains). The islands bundle installs it in the
// place the script's tag had among the others.
//
// What it used as page globals it imports (R23): the app's state from
// app/shell/state.ts, the terminal manager's functions and the tile view's.
// openSession and showSession are the shell's and the terminal manager's chains,
// which this window wraps at DOMContentLoaded (onSessionWindowPageReady).
// Calls between this module's own published functions go through `calls` at call
// time, so one a test replaced is the one that runs.
import { app, openSessions, sessionMap } from '../../app/shell/state';
import { setSessionWindowInfo } from '../../app/shell/window-mode';
import { openSession, wrapLaunchNewSession } from '../../app/shell/open-session';
import { recordRelayedLaunch } from '../../app/shell/launch-record';
import { startFailedElsewhere, wrapOpenRawTerminalSession } from '../dialogs/session-launch';
import type { LaunchNewSessionFn } from '../../app/shell/open-session';
import { destroySession, flushTerminalBuffer, persistedTerminalSessions, showSession, wrapShowSession } from '../../terminal/terminal-manager';
import { wrapNavigateSession } from '../grid/grid-view';
import { setupWindowPin } from '../../ui/tool-window';
import { placeTileSplit, removeFromSplit, tileCurrentId, tileStore, tileViewState } from '../tiles/tile-view';
import { restoredWindow } from './restored-window';
import type { SessionStateAnswer } from '../../../common/ipc/types';
import { present } from '../../../common/present';
import { isList } from '../../../common/unknown-values';

// ---- Types ----

interface WindowSession {
  sessionId: string;
  [key: string]: unknown;
}

/** An openSessions entry, the fields this file reads and sets. */
export interface ReplayEntry {
  session?: WindowSession;
  terminal: {
    options: { disableStdin?: boolean };
    write(data: string, callback?: () => void): void;
  };
  element?: HTMLElement;
  closed?: boolean;
  shadow?: boolean;
  replaying?: boolean;
  replayTimer?: ReturnType<typeof setTimeout> | 0;
}

interface Relay {
  id: string | null;
  token?: string | null;
  timer: ReturnType<typeof setTimeout> | 0;
  settle: (value: string | null) => void;
}

interface OpenResult { ok?: boolean; reattached?: boolean; error?: string }
/** openRawTerminalSession as this window wraps it, whatever session and answer the real one takes and gives. */
type OpenRaw<S, R> = (session: S, options?: { show?: boolean }) => R;

// ---- openSession and showSession ----

// openSession and showSession run their chains (their owners' hooks; this window wraps showSession).
const openSessionNow = (session: WindowSession): Promise<unknown> => openSession(session);
const showSessionNow = (id: string): unknown => showSession(id);

/** The open sessions as this window reads them. */
const replayEntries = (): Map<string, ReplayEntry> => openSessions;

// ---- The window ----

/** The session this window was opened for, from ?sessionWindow=<id>; null in any other window. */
export const SESSION_WINDOW: { sessionId: string } | null = (() => {
  try {
    const sessionId = new URLSearchParams(location.search).get('sessionWindow');
    return sessionId ? { sessionId } : null;
  } catch { return null; }
})();
// The shell's state answers sessionWindow() with it (the page globals of the tests are testing/page-names).
setSessionWindowInfo(SESSION_WINDOW);

// ---- Terminal replies while a reattach replays (every window) ----

// A reattach that never answers does not leave its terminal mute for good.
export const REPLAY_HOLD_MS = 15000;
// Ids this window is about to reattach though activePtyIds may not know them yet.
export const replayExpected = new Set<string>();

/** The terminal answers and takes input, unless it is reading a replay or stands for a session shown in another window. */
export function muteTerminalInput(entry: ReplayEntry): void {
  try {
    entry.terminal.options.disableStdin = !!(entry.replaying || entry.shadow);
  } catch (err) {
    // The replay's protection rests on this: say so when it cannot be set (a terminal already disposed).
    console.warn('[session window] Could not set whether the terminal of', entry?.session?.sessionId, 'answers:', err);
  }
}

export function holdTerminalReplies(entry: ReplayEntry): void {
  entry.replaying = true;
  clearTimeout(entry.replayTimer);
  entry.replayTimer = setTimeout(() => calls.releaseTerminalReplies(entry), REPLAY_HOLD_MS);
  calls.muteTerminalInput(entry);
}

export function releaseTerminalReplies(entry: ReplayEntry): void {
  clearTimeout(entry.replayTimer);
  entry.replayTimer = 0;
  entry.replaying = false;
  calls.muteTerminalInput(entry);
}

/** createTerminalEntry's hook: a terminal made for a live session is about to get its replay. */
export function beginTerminalReplay(entry: ReplayEntry | null | undefined): void {
  const id = entry?.session?.sessionId;
  if (!id) return;
  const live = replayExpected.has(id) || app.activePtyIds.has(id);
  if (live) calls.holdTerminalReplies(entry as ReplayEntry);
}

/**
 * After open-terminal answered (openSession, openRawTerminalSession, Bring
 * back): a session that was started instead of reattached (it had ended
 * meanwhile) has no replay, and answers at once. A reattached one waits for
 * the end of its replay (onTerminalReplayed below).
 */
export function endTerminalReplay(entry: ReplayEntry | null | undefined, result: OpenResult | null | undefined): void {
  if (entry?.replaying && !result?.reattached) calls.releaseTerminalReplies(entry);
}

/** The whole replay came: what is still buffered is written now, and the terminal answers again once xterm has read it. */
export function onTerminalReplayed(id: string): void {
  const entry = replayEntries().get(id);
  if (!entry?.replaying) return;
  flushTerminalBuffer(id);
  entry.terminal.write('', () => calls.releaseTerminalReplies(entry));
}

// ---- A session's id that changed while its window opened ----
// Codex's real id, or a fork's, can come between the moment a window opens for
// a session and the moment its page hears of it. The main window keeps the
// last changes (host.ts), so the window opens the session under its new id
// instead of starting a new one under the old.

export const SESSION_REKEYS_KEY = 'sessionRekeys.v1';
export const SESSION_REKEYS_MAX = 20;

export function readSessionRekeys(): Array<[string, string]> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(SESSION_REKEYS_KEY) || '[]');
    if (!isList(saved)) return [];
    return saved.filter((pair): pair is [string, string] => isList(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string');
  } catch { return []; }
}

export function rememberSessionRekey(oldId: unknown, newId: unknown): void {
  if (typeof oldId !== 'string' || typeof newId !== 'string' || !oldId || !newId || oldId === newId) return;
  const kept = calls.readSessionRekeys().filter(([from]) => from !== oldId);
  kept.push([oldId, newId]);
  try { localStorage.setItem(SESSION_REKEYS_KEY, JSON.stringify(kept.slice(-SESSION_REKEYS_MAX))); } catch { /* full or unavailable */ }
}

// ---- Window layouts left from before ----
// A session window keeps its panes under the scope 'window:<id>' (tileLayouts.v1).
// At a main window's first load those of the windows that do not come back
// with it are left from before (restored-window.ts), and so is, at the first
// load of a window the user opens, its own scope's (an earlier window of the
// same session). A reload keeps them: sessionStorage outlives it.

export const SESSION_WINDOW_LAYOUTS_CHECKED = 'sessionWindowLayouts.checked';

/** Drops, once per page, the window layouts whose scope `stale(scope)` names. */
export function dropStaleWindowLayouts(stale: (scope: string) => boolean): void {
  if (sessionStorage.getItem(SESSION_WINDOW_LAYOUTS_CHECKED)) return;
  sessionStorage.setItem(SESSION_WINDOW_LAYOUTS_CHECKED, '1');
  const store = tileStore();
  for (const layout of store.all()) if (stale(layout.scope)) store.drop(layout.id);
}

/** The id a session has now: through the changes this page heard of, then those the main window kept. */
export function currentSessionId(id: string): string {
  id = tileCurrentId(id);
  const rekeys = new Map(calls.readSessionRekeys());
  for (let hops = 0, next = rekeys.get(id); hops < 8 && next !== undefined; hops++, next = rekeys.get(id)) id = next;
  return id;
}

// ---- The session window ----

// A start the main window was asked for and never handed over.
export const SESSION_WINDOW_RELAY_MS = 20000;
// Starts relayed to the main window, oldest first: { id (a terminal's, known up front) or null, token (a launch's, see launchFromSessionWindow), settle(id or null) }.
export const sessionWindowRelays: Relay[] = [];
// Ids being adopted: their showSession is left to whoever asked for them.
export const sessionWindowQuiet = new Set<string>();
let launchesRelayed = 0; // each launch relayed carries a token (relayId) of its own, which main hands back when its start fails

/**
 * A session as this window can open it: what the lists know, else main's own
 * description of a live session (one the main window has just started is in
 * no list here yet). Null for one that is neither.
 */
export async function sessionToOpen(id: string): Promise<WindowSession | null> {
  const known = sessionMap().get(id) || persistedTerminalSessions().find(s => s.sessionId === id);
  if (known) return known;
  let state: SessionStateAnswer | null = null;
  try {
    const states = await window.api.getSessionStates() || [];
    state = states.find(s => s.sessionId === id && !s.exited) || null;
  } catch (err) {
    console.warn('[session window] Could not ask main which sessions run:', err);
  }
  if (!state) return null;
  const terminal = state.type === 'terminal';
  const now = new Date().toISOString();
  const session: WindowSession = {
    sessionId: id,
    summary: terminal ? 'Terminal' : 'New session',
    firstPrompt: '',
    projectPath: state.projectPath,
    projectId: state.projectId || null,
    trackId: state.trackId || null,
    name: null,
    starred: 0,
    archived: 0,
    messageCount: 0,
    modified: now,
    created: now,
    ...(terminal ? { type: 'terminal' } : { runtime: state.runtime || 'claude' }),
  };
  sessionMap().set(id, session);
  return session;
}

/** The shell's boot branch (app/shell/init.ts): the window opens its own session, which makes it its owner. */
export async function startSessionWindow(): Promise<void> {
  const own = present(SESSION_WINDOW, 'session window');
  // The window's own layouts, when the page has the tile view (every window of the app; not the goldens' pages
  // without tiles). Asked when called, as the script did.
  const tiles = tileViewState();
  const restored = restoredWindow();
  if (tiles.tileState !== undefined) {
    const state = tiles.tileState;
    state.scope = `window:${restored?.scope ?? own.sessionId}`;
    if (!restored) calls.dropStaleWindowLayouts(scope => scope === state.scope);
  }
  calls.installSessionWindowChrome();
  const id = calls.currentSessionId(own.sessionId);
  const session = await calls.sessionToOpen(id);
  // Gone before the window could open it (a terminal that ended, a start that failed).
  if (!session) {
    console.warn('[session window] Nothing to open for', id, '(it ended, or main could not say): the window closes');
    window.close();
    return;
  }
  // The other panes first: the window's own session is shown with them.
  for (const other of restored?.others ?? []) {
    await calls.adoptMovedSession(other).catch((err: unknown) => console.warn('[session window] Could not bring back', other, err));
  }
  await openSessionNow(session);
}

/** The pin, the title, and what the window tells main it shows. */
export function installSessionWindowChrome(): void {
  const controls = document.getElementById('terminal-header-controls');
  if (controls) {
    // The element tool-window.js's setupWindowPin draws and wires (the pin of every tool window).
    const pin = document.createElement('button');
    pin.type = 'button';
    pin.id = 'session-window-pin';
    pin.className = 'tool-window-btn';
    controls.appendChild(pin);
    setupWindowPin(pin);
  }
  const name = document.getElementById('terminal-header-name');
  const idEl = document.getElementById('terminal-header-id');
  const follow = () => {
    document.title = (name?.textContent as string | undefined)?.trim() || 'Session';
    // On screen, the session in focus counts as seen in the main window too.
    window.api.setSessionWindowViewing(document.hidden ? null : app.activeSessionId || null);
  };
  if (typeof MutationObserver === 'function') {
    const observer = new MutationObserver(follow);
    for (const node of [name, idEl]) if (node) observer.observe(node, { childList: true, characterData: true, subtree: true });
  }
  document.addEventListener('visibilitychange', follow);
  follow();
}

/** A start asked of the main window: the id of the session it hands over, once adopted here, or null. */
export function relayToMainWindow(name: string, args: unknown[], id: string | null = null, token: string | null = null): Promise<string | null> {
  return new Promise(resolve => {
    const relay: Relay = {
      id,
      token,
      timer: 0,
      settle: value => {
        const at = sessionWindowRelays.indexOf(relay);
        if (at === -1) return;
        sessionWindowRelays.splice(at, 1);
        clearTimeout(relay.timer);
        resolve(value);
      },
    };
    sessionWindowRelays.push(relay);
    relay.timer = setTimeout(() => {
      if (!sessionWindowRelays.includes(relay)) return;
      console.warn(`[session window] The main window did not hand over the session of ${name} in time`);
      relay.settle(null);
    }, SESSION_WINDOW_RELAY_MS);
    Promise.resolve()
      .then(() => window.api.sessionWindowRun(name, args))
      .then(sent => {
        if (sent) return;
        console.warn(`[session window] The main window refused ${name}`);
        relay.settle(null);
      }, (err: unknown) => {
        console.warn(`[session window] Could not ask the main window for ${name}:`, err);
        relay.settle(null);
      });
  });
}

/** launchNewSession here: the main window starts it, then it is shown here unless `focus` is false. Its launch is kept here too, for Resume. */
export async function launchFromSessionWindow(
  project: Parameters<LaunchNewSessionFn>[0],
  sessionOptions?: Parameters<LaunchNewSessionFn>[1],
  { focus = true, ...rest }: NonNullable<Parameters<LaunchNewSessionFn>[2]> = {},
): Promise<string | undefined> {
  const token = `launch-${++launchesRelayed}`;
  const id = await calls.relayToMainWindow('launchNewSession', [project, sessionOptions || null, { ...rest, focus: false, relayId: token }], null, token);
  if (id) recordRelayedLaunch(id, project, sessionOptions);
  if (id && focus) showSessionNow(id);
  return id || undefined;
}

/**
 * openRawTerminalSession here, around the real one (`open`): a terminal that
 * runs, or one being adopted, is reattached here; a new one is started by the
 * main window and handed over.
 */
export function terminalFromSessionWindow<S extends { sessionId: string } | null | undefined, R>(open: OpenRaw<S, Promise<R>>): OpenRaw<S, Promise<R | OpenResult>> {
  return async (session, options = {}): Promise<R | OpenResult> => {
    const id = session?.sessionId;
    if (!id || replayExpected.has(id) || app.activePtyIds.has(id)) return open(session, options);
    const adopted = await calls.relayToMainWindow('openRawTerminalSession', [session, { show: false }], id);
    if (!adopted) return { ok: false, error: 'The main window did not start the terminal.' };
    if (options.show !== false) showSessionNow(adopted);
    return { ok: true, reattached: true };
  };
}

/**
 * move-session-to-window: a session the main window started for this one
 * comes in. It is reattached here, which makes this window its owner, and
 * the start that asked for it resolves (a terminal's by its id, a launch's by
 * its token: two can come in either order); one nobody here waits for any more
 * goes beside the session in focus.
 */
export async function adoptMovedSession(movedId: string, token?: string): Promise<void> {
  const id = calls.currentSessionId(movedId);
  const relay = sessionWindowRelays.find(r => r.id === movedId || r.id === id)
    || sessionWindowRelays.find(r => (token ? r.token === token : !r.id));
  const session = await calls.sessionToOpen(id);
  if (!session) {
    relay?.settle(null);
    return;
  }
  replayExpected.add(id);
  sessionWindowQuiet.add(id);
  try {
    await openSessionNow(session);
  } finally {
    replayExpected.delete(id);
    sessionWindowQuiet.delete(id);
  }
  const adopted = !!replayEntries().get(id) && !replayEntries().get(id)?.closed;
  if (relay) relay.settle(adopted ? id : null);
  else if (adopted && app.activeSessionId) placeTileSplit(app.activeSessionId, id);
}

/** relayed-start-failed: what this window asked of the main window did not start. The start with that terminal id or token ends at once, the others go on waiting; the reason is shown. */
export function relayedStartFailed(startId: string | null, error: string): void {
  startFailedElsewhere(startId, error);
  sessionWindowRelays.find(relay => !!startId && (relay.id === startId || relay.token === startId))?.settle(null);
}

/** Another window took a session shown here (the main window opened it): it leaves this window. */
export function leaveSessionWindow(id: string): void {
  const entry = replayEntries().get(id);
  if (!entry) return;
  entry.shadow = true;
  calls.muteTerminalInput(entry);
  removeFromSplit(id);
  // Its history and its saved terminal are the other window's now.
  destroySession(id, { forgetPersisted: false, preserveHistory: true });
  const next = [...replayEntries().keys()][0];
  if (app.activeSessionId === id && next) showSessionNow(next);
}

/**
 * What the classic script did on DOMContentLoaded in a session window, in the same order: launchNewSession and
 * openRawTerminalSession and showSession through their owners' hooks (app/shell/open-session.ts,
 * views/dialogs/session-launch.ts, terminal/terminal-manager.ts); navigateSession through grid-view's hook.
 */
export function onSessionWindowPageReady(): void {
  const launchHere: LaunchNewSessionFn = calls.launchFromSessionWindow;
  wrapLaunchNewSession(() => launchHere);
  wrapOpenRawTerminalSession(open => calls.terminalFromSessionWindow(open));
  wrapShowSession(show => id => (sessionWindowQuiet.has(id) ? undefined : show(id)));
  // Cmd+Shift+[ / ] and Cmd+Arrows would open the sidebar's other sessions here.
  wrapNavigateSession(() => () => {});
}

// ---- The page globals of the tests' worlds (testing/page-names) ----

/** Every function the classic script declared, as the page global it was. */
const functions = {
  muteTerminalInput, holdTerminalReplies, releaseTerminalReplies, beginTerminalReplay, endTerminalReplay,
  onTerminalReplayed, readSessionRekeys, rememberSessionRekey, dropStaleWindowLayouts, currentSessionId,
  sessionToOpen, startSessionWindow, installSessionWindowChrome, relayToMainWindow, launchFromSessionWindow,
  terminalFromSessionWindow, adoptMovedSession, leaveSessionWindow,
};

type SessionWindowPage = typeof functions;

/** The functions the calls between them go through: a test's world replaces one by assigning its name (testing/page-names). */
const calls: SessionWindowPage = { ...functions };

/** The constants and the state the classic script declared. */
const constants = {
  SESSION_WINDOW, REPLAY_HOLD_MS, replayExpected, SESSION_REKEYS_KEY, SESSION_REKEYS_MAX,
  SESSION_WINDOW_LAYOUTS_CHECKED, SESSION_WINDOW_RELAY_MS, sessionWindowRelays, sessionWindowQuiet,
};

/** What the tests' page names publish (testing/page-names/views/session-window/session-window.ts): the functions, the table the calls between them go through, and the constants. */
export const sessionWindowPage = { functions, calls, constants };

/**
 * What session-window.js did when loaded: body.session-window, the terminal-replayed listener, and in a
 * session window its own listeners and the DOMContentLoaded replacements.
 */
export function installSessionWindow(): void {
  if (typeof document === 'undefined') return;
  if (SESSION_WINDOW) document.body.classList.add('session-window');
  // The classic script asked window.api unguarded (a page without it threw); the bundle goes on without it.
  if (!window.api) return;
  window.api.onTerminalReplayed(id => calls.onTerminalReplayed(id));
  if (!SESSION_WINDOW) return;
  // Every script has run by then: the chains are wrapped at that moment, as project-window.js does.
  document.addEventListener('DOMContentLoaded', () => onSessionWindowPageReady(), { once: true });
  window.api.onMoveSessionToWindow((id, token) => calls.adoptMovedSession(id, token)
    .catch((err: unknown) => console.warn('[session window] Could not adopt the session', id, err)));
  window.api.onRelayedStartFailed((startId, error) => relayedStartFailed(startId, error));
  window.api.onSessionOwnerChanged((id, _kind, mine) => { if (!mine) calls.leaveSessionWindow(id); });
  // One of its sessions ended: once the shell (ipc.ts) has dealt with it, a window left with none closes.
  window.api.onProcessExited(id => {
    if (openSessions.has(id)) setTimeout(() => { if (!openSessions.size) window.close(); }, 0);
  });
}
