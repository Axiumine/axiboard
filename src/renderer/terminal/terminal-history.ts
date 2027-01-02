// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a terminal keeps across a restart of the app: the plain-text tail of each session's terminal, and the raw
// terminals still open. Both in localStorage.
import { app } from '../app/shell/state';
import { isShell } from '../../../shared/src/other-cli';
import { isList } from '../../common/unknown-values';
import { present } from '../../common/present';
import { isHistoryStore, isSessionRow, type HistoryStore } from './history-guards';
import { sessions, type TerminalEntry, type TerminalSession } from './terminal-entries';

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

/** The buffer fields the history reads (xterm's IBuffer, or a test's stand-in). */
interface HistoryBuffer {
  length: number;
  getLine(y: number): { translateToString(trimRight?: boolean): string; isWrapped?: boolean } | undefined;
}

/** The fields of a terminal's entry that a save reads: a test's stand-in may lack any of them. */
interface SavedTerminal {
  session?: TerminalSession;
  terminal?: { buffer?: { active?: HistoryBuffer } };
  historySaveTimer?: ReturnType<typeof setTimeout> | null;
}

/** The rows of the buffer's tail as logical lines: wrapped rows are joined. */
function logicalRows(buffer: HistoryBuffer, start: number): string[] {
  const logical: string[] = [];
  for (let i = start; i < buffer.length; i++) {
    const line = buffer.getLine(i);
    if (!line || typeof line.translateToString !== 'function') continue;
    const text = line.translateToString(true);
    if (line.isWrapped && logical.length) logical[logical.length - 1] = present(logical.at(-1), 'the row being joined') + text;
    else logical.push(text);
  }
  return logical;
}

/** Without the blank lines at its start and end. */
function trimBlankLines(logical: string[]): string[] {
  while (logical[0]?.trim() === '') logical.shift();
  while (logical.at(-1)?.trim() === '') logical.pop();
  return logical;
}

/** The last `maxChars` characters, from the first whole line. */
function lastChars(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const tail = text.slice(-maxChars);
  const firstBreak = tail.indexOf('\n');
  return firstBreak >= 0 ? tail.slice(firstBreak + 1) : tail;
}

/** Extract the visible buffer tail as plain text, joining wrapped rows. */
export function terminalBufferText(buffer: HistoryBuffer | null | undefined, maxLines = TERMINAL_HISTORY_MAX_LINES, maxChars = TERMINAL_HISTORY_MAX_CHARS): string {
  if (!buffer || !Number.isFinite(buffer.length) || typeof buffer.getLine !== 'function') return '';
  const start = Math.max(0, buffer.length - Math.max(1, maxLines));
  return lastChars(trimBlankLines(logicalRows(buffer, start)).join('\n'), maxChars);
}

/** Grey restored text followed by an explicit reset, so live output is normal. */
export function restoredTerminalHistoryAnsi(text: string | number | null | undefined): string {
  if (!text) return '';
  const safe = String(text).replaceAll('\x1b', '').replace(/\r?\n/g, '\r\n');
  return `\x1b[90m${safe}\x1b[0m\r\n\x1b[2;90m── restored terminal history ──\x1b[0m\r\n`;
}

function readTerminalHistoryStore(): HistoryStore {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(TERMINAL_HISTORY_KEY) || '{}');
    return isHistoryStore(value) ? value : {};
  } catch {
    return {};
  }
}

function writeTerminalHistoryStore(store: HistoryStore): void {
  try {
    localStorage.setItem(TERMINAL_HISTORY_KEY, JSON.stringify(store));
  } catch {
    /* storage full or closed */
  }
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
  if (!Object.hasOwn(store, sessionId)) return;
  Reflect.deleteProperty(store, sessionId);
  writeTerminalHistoryStore(store);
}

export function saveTerminalHistory(entry: SavedTerminal): void {
  clearTimeout(entry.historySaveTimer ?? undefined);
  entry.historySaveTimer = null;
  const sessionId = entry.session?.sessionId;
  if (entry.session?.archived) {
    forgetTerminalHistory(sessionId);
    return;
  }
  const text = terminalBufferText(entry.terminal?.buffer?.active);
  if (!sessionId || !text) return;
  const store = readTerminalHistoryStore();
  store[sessionId] = { text, savedAt: Date.now() };
  const keep = Object.entries(store)
    .sort((a, b) => Number(b[1]?.savedAt || 0) - Number(a[1]?.savedAt || 0))
    .slice(0, TERMINAL_HISTORY_MAX_SESSIONS);
  writeTerminalHistoryStore(Object.fromEntries(keep));
}

export function scheduleTerminalHistorySave(entry: TerminalEntry): void {
  const saved: SavedTerminal = entry;
  if (saved.session?.archived) {
    forgetTerminalHistory(saved.session.sessionId);
    return;
  }
  clearTimeout(entry.historySaveTimer ?? undefined);
  entry.historySaveTimer = setTimeout(() => saveTerminalHistory(entry), TERMINAL_HISTORY_SAVE_DELAY);
}

export function restoreTerminalHistory(entry: TerminalEntry): void {
  // A renderer reload reattaches to a still-live main-process PTY, whose own
  // buffer is replayed in full. Only add the persisted tail when a new PTY is
  // about to resume the session, otherwise the same output appears twice.
  if (app.activePtyIds.has(entry.session.sessionId)) return;
  const saved = readTerminalHistoryStore()[entry.session.sessionId];
  if (!saved?.text) return;
  entry.terminal.write(restoredTerminalHistoryAnsi(saved.text));
  entry.historyRestored = true;
}

/** Rows come back from localStorage: what should be text may be a number. */
const textOf = (value: string | number): string => String(value);
const textOrNull = (value: string | null | undefined): string | null => (value ? textOf(value) : null);

/**
 * The durable subset needed to reopen a raw shell after the app exits. Not of a CLI the user added: its conversation
 * could not go on, and a row that starts a new one would say that it does.
 */
export function persistedTerminalRecord(session: Partial<TerminalSession> | null | undefined): TerminalSession | null {
  if (!session || !isShell(session) || !session.sessionId || !session.projectPath) return null;
  return {
    sessionId: textOf(session.sessionId),
    summary: 'Terminal',
    firstPrompt: '',
    projectPath: textOf(session.projectPath),
    projectId: textOrNull(session.projectId),
    trackId: textOrNull(session.trackId),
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
  try {
    rows = JSON.parse(raw || '[]');
  } catch {
    return [];
  }
  if (!isList(rows)) return [];
  const seen = new Set<string>();
  const sessions: TerminalSession[] = [];
  for (const row of rows.filter(isSessionRow)) {
    const session = persistedTerminalRecord(row);
    if (!session || seen.has(session.sessionId)) continue;
    seen.add(session.sessionId);
    sessions.push(session);
  }
  return sessions;
}

export function persistedTerminalSessions(): TerminalSession[] {
  try {
    return parsePersistedTerminalSessions(localStorage.getItem(PERSISTED_TERMINALS_KEY));
  } catch {
    return [];
  }
}

function writePersistedTerminalSessions(sessions: TerminalSession[]): void {
  try {
    localStorage.setItem(PERSISTED_TERMINALS_KEY, JSON.stringify(sessions));
  } catch {
    /* storage full or closed */
  }
}

export function persistTerminalSession(session: Partial<TerminalSession> | null | undefined): void {
  const record = persistedTerminalRecord(session);
  if (!record) return;
  const sessions = persistedTerminalSessions().filter((item) => item.sessionId !== record.sessionId);
  sessions.push(record);
  writePersistedTerminalSessions(sessions);
}

export function forgetPersistedTerminalSession(sessionId: string | null | undefined): void {
  if (!sessionId) return;
  const sessions = persistedTerminalSessions();
  const kept = sessions.filter((session) => session.sessionId !== sessionId);
  if (kept.length !== sessions.length) writePersistedTerminalSessions(kept);
}

/** Move early output saved under a temporary Codex/fork id to its real id. */
export function rekeyTerminalHistory(oldId: string | null | undefined, newId: string | null | undefined): void {
  if (!oldId || !newId || oldId === newId) return;
  const store = readTerminalHistoryStore();
  const old = store[oldId];
  if (!old) return;
  const kept = store[newId];
  if (!kept || Number(old.savedAt || 0) > Number(kept.savedAt || 0)) store[newId] = old;
  Reflect.deleteProperty(store, oldId);
  writeTerminalHistoryStore(store);
}
