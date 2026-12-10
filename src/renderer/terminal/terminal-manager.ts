// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Terminal management ---
// Key bindings, write buffering, xterm instance lifecycle, drag-and-drop.
//
// The app's state (openSessions, activeSessionId, gridViewActive, sessionMap,
// activePtyIds, the elements) is app/shell/state.ts's; the grid, the shell, the
// plans, the files panel, the tiles, the task runner and the project page are
// imported (R23c), and so are gridCards (the grid), the palette's and the
// improver's key tests (commandsMain(), improverMain()) and the project helpers'
// projectForSession and forgetProjectSessionState (R23g). xterm and its add-ons
// are imported from their packages. Nothing is published on window: the other
// modules import isMac, terminalWriteBuffers, createTerminalEntry, showSession...
// (the tests' page globals are testing/page-names/terminal/terminal-manager.ts).
import { Terminal } from '@xterm/xterm';
import type { IDisposable } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { UnicodeGraphemesAddon } from '@xterm/addon-unicode-graphemes';
import { WebLinksAddon } from '@xterm/addon-web-links';
import {
  createFileLinkProvider,
  createLinkHandler,
  createTooltip,
  formatTarget,
} from '../../../shared/src/terminal-links';
import type { FileTarget, LinkEvent, TooltipContainer } from '../../../shared/src/terminal-links';
import { appTerminalTheme, appTheme, terminalContrast, terminalTheme } from './terminal-themes';
import { isMac } from './platform';
import { createTerminalZoomAddon, setTerminalFit, terminalFontSize, terminalInitialRows } from './terminal-zoom';
import { replaceable } from '../app/shell/replaceable';
import { pageGpu } from './terminal-gpu';
import type { TerminalTheme } from './terminal-themes';
import { listenOnBothWindows, queryAllInPage, queryInPage } from '../views/sidebar/owner-document';
import { app, el, openSessions, sessionMap } from '../app/shell/state';
import { focusGridCard, gridCards, handleSessionNavKey, isLineJumpKey, isSessionNavKey, showGridView, toggleGridView, wrapInGridCard } from '../views/grid/grid-view';
import { setActiveSession } from '../app/shell/core';
import { clearNotifications } from '../app/shell/activity';
import { hidePlanViewer } from '../views/plans/controller';
import { showTerminalHeader } from '../app/shell/open-session';
import { updatePtyTitle } from '../app/shell/running';
import { shellEscape } from '../ui/utils';
import { createGenUiLinkProvider, genUiIdOfUri } from './genui-links';
import { mountTerminalFind } from './terminal-find';
import type { SearchDecorations } from './terminal-find';
import { openGenUiDialog } from '../views/genui/open';
import { placeMenu, showContextMenu } from '../ui/context-menu';
import { openFileInPanel } from '../views/files/file-panel';
import { beginTerminalReplay } from '../views/session-window/session-window';
import { leaveTaskLogView } from '../views/task-runner/task-runner';
import { syncTileLayout } from '../views/tiles/tile-view';
import { onSessionShown } from '../views/project-page/routing';
import { noteScreen } from '../app/nav/nav-back';
import { commandsMain } from '../views/commands/CommandPalette';
import { projectHelpers } from '../views/projects/helpers-island';
import { improverMain } from '../views/prompt-improver/PromptImproverMain';
type Position = { x: number; y: number };
type MenuItem = { head?: string; label?: string; hint?: string; onClick?: () => void };

/** A session row, as the app shell keeps it (the fields the terminals read). */
export interface TerminalSession {
  sessionId: string;
  projectPath?: string;
  projectId?: string | null;
  trackId?: string | null;
  formerTrackName?: string | null;
  type?: string;
  archived?: unknown;
  modified?: string;
  created?: string;
  [key: string]: unknown;
}

/** A session's terminal: what createTerminalEntry makes and openSessions holds. */
export interface TerminalEntry {
  terminal: Terminal;
  element: HTMLElement;
  fitAddon: FitAddon;
  searchAddon: SearchAddon;
  openSearchBar(): void;
  closeSearchBar(): void;
  session: TerminalSession;
  closed: boolean;
  cwd?: string;
  shadow?: boolean;
  ptyTitle?: string;
  historySaveTimer?: ReturnType<typeof setTimeout> | null;
  historyRestored?: boolean;
  zoomOnScreen?: boolean;
  zoomQueued?: boolean;
  zoomChange?: number;
}

/** A keydown as the key handler sees it (`_handled` tells the page's own listeners). */
type TerminalKeyEvent = KeyboardEvent & { _handled?: boolean };

/** The shell's openSessions (app/shell/state.ts), with its entries typed. */
const sessions = (): Map<string, TerminalEntry> => openSessions as Map<string, TerminalEntry>;

// --- Terminal key bindings ---
// Shift+Enter → kitty protocol (CSI 13;2u) so Claude Code treats it as newline, not submit.
// Two layers needed:
//   1. attachCustomKeyEventHandler returning false — blocks xterm's key pipeline (onKey/onData)
//   2. preventDefault on capture-phase keydown — prevents browser inserting \n into textarea
// isMac: the platform (platform.ts), which the other modules import from there
// (the page global isMac of the old terminal script).
export { platformIsMac } from './platform';

// True when a keydown is being consumed by an IME (e.g. Korean/Japanese/Chinese)
// to compose a character. Chromium reports keyCode 229 for such keydowns, and
// sets isComposing while a composition is active. xterm's own _keyDown defers to
// its composition helper in this state — but only if our custom handler lets the
// event through (returns true) instead of intercepting it.
export function isImeComposing(e: { isComposing?: boolean; keyCode?: number }): boolean {
  return e.isComposing === true || e.keyCode === 229;
}

// Whether a Space keydown should be written straight to the PTY (the push-to-talk
// key-repeat path from #22) rather than left to xterm. It must NOT fire during IME
// composition: preventDefault-ing the Space there drops the in-progress syllable
// (e.g. Korean "녕 " came out as " 녕" or lost the syllable entirely).
export function shouldSendSpaceDirectly(e: { key: string; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; shiftKey?: boolean; isComposing?: boolean; keyCode?: number }): boolean {
  return e.key === ' '
    && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey
    && !isImeComposing(e);
}

// Decode an OSC 52 payload into the text the program wants on the clipboard.
// Payload is "<selection>;<base64>", e.g. "c;aGVsbG8=".
//
// Returns null when there is nothing to write — an empty payload, or a read-back
// query ("<selection>;?"). The read-back case is a deliberate refusal, not a gap:
// answering it would write the user's clipboard contents back into the terminal,
// letting any program running in the session exfiltrate whatever they last
// copied. We consume the sequence and stay silent. Do not "finish" this by
// implementing the query response.
//
// Throws on malformed base64 (atob), which the caller reports as unhandled.
export function decodeOsc52Payload(payload: string): string | null {
  const sep = payload.indexOf(';');
  const b64 = sep === -1 ? payload : payload.slice(sep + 1);
  if (!b64 || b64 === '?') return null;
  const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function setupTerminalKeyBindings(
  terminal: Terminal,
  container: HTMLElement,
  getSessionId: () => string,
  { onFind }: { onFind?: () => void } = {},
): void {
  terminal.attachCustomKeyEventHandler((e: TerminalKeyEvent) => {
    // Cmd/Ctrl+F → open terminal search bar
    if (e.key === 'f' && (isMac() ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey) {
      if (e.type === 'keydown' && onFind) onFind();
      return false;
    }

    // Cmd/Ctrl+Shift+K → the Commands palette (command-catalog-view.js opens
    // it from the document's keydown); the terminal does not type it.
    if (commandsMain()?.isCommandPaletteKey?.(e)) return false;
    // Cmd/Ctrl+Shift+P → the prompt improver (prompt-improver-view.js), likewise.
    if (improverMain()?.isPromptImproverKey?.(e)) return false;

    // Cmd/Ctrl+Shift+G → toggle grid view
    if (e.key === 'g' && (isMac() ? e.metaKey : e.ctrlKey) && e.shiftKey && !e.altKey) {
      if (e.type === 'keydown') { e._handled = true; toggleGridView(); }
      return false;
    }

    // Cmd+Left/Right go to the start or end of the line, as in other Mac
    // terminals (Ctrl+A / Ctrl+E). Off the Mac, Ctrl+Left/Right stays xterm's
    // word jump. Only the grid keeps them for moving between cards.
    if (isLineJumpKey(e) && !app.gridViewActive) {
      e._handled = true;
      if (!isMac()) return true;
      if (e.type === 'keydown') window.api.sendInput(getSessionId(), e.key === 'ArrowLeft' ? '\x01' : '\x05');
      return false;
    }

    // Session navigation: Cmd+Shift+[/], Cmd+Up/Down (and Cmd+Arrow in the grid)
    if (isSessionNavKey(e)) {
      if (e.type === 'keydown') { e._handled = true; handleSessionNavKey(e); }
      return false;
    }

    // Shift+Enter → newline (kitty protocol CSI 13;2u) so Claude Code treats it as newline, not submit.
    if (e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (e.type === 'keydown') {
        window.api.sendInput(getSessionId(), '\x1b[13;2u');
      }
      return false;
    }

    // Ctrl+Enter → newline on Windows/Linux (matches PowerShell convention).
    // Send the same Shift+Enter kitty sequence that Claude Code recognizes as newline.
    if (!isMac() && e.key === 'Enter' && e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
      if (e.type === 'keydown') {
        window.api.sendInput(getSessionId(), '\x1b[13;2u');
      }
      return false;
    }

    // On Windows/Linux, Ctrl+V is captured by xterm as a control character (0x16)
    // instead of triggering a paste. Return false to block xterm's key pipeline and
    // let Electron's Edit menu { role: 'paste' } handle the actual clipboard paste.
    if (!isMac() && e.key === 'v' && e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
      return false;
    }

    // On Windows/Linux, Ctrl+C with a selection should copy instead of sending SIGINT.
    // When nothing is selected, Ctrl+C falls through to xterm (sends SIGINT as normal).
    if (!isMac() && e.key === 'c' && e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
      if (terminal.hasSelection()) {
        if (e.type === 'keydown') {
          window.api.writeClipboard(terminal.getSelection());
        }
        return false;
      }
    }

    // Space → send directly on keydown (including key-repeat) to ensure reliable
    // delivery to the PTY. xterm.js's evaluateKeyboardEvent does not handle plain
    // Space in keydown (keyCode 32 < 48 threshold) and instead relies on the
    // deprecated 'keypress' event, which Electron/Chromium may not fire reliably
    // for key-repeat events. This fixes Claude Code's "Hold Space to record"
    // push-to-talk voice feature, which depends on rapid key-repeat characters
    // arriving at stdin to detect a held key.
    // Skips IME composition (isImeComposing): during Korean/Japanese/Chinese
    // composition, Space commits the pending syllable, so it must fall through
    // to xterm's composition helper instead of being sent raw.
    if (shouldSendSpaceDirectly(e)) {
      if (e.type === 'keydown') {
        e.preventDefault();
        window.api.sendInput(getSessionId(), ' ');
      }
      return false;
    }

    return true;
  });

  const textarea = container.querySelector<HTMLTextAreaElement>('.xterm-helper-textarea');
  if (textarea) {
    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.shiftKey || (!isMac() && e.ctrlKey)) && !e.altKey && !e.metaKey) {
        e.preventDefault();
      }
    }, { capture: true });
  }
}

// Check whether a terminal is scrolled to the bottom using xterm's buffer API.
export function isAtBottom(terminal: Terminal): boolean {
  const buf = terminal.buffer.active;
  return buf.viewportY >= buf.baseY;
}

// Fit terminal to container, subtracting 1 row to avoid partial-row clipping.
export function safeFit(entry: Pick<TerminalEntry, 'terminal' | 'fitAddon'>): void {
  const dims = entry.fitAddon.proposeDimensions();
  if (dims && dims.rows > 1) {
    entry.terminal.resize(dims.cols, dims.rows);
  } else {
    entry.fitAddon.fit();
  }
}

// Fit a terminal that just became visible (from display:none or reparent).
// Defers to requestAnimationFrame so the container has dimensions.
export function fitAndScroll(entry: TerminalEntry): void {
  const wasAtBottom = isAtBottom(entry.terminal);
  requestAnimationFrame(() => {
    // A session stopped between the call and this frame has no renderer left;
    // fitting or scrolling it then throws inside xterm.
    if (!entry.element?.isConnected) return;
    try {
      safeFit(entry);
      if (wasAtBottom) entry.terminal.scrollToBottom();
    } catch {}
  });
}

// --- Terminal write buffering ---
// Batch incoming terminal data to coalesce IPC chunks into fewer write() calls.
export const ESC_SYNC_START = '\x1b[?2026h';
export const ESC_SYNC_END = '\x1b[?2026l';
export const SYNC_BUFFER_TIMEOUT = 500; // max ms to hold data waiting for sync end
/** A session's output waiting to be written (the shell's ipc.ts fills it). */
export interface TerminalWriteBuffer { chunks: string[]; syncDepth: number; rafId: number; timerId: ReturnType<typeof setTimeout> | number }
export const terminalWriteBuffers = new Map<string, TerminalWriteBuffer>(); // sessionId → { chunks, syncDepth, rafId, timerId }

// A small, plain-text tail of each session's terminal survives a process/app
// restart. It is deliberately not a terminal serialization: replaying old
// cursor movement and alternate-screen escapes would let a stale TUI repaint
// over the newly resumed one. Plain text can be shown safely in grey, then an
// SGR reset hands color control back to live output.
export const TERMINAL_HISTORY_KEY = 'terminalHistory.v1';
const TERMINAL_HISTORY_MAX_SESSIONS = 20;
const TERMINAL_HISTORY_MAX_LINES = 120;
const TERMINAL_HISTORY_MAX_CHARS = 48 * 1024;
const TERMINAL_HISTORY_SAVE_DELAY = 1200;
export const PERSISTED_TERMINALS_KEY = 'persistedRawTerminals.v1';

/** The saved tails, by session id. */
type HistoryStore = Record<string, { text: string; savedAt: number }>;

/** The buffer fields the history reads (xterm's IBuffer, or a test's stand-in). */
interface HistoryBuffer {
  length: number;
  getLine(y: number): { translateToString(trimRight?: boolean): string; isWrapped?: boolean } | undefined;
}

/** Extract the visible buffer tail as plain text, joining wrapped rows. */
export function terminalBufferText(buffer: HistoryBuffer | null | undefined, maxLines = TERMINAL_HISTORY_MAX_LINES, maxChars = TERMINAL_HISTORY_MAX_CHARS): string {
  if (!buffer || !Number.isFinite(buffer.length) || typeof buffer.getLine !== 'function') return '';
  const start = Math.max(0, buffer.length - Math.max(1, maxLines));
  const logical: string[] = [];
  for (let i = start; i < buffer.length; i++) {
    const line = buffer.getLine(i);
    if (!line || typeof line.translateToString !== 'function') continue;
    const text = line.translateToString(true);
    if (line.isWrapped && logical.length) logical[logical.length - 1] += text;
    else logical.push(text);
  }
  while (logical.length && !logical[0]!.trim()) logical.shift();
  while (logical.length && !logical[logical.length - 1]!.trim()) logical.pop();
  let text = logical.join('\n');
  if (text.length > maxChars) {
    text = text.slice(-maxChars);
    const firstBreak = text.indexOf('\n');
    if (firstBreak >= 0) text = text.slice(firstBreak + 1);
  }
  return text;
}

/** Grey restored text followed by an explicit reset, so live output is normal. */
export function restoredTerminalHistoryAnsi(text: unknown): string {
  if (!text) return '';
  const safe = String(text).replace(/\x1b/g, '').replace(/\r?\n/g, '\r\n');
  return `\x1b[90m${safe}\x1b[0m\r\n\x1b[2;90m── restored terminal history ──\x1b[0m\r\n`;
}

function readTerminalHistoryStore(): HistoryStore {
  try {
    const value = JSON.parse(localStorage.getItem(TERMINAL_HISTORY_KEY) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

function writeTerminalHistoryStore(store: HistoryStore): void {
  try { localStorage.setItem(TERMINAL_HISTORY_KEY, JSON.stringify(store)); } catch {}
}

/** Remove retained scrollback and cancel a delayed save for this session. */
export function forgetTerminalHistory(sessionId: string | null | undefined): void {
  if (!sessionId) return;
  const entry = sessions().get(sessionId);
  if (entry) {
    clearTimeout(entry.historySaveTimer ?? undefined);
    entry.historySaveTimer = null;
  }
  const store = readTerminalHistoryStore();
  if (!Object.prototype.hasOwnProperty.call(store, sessionId)) return;
  delete store[sessionId];
  writeTerminalHistoryStore(store);
}

function saveTerminalHistory(entry: TerminalEntry | null | undefined): void {
  if (!entry) return;
  clearTimeout(entry.historySaveTimer ?? undefined);
  entry.historySaveTimer = null;
  const sessionId = entry.session?.sessionId;
  if (entry.session?.archived) {
    forgetTerminalHistory(sessionId);
    return;
  }
  const text = terminalBufferText(entry.terminal?.buffer?.active as HistoryBuffer | undefined);
  if (!sessionId || !text) return;
  const store = readTerminalHistoryStore();
  store[sessionId] = { text, savedAt: Date.now() };
  const keep = Object.entries(store)
    .sort((a, b) => Number(b[1]?.savedAt || 0) - Number(a[1]?.savedAt || 0))
    .slice(0, TERMINAL_HISTORY_MAX_SESSIONS);
  writeTerminalHistoryStore(Object.fromEntries(keep));
}

function scheduleTerminalHistorySave(entry: TerminalEntry | null | undefined): void {
  if (!entry) return;
  if (entry.session?.archived) {
    forgetTerminalHistory(entry.session.sessionId);
    return;
  }
  clearTimeout(entry.historySaveTimer ?? undefined);
  entry.historySaveTimer = setTimeout(() => saveTerminalHistory(entry), TERMINAL_HISTORY_SAVE_DELAY);
}

function restoreTerminalHistory(entry: TerminalEntry | null | undefined): void {
  if (!entry) return;
  // A renderer reload reattaches to a still-live main-process PTY, whose own
  // buffer is replayed in full. Only add the persisted tail when a new PTY is
  // about to resume the session, otherwise the same output appears twice.
  if (app.activePtyIds.has(entry.session.sessionId)) return;
  const saved = readTerminalHistoryStore()[entry.session.sessionId];
  if (!saved?.text) return;
  entry.terminal.write(restoredTerminalHistoryAnsi(saved.text));
  entry.historyRestored = true;
}

/** The durable subset needed to reopen a raw shell after the app exits. */
export function persistedTerminalRecord(session: Partial<TerminalSession> | null | undefined): TerminalSession | null {
  if (!session || session.type !== 'terminal' || !session.sessionId || !session.projectPath) return null;
  return {
    sessionId: String(session.sessionId),
    summary: 'Terminal',
    firstPrompt: '',
    projectPath: String(session.projectPath),
    projectId: session.projectId ? String(session.projectId) : null,
    trackId: session.trackId ? String(session.trackId) : null,
    formerTrackName: session.formerTrackName || null,
    name: null,
    starred: 0,
    archived: 0,
    messageCount: 0,
    modified: session.modified || new Date().toISOString(),
    created: session.created || session.modified || new Date().toISOString(),
    type: 'terminal',
  };
}

export function parsePersistedTerminalSessions(raw: string | null | undefined): TerminalSession[] {
  let rows: unknown;
  try { rows = JSON.parse(raw || '[]'); } catch { return []; }
  if (!Array.isArray(rows)) return [];
  const seen = new Set<string>();
  const sessions: TerminalSession[] = [];
  for (const row of rows) {
    const session = persistedTerminalRecord(row as Partial<TerminalSession> | null);
    if (!session || seen.has(session.sessionId)) continue;
    seen.add(session.sessionId);
    sessions.push(session);
  }
  return sessions;
}

export function persistedTerminalSessions(): TerminalSession[] {
  try { return parsePersistedTerminalSessions(localStorage.getItem(PERSISTED_TERMINALS_KEY)); }
  catch { return []; }
}

function writePersistedTerminalSessions(sessions: TerminalSession[]): void {
  try { localStorage.setItem(PERSISTED_TERMINALS_KEY, JSON.stringify(sessions)); } catch {}
}

export function persistTerminalSession(session: Partial<TerminalSession> | null | undefined): void {
  const record = persistedTerminalRecord(session);
  if (!record) return;
  const sessions = persistedTerminalSessions().filter(item => item.sessionId !== record.sessionId);
  sessions.push(record);
  writePersistedTerminalSessions(sessions);
}

export function forgetPersistedTerminalSession(sessionId: string | null | undefined): void {
  if (!sessionId) return;
  const sessions = persistedTerminalSessions();
  const kept = sessions.filter(session => session.sessionId !== sessionId);
  if (kept.length !== sessions.length) writePersistedTerminalSessions(kept);
}

/** Move early output saved under a temporary Codex/fork id to its real id. */
export function rekeyTerminalHistory(oldId: string | null | undefined, newId: string | null | undefined): void {
  if (!oldId || !newId || oldId === newId) return;
  const store = readTerminalHistoryStore();
  if (!store[oldId]) return;
  if (!store[newId] || Number(store[oldId]!.savedAt || 0) > Number(store[newId]!.savedAt || 0)) {
    store[newId] = store[oldId]!;
  }
  delete store[oldId];
  writeTerminalHistoryStore(store);
}

export function flushTerminalBuffer(sessionId: string): void {
  const buf = terminalWriteBuffers.get(sessionId);
  if (!buf) return;
  clearTimeout(buf.timerId as ReturnType<typeof setTimeout>);
  cancelAnimationFrame(buf.rafId);
  terminalWriteBuffers.delete(sessionId);

  const entry = sessions().get(sessionId);
  if (!entry) return;

  const data = buf.chunks.join('');
  const wasAtBottom = isAtBottom(entry.terminal);
  const savedViewportY = entry.terminal.buffer.active.viewportY;
  entry.terminal.write(data, () => {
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
  cancelAnimationFrame(buf.rafId);
  buf.rafId = requestAnimationFrame(() => flushTerminalBuffer(sessionId));
}

// --- Terminal lifecycle helpers ---

// Create an xterm instance, wire up IPC, and register in openSessions.
// Returns the entry. Does NOT make it visible or fit it — call showSession() for that.
export function createTerminalEntry(session: TerminalSession): TerminalEntry {
  const { sessionId } = session;
  const container = document.createElement('div');
  container.className = 'terminal-container';
  el('terminalsEl').appendChild(container);

  const linkTooltip = createTooltip(container as unknown as TooltipContainer);
  const linkActions = {
    getContext: () => {
      const found = projectHelpers().projectForSession(entry.session as never) as { project?: { root?: string; folders?: { path: string }[] } } | null | undefined;
      const project = found?.project;
      return {
        cwd: entry.cwd || entry.session.projectPath,
        projectRoot: project?.root || null,
        // A name without its folder is looked for in these too.
        folders: (project?.folders || []).map(folder => folder.path),
      };
    },
    resolve: (references: string[]) => window.api.resolveTerminalFiles(references, linkActions.getContext()) as Promise<(FileTarget | null | undefined)[] | null | undefined>,
    chooseFile: (event: LinkEvent | undefined, choices: FileTarget[], open: (choice: FileTarget) => unknown) => {
      const position = { x: event?.clientX || 20, y: event?.clientY || 20 };
      const menu = showContextMenu([
        { head: 'Open which file?' },
        ...choices.map(choice => ({ label: choice.label, hint: formatTarget(choice), onClick: () => open(choice) })),
      ], position);
      menu.classList.add('terminal-file-choices');
      menu.querySelectorAll<HTMLElement>('.ctx-item').forEach((row, index) => {
        row.tabIndex = 0;
        row.setAttribute('role', 'button');
        row.title = formatTarget(choices[index]!);
        row.onkeydown = e => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); row.click(); }
        };
      });
      placeMenu(menu, position);
      menu.querySelector<HTMLElement>('.ctx-item')?.focus();
    },
    showTooltip: linkTooltip.show,
    hideTooltip: linkTooltip.hide,
    openFile: (...args: unknown[]) => (openFileInPanel as (...args: unknown[]) => unknown)(...args),
    openExternal: (uri: string) => window.api.openExternal(uri),
  };
  // Read the entry at click time: Codex replaces a provisional session ID
  // after launch, and a fork can re-key an existing terminal too.
  const linkHandler = createLinkHandler({ getSession: () => entry.session, ...linkActions });
  // An axiboard-ui://<id> link (OSC 8) opens the Generative UI dialog: targetFor drops a scheme it does not know.
  const activateLink = (event: MouseEvent, uri: string) => {
    const genUiId = genUiIdOfUri(uri);
    if (genUiId) { linkHandler.leave(); openGenUiDialog({ id: genUiId, sessionId: entry.session.sessionId }); return Promise.resolve(); }
    return linkHandler.activate(event, uri).catch(err => console.warn('[terminal] Could not open link:', err));
  };

  const terminal = new Terminal({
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
    linkHandler: {
      activate: activateLink,
      hover: linkHandler.hover,
      leave: linkHandler.leave,
      allowNonHttpProtocols: true,
    },
  });

  // OSC 52 — let the program inside the terminal set the system clipboard (this is how
  // Claude Code copies). xterm doesn't wire this up itself, so we do.
  // Route through the main process — see writeClipboard — because the renderer clipboard
  // is unreliable on Wayland.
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
    (window.api.writeClipboard(text) as Promise<unknown>).catch(() => {});
    return true;
  });

  const fitAddon = new FitAddon();
  terminal.loadAddon(fitAddon);
  terminal.loadAddon(new WebLinksAddon(activateLink, { hover: linkHandler.hover, leave: linkHandler.leave }));
  const searchAddon = new SearchAddon();
  terminal.loadAddon(searchAddon);
  terminal.loadAddon(new UnicodeGraphemesAddon());
  terminal.unicode.activeVersion = '15';
  terminal.open(container);
  container.style.backgroundColor = terminalTheme().background!;

  // GPU-accelerated rendering via WebGL — drops renderer+compositor CPU ~50-70%.
  // terminal-gpu.js gives it only to terminals on screen (after terminal.open(),
  // which needs the attached DOM); the others, and machines without WebGL
  // support, use xterm's default DOM renderer.
  pageGpu()?.register(sessionId, terminal, container);

  // --- Terminal search bar (Cmd/Ctrl+F): ui/find's bar over the SearchAddon (terminal-find.tsx) ---
  // The matches' colours, in the app theme's terms when the terminal follows it.
  // The current match also gets an outline: the selection is drawn over its background.
  const searchDecorations = (): SearchDecorations => {
    const color = (value: string) => (appTerminalTheme() ? appTheme()!.color(value, 'backgroundColor') : value);
    const match = color('#515C6A');
    const active = color('#EAA549');
    return { matchBackground: match, activeMatchBackground: active, activeMatchBorder: active, matchOverviewRuler: match, activeMatchColorOverviewRuler: active };
  };
  const find = mountTerminalFind(container, terminal, searchAddon, searchDecorations);
  const openSearchBar = () => find.controller.open();
  const closeSearchBar = () => find.controller.close();

  const entry: TerminalEntry = { terminal, element: container, fitAddon, searchAddon, openSearchBar, closeSearchBar, session, closed: false };
  // OSC 7 is emitted by shells with directory reporting enabled. Otherwise
  // the session's launch folder remains the best known working directory.
  const cwdRegistration = terminal.parser.registerOscHandler(7, value => {
    try {
      const url = new URL(value);
      if (url.protocol !== 'file:') return false;
      const cwd = decodeURIComponent(url.pathname);
      if (cwd.startsWith('/') && !/[\x00-\x1f\x7f]/.test(cwd)) entry.cwd = cwd.replace(/^\/([a-z]:[/\\])/i, '$1');
    } catch {}
    return true;
  });
  beginTerminalReplay(entry);
  openSessions.set(sessionId, entry);
  terminal.loadAddon(createTerminalZoomAddon(entry, { mac: isMac(), onWheel: linkHandler.leave }));
  // OSC 8 and web links retain precedence over detected filesystem paths.
  const fileLinks = createFileLinkProvider(terminal, {
    getSession: () => entry.session, ...linkActions,
  });
  const fileLinkRegistration: IDisposable = terminal.registerLinkProvider(fileLinks as unknown as Parameters<Terminal['registerLinkProvider']>[0]);
  // The plain-text axiboard-ui://<id> of show_ui's result line; the session is read at click time (Codex re-keys, forks).
  const genUiLinks = createGenUiLinkProvider(terminal, id => {
    openGenUiDialog({ id, sessionId: entry.session.sessionId });
    linkActions.hideTooltip();
  }, linkActions);
  const genUiLinkRegistration: IDisposable = terminal.registerLinkProvider(genUiLinks);
  const linkScroll = terminal.onScroll(linkHandler.leave);
  const linkResize = terminal.onResize(linkHandler.leave);
  container.addEventListener('mouseleave', linkHandler.leave);
  container.addEventListener('wheel', linkHandler.leave, { passive: true });
  // On both windows: a terminal opened later is mirrored on the sidebar's window, as the bridge did.
  const stopBlurListen = listenOnBothWindows('window', 'blur', linkHandler.leave);
  terminal.loadAddon({
    activate() {},
    dispose() {
      fileLinks.dispose(); fileLinkRegistration.dispose(); cwdRegistration.dispose();
      genUiLinks.dispose(); genUiLinkRegistration.dispose();
      linkScroll.dispose(); linkResize.dispose();
      container.removeEventListener('mouseleave', linkHandler.leave);
      container.removeEventListener('wheel', linkHandler.leave);
      stopBlurListen();
      linkHandler.dispose(); linkTooltip.dispose();
      find.dispose();
    },
  });
  restoreTerminalHistory(entry);

  // Wire up IPC (use entry.session.sessionId so fork re-keying works)
  terminal.onData(data => {
    if (data === '\x1b[I' || data === '\x1b[O') return;
    window.api.sendInput(entry.session.sessionId, data);
  });
  setupTerminalKeyBindings(terminal, container, () => entry.session.sessionId, { onFind: openSearchBar });
  setupDragAndDrop(container, () => entry.session.sessionId);
  terminal.onResize(({ cols, rows }) => {
    if (entry.shadow) return;
    window.api.resizeTerminal(entry.session.sessionId, cols, rows);
  });
  terminal.onTitleChange(title => {
    entry.ptyTitle = title;
    if (app.activeSessionId === entry.session.sessionId) updatePtyTitle();
  });
  return entry;
}

// Did the user end this session, or did it die on its own? An exit the user
// asked for tears the session down; anything else keeps the terminal mounted
// behind an exit banner so the error output stays readable.
//
// `userStopped` covers the UI stop button (main marks the kill as requested).
// A clean code-0 exit with no signal covers `/exit` and ctrl-D. Everything
// else — a non-zero code, or a signal we didn't send (SIGSEGV, an OOM kill) —
// is a death. The exit code alone can't decide this: node-pty reports a
// signal kill as code 0, so the stop button would look exactly like a crash.
export function wasIntentionalExit({ exitCode, signal, userStopped }: { exitCode?: number | null; signal?: unknown; userStopped?: boolean }): boolean {
  if (userStopped) return true;
  return exitCode === 0 && !signal;
}

// Clean up a closed session entry (dispose terminal, remove DOM, remove from maps).
export function destroySession(sessionId: string, { forgetPersisted = true, preserveHistory = false }: { forgetPersisted?: boolean; preserveHistory?: boolean } = {}): void {
  const entry = sessions().get(sessionId);
  const session = (entry?.session || sessionMap().get(sessionId)) as TerminalSession | undefined;
  if (preserveHistory) {
    if (entry) saveTerminalHistory(entry);
  } else {
    forgetTerminalHistory(sessionId);
  }
  if (forgetPersisted && session?.type === 'terminal') forgetPersistedTerminalSession(sessionId);
  if (!entry) return;
  window.api.closeTerminal(sessionId);
  pageGpu()?.unregister(sessionId, entry.terminal);
  entry.terminal.dispose();
  entry.element.remove();
  openSessions.delete(sessionId);
  projectHelpers().forgetProjectSessionState?.(sessionId);
  const card = gridCards().get(sessionId);
  if (card) { card.remove(); gridCards().delete(sessionId); }
}

/** Leaving the page keeps each terminal's tail and the raw terminals still open (installTerminalManager adds it). */
function saveTerminalsOnUnload(): void {
  for (const entry of sessions().values()) {
    saveTerminalHistory(entry);
    if (entry.session?.type === 'terminal' && !entry.closed) persistTerminalSession(entry.session);
  }
}

/** showSession's signature as its wrappers see it (they may pass more arguments along). */
export type ShowSessionFn = (sessionId: string, ...rest: unknown[]) => unknown;

// Make a session visible in the current view mode (grid or single).
// Handles sidebar highlight, notifications, header, fit, and focus.
function showSessionNow(sessionId: string): void {
  const entry = sessions().get(sessionId);
  const session = sessionMap().get(sessionId) || (entry && entry.session);
  leaveTaskLogView();

  // Update sidebar active state
  queryAllInPage('.session-item.active').forEach(el => el.classList.remove('active'));
  const item = queryInPage(`[data-session-id="${sessionId}"]`);
  if (item) item.classList.add('active');
  setActiveSession(sessionId);
  clearNotifications(sessionId);

  if (app.gridViewActive) {
    // Ensure grid layout is set up (e.g. on first session after startup restore)
    if (!el('terminalsEl').classList.contains('grid-layout')) {
      showGridView();
    }
    if (entry && gridCards().has(sessionId)) {
      // Already in grid — just focus it
      focusGridCard(sessionId);
    } else if (entry) {
      // New entry not yet in grid — wrap and focus
      wrapInGridCard(sessionId);
      fitAndScroll(entry);
      requestAnimationFrame(() => focusGridCard(sessionId));
      el('gridViewerCount').textContent = gridCards().size + ' session' + (gridCards().size !== 1 ? 's' : '');
    }
  } else {
    // Single terminal view
    document.querySelectorAll('.terminal-container').forEach(el => el.classList.remove('visible'));
    el('placeholder').style.display = 'none';
    hidePlanViewer();
    if (session) showTerminalHeader(session);
    if (entry) {
      entry.element.classList.add('visible');
      entry.terminal.focus();
      fitAndScroll(entry);
      syncTileLayout(sessionId);
    }
  }
  // The Projects and Sessions tabs keep a project's session under its project's header and tabs (projects-view.js).
  onSessionShown(sessionId);
  noteScreen(); // the mouse's back button (nav-back.ts)
}

// The wrappers other modules put around showSession (the Session Overview
// keeps a session on its page, a session window shows only its own session, a
// project window relays it to the main window): every caller goes through
// them, as every caller of the old page global did when those modules replaced
// it at DOMContentLoaded (app/shell/replaceable.ts).
const showSessionChain = replaceable<ShowSessionFn>(showSessionNow as ShowSessionFn);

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

export function setupDragAndDrop(container: HTMLElement, getSessionId: () => string): void {
  let dragCounter = 0;
  container.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragCounter++;
    container.classList.add('drag-over');
  });
  container.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer!.dropEffect = 'copy';
  });
  container.addEventListener('dragleave', () => {
    dragCounter--;
    if (dragCounter <= 0) {
      dragCounter = 0;
      container.classList.remove('drag-over');
    }
  });
  container.addEventListener('drop', (e) => {
    e.preventDefault();
    dragCounter = 0;
    container.classList.remove('drag-over');
    const files = e.dataTransfer!.files;
    if (!files.length) return;
    const paths = Array.from(files).map(f => shellEscape(window.api.getPathForFile(f)));
    window.api.sendInput(getSessionId(), paths.join(' '));
  });
}

/**
 * Hands the zoom the fit functions it needs and listens for the page's unload,
 * as the classic terminal-manager script did.
 */
export function installTerminalManager(): void {
  // The zoom refits through this module's functions (terminal-zoom.ts cannot import them: this module imports it).
  setTerminalFit({ isAtBottom, safeFit: safeFit as (entry: unknown) => void });
  window.addEventListener('beforeunload', saveTerminalsOnUnload);
}
