// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Terminal management ---
// Key bindings, write buffering, xterm instance lifecycle, drag-and-drop.
//
// The app's state (openSessions, activeSessionId, gridViewActive, sessionMap,
// activePtyIds, the elements) is app/shell/state.ts's; the grid, the shell, the
// plans, the tiles, the task runner and the project page, which import this
// module, are reached through terminal-host.ts (gridCards is the grid's). The
// files panel, the app's shortcuts (app/shortcuts/bindings.ts) and the project
// helpers' projectForSession and forgetProjectSessionState are imported (R23g). xterm and its add-ons
// are imported from their packages. Nothing is published on window: the other
// modules import isMac, terminalWriteBuffers, createTerminalEntry, showSession...
// (the tests' page globals are testing/page-names/terminal/terminal-manager.ts).
import { Terminal } from '@xterm/xterm';
import type { IDisposable } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { UnicodeGraphemesAddon } from '@xterm/addon-unicode-graphemes';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { createLinkHandler, createTooltip } from '../../../shared/src/terminal-links';
import type { FileTarget, LinkEvent, LinkHandlerOptions } from '../../../shared/src/terminal-links';
import { appTerminalTheme, appTheme, terminalContrast, terminalTheme } from './terminal-themes';
import { isMac } from './platform';
import { attachTerminalMenu } from './terminal-clipboard';
import { commandOf, isShortcut } from '../app/shortcuts/bindings';
import { fitAndScroll, isAtBottom, safeFit } from './terminal-fit';
import { createTerminalZoomAddon, setTerminalFit, terminalFontSize, terminalInitialRows } from './terminal-zoom';
import { replaceable } from '../app/shell/replaceable';
import { pageGpu } from './terminal-gpu';
import { armFlush, terminalWriteBuffers, writeWithinBudget } from './write-buffer';
import type { TerminalWriteBuffer } from './write-buffer';
import { queryAllInPage, queryInPage } from '../views/sidebar/owner-document';
import { app, el, openSessions, sessionMap } from '../app/shell/state';
import { clearNotifications } from '../app/shell/activity';
import { genUiIdOfUri } from './genui-links';
import { mountTerminalFind } from './terminal-find';
import type { SearchDecorations, TerminalFind } from './terminal-find';
import { openGenUiDialog } from '../views/genui/open';
import { openFileInPanel } from '../views/files/file-panel';
import { noteScreen } from '../app/nav/note-screen';
import { projectHelpers } from '../views/projects/helpers-island';
import { present } from '../../common/present';
import { maybe } from '../../common/maybe';
import type { Optional } from '../../common/maybe';
import { sessions, type TerminalEntry, type TerminalSession } from './terminal-entries';
import { decodeOsc52Payload } from './terminal-input';
import { guardNewlineKeys, typingKey } from './terminal-typing-keys';
import { chooseTerminalFile } from './terminal-file-choices';
import { registerTerminalLinks } from './terminal-link-providers';
import { setupDragAndDrop } from './terminal-dnd';
import { replayHooks } from './replay-hooks';
import { terminalHost } from './terminal-host';
import { forgetPersistedTerminalSession, forgetTerminalHistory, persistTerminalSession, restoreTerminalHistory, saveTerminalHistory, scheduleTerminalHistorySave } from './terminal-history';

export type { TerminalEntry, TerminalSession } from './terminal-entries';

/** A keydown as the key handler sees it (`_handled` tells the page's own listeners). */
type TerminalKeyEvent = KeyboardEvent & { _handled?: boolean };

// --- Terminal key bindings ---
// Shift+Enter → kitty protocol (CSI 13;2u) so Claude Code treats it as newline, not submit.
// Two layers needed:
//   1. attachCustomKeyEventHandler returning false — blocks xterm's key pipeline (onKey/onData)
//   2. preventDefault on capture-phase keydown — prevents browser inserting \n into textarea
// isMac: the platform (platform.ts), which the other modules import from there
// (the page global isMac of the old terminal script).
export { platformIsMac } from './platform';

export { isImeComposing, shouldSendSpaceDirectly, decodeOsc52Payload } from './terminal-input';

/** Cmd/Ctrl+F: open the terminal search bar. */
function findKey(e: TerminalKeyEvent, onFind: (() => void) | undefined): boolean | null {
  if (e.key === 'f' && (isMac() ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey) {
    if (e.type === 'keydown' && onFind) onFind();
    return false;
  }
  return null;
}

// Cmd+Left/Right go to the start or end of the line, as in other Mac
// terminals (Ctrl+A / Ctrl+E). Off the Mac, Ctrl+Left/Right stays xterm's
// word jump. Only the grid keeps them for moving between cards.
function lineJumpKey(e: TerminalKeyEvent, getSessionId: () => string): boolean | null {
  if (!terminalHost.grid.isLineJumpKey(e) || app.gridViewActive) return null;
  e._handled = true;
  if (!isMac()) return true;
  if (e.type === 'keydown') window.api.sendInput(getSessionId(), e.key === 'ArrowLeft' ? '\x01' : '\x05');
  return false;
}

/** The app's own keys that move between sessions and views: what the handler answers, null for any other key. */
function appKey(e: TerminalKeyEvent, getSessionId: () => string): boolean | null {
  // Cmd/Ctrl+Shift+G, until the user changes it → toggle grid view
  if (isShortcut('session-overview', e)) {
    if (e.type === 'keydown') {
      e._handled = true;
      terminalHost.grid.toggleGridView();
    }
    return false;
  }

  const lineJump = lineJumpKey(e, getSessionId);
  if (lineJump !== null) return lineJump;

  // Session navigation: Previous and Next session, Cmd+Up/Down (and Cmd+Arrow in the grid)
  if (terminalHost.grid.isSessionNavKey(e)) {
    if (e.type === 'keydown') {
      e._handled = true;
      terminalHost.grid.handleSessionNavKey(e);
    }
    return false;
  }

  // Any other shortcut of the app (Settings › Shortcuts): the page runs it
  // from the document's keydown; the terminal does not type it.
  if (commandOf(e)) return false;
  return null;
}

export function setupTerminalKeyBindings(terminal: Terminal, container: HTMLElement, getSessionId: () => string, { onFind }: { onFind?: () => void } = {}): void {
  terminal.attachCustomKeyEventHandler((e: TerminalKeyEvent) => findKey(e, onFind) ?? appKey(e, getSessionId) ?? typingKey(e, terminal, getSessionId));

  attachTerminalMenu(terminal, container);

  guardNewlineKeys(container);
}

// Fitting a terminal to its container: terminal-fit.ts.
export { fitAndScroll, isAtBottom, safeFit } from './terminal-fit';

// --- Terminal write buffering ---
// Batch incoming terminal data to coalesce IPC chunks into fewer write() calls.
export const ESC_SYNC_START = '\x1b[?2026h';
export const ESC_SYNC_END = '\x1b[?2026l';
export const SYNC_BUFFER_TIMEOUT = 500; // max ms to hold data waiting for sync end
// The buffers themselves: write-buffer.ts.
export { terminalWriteBuffers };
export type { TerminalWriteBuffer };

export { TERMINAL_HISTORY_KEY, PERSISTED_TERMINALS_KEY, terminalBufferText, restoredTerminalHistoryAnsi, forgetTerminalHistory, persistedTerminalRecord, parsePersistedTerminalSessions, persistedTerminalSessions, persistTerminalSession, forgetPersistedTerminalSession, rekeyTerminalHistory } from './terminal-history';

export function flushTerminalBuffer(sessionId: string): void {
  const buf = terminalWriteBuffers.get(sessionId);
  if (!buf) return;
  clearTimeout(buf.timerId);
  cancelAnimationFrame(buf.rafId);
  terminalWriteBuffers.delete(sessionId);

  const entry = sessions().get(sessionId);
  if (!entry) return;

  const wasAtBottom = isAtBottom(entry.terminal);
  const savedViewportY = entry.terminal.buffer.active.viewportY;
  writeWithinBudget(entry.terminal, buf.chunks.join(''), () => {
    scheduleTerminalHistorySave(entry);
    if (sessionId !== app.activeSessionId) return;
    if (wasAtBottom) {
      entry.terminal.scrollToBottom();
    } else {
      // Restore scroll position so redraws don't yank the user away
      entry.terminal.scrollLines(savedViewportY - entry.terminal.buffer.active.viewportY);
    }
  });
}

export function scheduleFlush(sessionId: string, buf: TerminalWriteBuffer): void {
  armFlush(buf, () => flushTerminalBuffer(sessionId));
}

// --- Terminal lifecycle helpers ---

/** What the links of a terminal do: find the files, open them, show the tooltip. The entry is read at click time. */
function terminalLinkActions(linkTooltip: ReturnType<typeof createTooltip<HTMLElement>>, getEntry: () => TerminalEntry): Omit<LinkHandlerOptions, 'getSession'> {
  const linkActions = {
    getContext: () => {
      const entry = getEntry();
      const found = projectHelpers().projectForSession(entry.session);
      const project = found?.project;
      return {
        cwd: entry.cwd || entry.session.projectPath,
        projectRoot: project?.root || null,
        // A name without its folder is looked for in these too.
        folders: (project?.folders || []).map((folder) => folder.path),
      };
    },
    resolve: (references: string[]) => window.api.resolveTerminalFiles(references, linkActions.getContext()),
    chooseFile: chooseTerminalFile,
    showTooltip: (event: LinkEvent, text: string) => linkTooltip.show(event, text),
    hideTooltip: linkTooltip.hide,
    openFile: (sessionId: string, filePath: string, choice: FileTarget) => openFileInPanel(sessionId, filePath, choice),
    openExternal: (uri: string) => window.api.openExternal(uri),
  };
  return linkActions;
}

/** The link handling of a terminal in `container`: the tooltip, the actions, the handler of OSC 8 and web links. */
function terminalLinks(container: HTMLElement, getEntry: () => TerminalEntry) {
  const linkTooltip = createTooltip<HTMLElement>(container);
  const linkActions = terminalLinkActions(linkTooltip, getEntry);
  // Read the entry at click time: Codex replaces a provisional session ID
  // after launch, and a fork can re-key an existing terminal too.
  const linkHandler = createLinkHandler({ getSession: () => getEntry().session, ...linkActions });
  // An axiboard-ui://<id> link (OSC 8) opens the Generative UI dialog: targetFor drops a scheme it does not know.
  const activateLink = (event: MouseEvent, uri: string) => {
    const genUiId = genUiIdOfUri(uri);
    if (genUiId) {
      linkHandler.leave();
      openGenUiDialog({ id: genUiId, sessionId: getEntry().session.sessionId });
      return Promise.resolve();
    }
    return linkHandler.activate(event, uri).catch((err: unknown) => console.warn('[terminal] Could not open link:', err));
  };
  // What xterm is given takes nothing back: the work these start goes on by itself.
  const calls = {
    activate: (event: MouseEvent, uri: string): void => {
      void activateLink(event, uri);
    },
    hover: (event: MouseEvent, uri: string): void => {
      void linkHandler.hover(event, uri);
    },
    leave: linkHandler.leave,
  };
  return { linkTooltip, linkActions, linkHandler, calls };
}

function newTerminal({ calls }: ReturnType<typeof terminalLinks>): Terminal {
  return new Terminal({
    fontSize: terminalFontSize(),
    rows: terminalInitialRows(),
    fontFamily: "'SF Mono', 'Fira Code', 'Cascadia Code', Menlo, monospace",
    theme: terminalTheme(),
    minimumContrastRatio: terminalContrast(),
    cursorBlink: false,
    scrollback: 10000,
    convertEol: true,
    allowProposedApi: true,
    // A TUI that turns on full mouse tracking (CSI ?1003h) makes xterm forward every
    // drag to the application, so normal text selection is dead. Terminal.app and
    // iTerm2 let you hold Option to override that; xterm.js requires opting in.
    // Without this, selecting (and therefore copying) inside such a session is
    // impossible on macOS and Cmd+C silently leaves the previous clipboard contents
    // in place. Windows/Linux get the same escape hatch via Shift, which needs no flag.
    macOptionClickForcesSelection: true,
    linkHandler: { ...calls, allowNonHttpProtocols: true },
  });
}

// OSC 52 — let the program inside the terminal set the system clipboard (this is how
// Claude Code copies). xterm doesn't wire this up itself, so we do.
// Route through the main process — see writeClipboard — because the renderer clipboard
// is unreliable on Wayland.
function copyOnOsc52(terminal: Terminal): void {
  terminal.parser.registerOscHandler(52, (payload) => {
    let text: string | null;
    try {
      text = decodeOsc52Payload(payload);
    } catch {
      return false;
    }
    // null = read-back query or empty payload: consumed, and deliberately not
    // answered. See decodeOsc52Payload.
    if (text === null) return true;
    window.api.writeClipboard(text).catch(() => {});
    return true;
  });
}

/** The add-ons, and the terminal opened in its element. */
function openTerminal(terminal: Terminal, container: HTMLElement, calls: ReturnType<typeof terminalLinks>['calls']): { fitAddon: FitAddon; searchAddon: SearchAddon } {
  const fitAddon = new FitAddon();
  terminal.loadAddon(fitAddon);
  terminal.loadAddon(new WebLinksAddon(calls.activate, { hover: calls.hover, leave: calls.leave }));
  const searchAddon = new SearchAddon();
  terminal.loadAddon(searchAddon);
  terminal.loadAddon(new UnicodeGraphemesAddon());
  terminal.unicode.activeVersion = '15';
  terminal.open(container);
  container.style.backgroundColor = String(terminalTheme().background);
  return { fitAddon, searchAddon };
}

// --- Terminal search bar (Cmd/Ctrl+F): ui/find's bar over the SearchAddon (terminal-find.tsx) ---
function mountSearchBar(container: HTMLElement, terminal: Terminal, searchAddon: SearchAddon): TerminalFind {
  // The matches' colours, in the app theme's terms when the terminal follows it.
  // The current match also gets an outline: the selection is drawn over its background.
  const searchDecorations = (): SearchDecorations => {
    const color = (value: string) => (appTerminalTheme() ? present(appTheme(), 'app theme').color(value, 'backgroundColor') : value);
    const match = color('#515C6A');
    const active = color('#EAA549');
    return { matchBackground: match, activeMatchBackground: active, activeMatchBorder: active, matchOverviewRuler: match, activeMatchColorOverviewRuler: active };
  };
  return mountTerminalFind(container, terminal, searchAddon, searchDecorations);
}

/** Whether a text holds a control character (C0 or DEL), which a folder's name from a terminal must not bring. */
const hasControlChar = (text: string): boolean => Array.from(text).some((c) => c < ' ' || c === '\x7f');

// OSC 7 is emitted by shells with directory reporting enabled. Otherwise
// the session's launch folder remains the best known working directory.
function trackWorkingDirectory(terminal: Terminal, entry: TerminalEntry): IDisposable {
  return terminal.parser.registerOscHandler(7, (value) => {
    try {
      const url = new URL(value);
      if (url.protocol !== 'file:') return false;
      const cwd = decodeURIComponent(url.pathname);
      if (cwd.startsWith('/') && !hasControlChar(cwd)) entry.cwd = cwd.replace(/^\/([a-z]:[/\\])/i, '$1');
    } catch {
      // Not a URL, or a path with a bad escape: the folder known before stays.
    }
    return true;
  });
}

// Create an xterm instance, wire up IPC, and register in openSessions.
// Returns the entry. Does NOT make it visible or fit it — call showSession() for that.
export function createTerminalEntry(session: TerminalSession): TerminalEntry {
  const { sessionId } = session;
  const container = document.createElement('div');
  container.className = 'terminal-container';
  el('terminalsEl').appendChild(container);

  const links = terminalLinks(container, () => entry);
  const { linkHandler } = links;
  const terminal = newTerminal(links);
  copyOnOsc52(terminal);
  const { fitAddon, searchAddon } = openTerminal(terminal, container, links.calls);

  // GPU-accelerated rendering via WebGL — drops renderer+compositor CPU ~50-70%.
  // terminal-gpu.js gives it only to terminals on screen (after terminal.open(),
  // which needs the attached DOM); the others, and machines without WebGL
  // support, use xterm's default DOM renderer.
  pageGpu()?.register(sessionId, terminal, container);

  const find = mountSearchBar(container, terminal, searchAddon);
  const openSearchBar = () => find.controller.open();
  const closeSearchBar = () => find.controller.close();

  const entry: TerminalEntry = { terminal, element: container, fitAddon, searchAddon, openSearchBar, closeSearchBar, session, closed: false };
  const cwdRegistration = trackWorkingDirectory(terminal, entry);
  replayHooks.beginTerminalReplay(entry);
  openSessions.set(sessionId, entry);
  terminal.loadAddon(createTerminalZoomAddon(entry, { mac: isMac(), onWheel: linkHandler.leave }));
  registerTerminalLinks(terminal, container, entry, { ...links, cwdRegistration, find });
  restoreTerminalHistory(entry);

  // Wire up IPC (use entry.session.sessionId so fork re-keying works)
  terminal.onData((data) => {
    if (data === '\x1b[I' || data === '\x1b[O') return;
    window.api.sendInput(entry.session.sessionId, data);
  });
  setupTerminalKeyBindings(terminal, container, () => entry.session.sessionId, { onFind: openSearchBar });
  setupDragAndDrop(container, () => entry.session.sessionId);
  terminal.onResize(({ cols, rows }) => {
    if (entry.shadow) return;
    window.api.resizeTerminal(entry.session.sessionId, cols, rows);
  });
  terminal.onTitleChange((title) => {
    entry.ptyTitle = title;
    if (app.activeSessionId === entry.session.sessionId) terminalHost.running.updatePtyTitle();
  });
  return entry;
}

// Did the user end this session, or did it die on its own? (common/session-exit.ts: main tells them apart the same way.)
export { wasIntentionalExit } from '../../common/session-exit';

/** The row of a session: the one of its terminal, when it has one, else the list's. */
const rowOf = (sessionId: string, entry: TerminalEntry | undefined): TerminalSession | undefined => (entry?.session || sessionMap().get(sessionId)) as TerminalSession | undefined;

// Clean up a closed session entry (dispose terminal, remove DOM, remove from maps).
export function destroySession(sessionId: string, { forgetPersisted = true, preserveHistory = false }: { forgetPersisted?: boolean; preserveHistory?: boolean } = {}): void {
  const entry = sessions().get(sessionId);
  const session = rowOf(sessionId, entry);
  if (preserveHistory) {
    if (entry) saveTerminalHistory(entry);
  } else {
    forgetTerminalHistory(sessionId);
  }
  if (forgetPersisted && session?.type === 'terminal') forgetPersistedTerminalSession(sessionId);
  if (entry) removeTerminal(sessionId, entry);
}

/** Takes a session's terminal away: its PTY, its WebGL context, its element, its grid card and what the page keeps of it. */
function removeTerminal(sessionId: string, entry: TerminalEntry): void {
  window.api.closeTerminal(sessionId);
  pageGpu()?.unregister(sessionId, entry.terminal);
  entry.terminal.dispose();
  entry.element.remove();
  openSessions.delete(sessionId);
  // A page may have helpers without it (a test's).
  const helpers: Optional<Pick<ReturnType<typeof projectHelpers>, 'forgetProjectSessionState'>> = projectHelpers();
  helpers.forgetProjectSessionState?.(sessionId);
  const card = terminalHost.grid.gridCards().get(sessionId);
  if (card) {
    card.remove();
    terminalHost.grid.gridCards().delete(sessionId);
  }
}

/** Leaving the page keeps each terminal's tail and the raw terminals still open (installTerminalManager adds it). */
function saveTerminalsOnUnload(): void {
  for (const entry of sessions().values()) {
    saveTerminalHistory(entry);
    if (maybe(entry.session)?.type === 'terminal' && !entry.closed) persistTerminalSession(entry.session);
  }
}

/** showSession's signature as its wrappers see it (they may pass more arguments along). */
export type ShowSessionFn = (sessionId: string, ...rest: unknown[]) => unknown;

/** A session shown in the grid: its card focused, made first when it has none. */
function showInGrid(sessionId: string, entry: TerminalEntry | undefined): void {
  // Ensure grid layout is set up (e.g. on first session after startup restore)
  if (!el('terminalsEl').classList.contains('grid-layout')) {
    terminalHost.grid.showGridView();
  }
  if (!entry) return;
  if (terminalHost.grid.gridCards().has(sessionId)) {
    // Already in grid — just focus it
    terminalHost.grid.focusGridCard(sessionId);
    return;
  }
  // New entry not yet in grid — wrap and focus
  terminalHost.grid.wrapInGridCard(sessionId);
  fitAndScroll(entry);
  requestAnimationFrame(() => terminalHost.grid.focusGridCard(sessionId));
  const cards = terminalHost.grid.gridCards().size;
  el('gridViewerCount').textContent = `${cards} session${cards !== 1 ? 's' : ''}`;
}

/** A session shown alone in the single terminal view, under its header. */
function showAlone(sessionId: string, entry: TerminalEntry | undefined, session: Parameters<typeof terminalHost.openSession.showTerminalHeader>[0] | undefined): void {
  document.querySelectorAll('.terminal-container').forEach((el) => el.classList.remove('visible'));
  el('placeholder').style.display = 'none';
  terminalHost.plans.hidePlanViewer();
  if (session) void terminalHost.openSession.showTerminalHeader(session);
  if (!entry) return;
  entry.element.classList.add('visible');
  entry.terminal.focus();
  fitAndScroll(entry);
  terminalHost.tiles.syncTileLayout(sessionId);
}

// Make a session visible in the current view mode (grid or single).
// Handles sidebar highlight, notifications, header, fit, and focus.
function showSessionNow(sessionId: string): void {
  const entry = sessions().get(sessionId);
  const session = sessionMap().get(sessionId) || (entry && entry.session);
  terminalHost.taskRunner.leaveTaskLogView();

  // Update sidebar active state
  queryAllInPage('.session-item.active').forEach((el) => el.classList.remove('active'));
  const item = queryInPage(`[data-session-id="${sessionId}"]`);
  if (item) item.classList.add('active');
  terminalHost.core.setActiveSession(sessionId);
  clearNotifications(sessionId);

  if (app.gridViewActive) showInGrid(sessionId, entry);
  else showAlone(sessionId, entry, session);
  // The Projects and Sessions tabs keep a project's session under its project's header and tabs (projects-view.js).
  terminalHost.routing.onSessionShown(sessionId);
  noteScreen(); // the mouse's back button (nav-back.ts)
}

// The wrappers other modules put around showSession (the Session Overview
// keeps a session on its page, a session window shows only its own session, a
// project window relays it to the main window): every caller goes through
// them, as every caller of the old page global did when those modules replaced
// it at DOMContentLoaded (app/shell/replaceable.ts).
const showSessionChain = replaceable<ShowSessionFn>(showSessionNow);

/** Make a session visible, through the wrappers around it (wrapShowSession). */
export function showSession(sessionId: string, ...rest: unknown[]): void {
  showSessionChain.call(sessionId, ...rest);
}

/** Wraps showSession: from now on every caller goes through `wrap(current)`. */
export function wrapShowSession(wrap: (current: ShowSessionFn) => ShowSessionFn): void {
  showSessionChain.wrap(wrap);
}

/** The function the showSession chain runs now (the page global showSession of a test's world reads it). */
export function currentShowSession(): ShowSessionFn {
  return showSessionChain.current();
}

export { setupDragAndDrop } from './terminal-dnd';

/**
 * Hands the zoom the fit functions it needs and listens for the page's unload,
 * as the classic terminal-manager script did.
 */
export function installTerminalManager(): void {
  // The zoom refits through this module's functions (terminal-zoom.ts cannot import them: this module imports it).
  setTerminalFit({ isAtBottom, safeFit });
  window.addEventListener('beforeunload', saveTerminalsOnUnload);
}
