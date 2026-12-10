// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions' IPC handlers: the search, the previews and the lists of
// sessions, a session stopped, starred, pinned, renamed, read, launched or
// archived, its state and notices, and the session in front. Moved from
// main.js unchanged. register() is called where main.js registered the first
// of them; main.js's state is read through `ctx`'s getters when a window or a
// phone asks (its lets where the handler reads or sets them).

/** The two methods of Electron's ipcMain that register uses. */
interface IpcMainLike {
  handle(channel: string, listener: (...args: never[]) => unknown): unknown;
  on(channel: string, listener: (...args: never[]) => unknown): unknown;
}

import type { BrowserWindow, IpcMainEvent } from 'electron';
import type { MessageWindowDb, MessageWindowOptions, MessageWindowRow, MessageWindows } from '../message-windows';
import type { ConversationPart, TranscriptEntry, TranscriptHarness, TranscriptRead } from '../transcript-reader';

/** A session in main.js's activeSessions, as these handlers read it. */
interface ActiveSession {
  exited?: boolean;
  stopRequested?: boolean;
  runtime?: string;
  pty: { kill(): void };
}

/** A session's row in the cache, as these handlers read it. */
interface CachedSession {
  runtime?: string;
  summary?: string;
}

/** What OpenCode's service answers when it stopped a session's agent (opencode-tools.js). */
interface StoppedAgent {
  stopped?: boolean;
  automations?: unknown;
}

export interface SessionsDeps {
  activeSessions: Map<string, ActiveSession>;
  conversationBefore(entries: TranscriptEntry[], before: number, count: number): ConversationPart;
  conversationTail(entries: TranscriptEntry[], count: number): ConversationPart;
  dbModule: Omit<MessageWindowDb, 'getMessageWindows'> & {
    searchSessionIds(query: string, sessionIds: string[]): unknown;
    searchSessionBodyIds(query: string): unknown;
    getMessageWindows(sessionIds?: string[]): Array<MessageWindowRow & { sessionId: string }>;
  };
  frontSessionId: string | null;
  getCachedSession(sessionId: string): CachedSession | null | undefined;
  getHarness(runtime: string | undefined): TranscriptHarness;
  lastAssistantMessage(entries: unknown): { text: string; truncated: boolean };
  log: { error(...args: unknown[]): void };
  mainWindow: BrowserWindow | null;
  messageWindows: {
    searchMessageWindows(query: unknown, options: MessageWindowOptions, db: MessageWindowDb): Array<string | undefined>;
    lastMessageText(windows: MessageWindows, max?: number): string;
    parseMessageWindows(row: MessageWindowRow | null | undefined): MessageWindows;
  };
  notifyRendererProjectsChanged(scope?: string): void;
  opencodeTools: { stop(sessionId: string, session: ActiveSession): Promise<StoppedAgent | null | undefined> | null };
  readSessionViewerEntries(row: CachedSession): unknown;
  readViewerEntriesSince(harness: TranscriptHarness, row: unknown, cursor?: number): TranscriptRead<TranscriptEntry>;
  searchByType(type: unknown, query: unknown, limit: number, titleOnly: boolean): unknown;
  sideQuestions(sessionId: string): TranscriptEntry[];
  sessionAlerts: { noticesChanged(notices: unknown): void; refresh(): void };
  sessionLauncher: { launch(spec: object): unknown };
  sessionNotices: { publish(notices: unknown): void };
  sessionsReady: Promise<unknown>;
  sessionStates(activeSessions: Map<string, ActiveSession>): unknown;
  setArchived(sessionId: string, archived: number): unknown;
  setName(sessionId: string, name: string | null): unknown;
  setPinnedOrder(sessionIds: string[]): unknown;
  STOP_NOT_CONFIRMED: string;
  toggleStar(sessionId: string): unknown;
  updateSearchTitle(sessionId: string, type: string, title: string): unknown;
}

export function register(ipcMain: IpcMainLike, ctx: SessionsDeps): void {
  // --- IPC: search ---
  ipcMain.handle('search-session-ids', (_event: unknown, query: unknown, sessionIds: unknown) => {
    const { dbModule } = ctx;
    if (typeof query !== 'string' || !Array.isArray(sessionIds) || sessionIds.some(id => typeof id !== 'string')) return [];
    return dbModule.searchSessionIds(query, sessionIds);
  });

  ipcMain.handle('search', (_event: unknown, type: unknown, query: unknown, titleOnly: unknown) => {
    const { searchByType } = ctx;
    return searchByType(type, query, 50, !!titleOnly);
  });

  ipcMain.handle('search-sessions', (_event: unknown, query: unknown, options: (MessageWindowOptions & { which?: unknown }) | null | undefined) => {
    const { dbModule, messageWindows } = ctx;
    if (typeof query !== 'string') return [];
    if (options?.which === 'all') return dbModule.searchSessionBodyIds(query);
    return messageWindows.searchMessageWindows(query, options || {}, dbModule);
  });

  // The last message of each session asked for, cut at 300 characters: { [id]: text }.
  ipcMain.handle('get-session-previews', (_event: unknown, sessionIds: unknown) => {
    const { dbModule, messageWindows } = ctx;
    if (!Array.isArray(sessionIds) || sessionIds.some(id => typeof id !== 'string')) return {};
    const previews: Record<string, string> = {};
    for (const row of dbModule.getMessageWindows(sessionIds)) {
      previews[row.sessionId] = messageWindows.lastMessageText(messageWindows.parseMessageWindows(row), 300);
    }
    return previews;
  });

  // --- IPC: get-active-sessions ---
  ipcMain.handle('get-active-sessions', async () => {
    const { activeSessions } = ctx;
    await ctx.sessionsReady;
    const active: string[] = [];
    for (const [sessionId, session] of activeSessions) {
      if (!session.exited) active.push(sessionId);
    }
    return active;
  });

  // --- IPC: stop-session ---
  // The window's Stop and the stop_session tool. An OpenCode session's agent and
  // its subagents run in OpenCode's service, where closing the terminal does not
  // stop them: they are stopped there first (opencode-tools.js), and then the
  // terminal closes, as for any session, even when that stop is not confirmed.
  ipcMain.handle('stop-session', (_event: unknown, sessionId: string) => {
    const { STOP_NOT_CONFIRMED, activeSessions, log, opencodeTools } = ctx;
    const session = activeSessions.get(sessionId);
    if (!session || session.exited) return { ok: false, error: 'not running' };
    session.stopRequested = true;
    const stopping = session.runtime === 'opencode' ? opencodeTools.stop(sessionId, session) : null;
    if (!stopping) {
      session.pty.kill();
      return { ok: true };
    }
    const closeTerminal = () => { if (!session.exited) session.pty.kill(); };
    return stopping.then((agent) => {
      closeTerminal();
      if (!agent) return { ok: true };
      if (agent.stopped) return { ok: true, automations: agent.automations };
      return { ok: false, error: STOP_NOT_CONFIRMED, unconfirmed: true, automations: agent.automations };
    }, (err) => {
      log.error('[opencode] could not stop a session through its service', err);
      closeTerminal();
      return { ok: false, error: STOP_NOT_CONFIRMED, unconfirmed: true };
    });
  });

  // --- IPC: toggle-star ---
  ipcMain.handle('toggle-star', (_event: unknown, sessionId: string) => {
    const { notifyRendererProjectsChanged, toggleStar } = ctx;
    const result = toggleStar(sessionId);
    // A pin from a phone shows in the window, and the other way round.
    notifyRendererProjectsChanged('sessions');
    return result;
  });

  // --- IPC: set-pinned-order ---
  // A project's pinned sessions in the order they were dragged into
  // (pinned-order.js), from the sidebar or a phone.
  ipcMain.handle('set-pinned-order', (_event: unknown, sessionIds: unknown) => {
    const { notifyRendererProjectsChanged, setPinnedOrder } = ctx;
    if (!Array.isArray(sessionIds) || !sessionIds.every(id => typeof id === 'string')) return { error: 'The order is a list of sessions' };
    setPinnedOrder(sessionIds);
    notifyRendererProjectsChanged('sessions');
    return { ok: true };
  });

  // --- IPC: rename-session ---
  ipcMain.handle('rename-session', (_event: unknown, sessionId: string, name: string | null | undefined) => {
    const { getCachedSession, notifyRendererProjectsChanged, setName, updateSearchTitle } = ctx;
    setName(sessionId, name || null);
    // Update search index title to include the new name
    const cached = getCachedSession(sessionId);
    const summary = cached?.summary || '';
    updateSearchTitle(sessionId, 'session', (name ? name + ' ' : '') + summary);
    // A rename from a phone shows in the window, and the other way round.
    notifyRendererProjectsChanged('sessions');
    return { name: name || null };
  });

  ipcMain.handle('read-session-jsonl', (_event: unknown, sessionId: string) => {
    const { getCachedSession, readSessionViewerEntries } = ctx;
    const row = getCachedSession(sessionId);
    if (!row) return { error: 'Session not found in cache' };
    try {
      return { entries: readSessionViewerEntries(row) };
    } catch (err) {
      return { error: (err as Error).message };
    }
  });

  ipcMain.handle('get-session-last-message', (_event: unknown, sessionId: string) => {
    const { getCachedSession, lastAssistantMessage, readSessionViewerEntries } = ctx;
    const row = getCachedSession(sessionId);
    if (!row) return { error: 'Session not found in cache' };
    try {
      const { text, truncated } = lastAssistantMessage(readSessionViewerEntries(row));
      return { text, truncated };
    } catch (err) {
      return { error: (err as Error).message };
    }
  });

  // The entries written since `cursor` (from the previous call: a byte offset, or
  // a database CLI's own position), so a client following a live session does
  // not re-read the whole transcript.
  ipcMain.handle('read-session-entries', (_event: unknown, sessionId: string, cursor: number | null | undefined) => {
    const { getCachedSession, getHarness, readViewerEntriesSince, sideQuestions } = ctx;
    const row = getCachedSession(sessionId);
    if (!row) return { error: 'Session not found in cache' };
    try {
      const read = readViewerEntriesSince(getHarness(row.runtime), row, cursor || 0);
      return { ...read, entries: [...read.entries, ...sideQuestions(sessionId)] };
    } catch (err) {
      return { error: (err as Error).message };
    }
  });

  // The last `count` entries of a conversation, for a first look at a long one:
  // all of it would take seconds to decrypt and lay out on a phone. `earlier`
  // says how many messages are left out, `before` where the entries start (for
  // read-session-before); `cursor` follows on as above.
  ipcMain.handle('read-session-tail', (_event: unknown, sessionId: string, count: number) => {
    const { conversationTail, getCachedSession, getHarness, readViewerEntriesSince, sideQuestions } = ctx;
    const row = getCachedSession(sessionId);
    if (!row) return { error: 'Session not found in cache' };
    try {
      const read = readViewerEntriesSince(getHarness(row.runtime), row, 0);
      const tail = conversationTail(read.entries, count);
      return { ...tail, entries: [...tail.entries, ...sideQuestions(sessionId)], cursor: read.cursor };
    } catch (err) {
      return { error: (err as Error).message };
    }
  });

  // The `count` messages before the place a tail, or an earlier call, started at
  // (its `before`), with the tool calls between them.
  ipcMain.handle('read-session-before', (_event: unknown, sessionId: string, before: number, count: number) => {
    const { conversationBefore, getCachedSession, getHarness, readViewerEntriesSince } = ctx;
    const row = getCachedSession(sessionId);
    if (!row) return { error: 'Session not found in cache' };
    try {
      return conversationBefore(readViewerEntriesSince(getHarness(row.runtime), row, 0).entries, before, count);
    } catch (err) {
      return { error: (err as Error).message };
    }
  });

  // Busy, waiting-for-the-user and starting, for every live PTY at once.
  ipcMain.handle('get-session-states', () => ctx.sessionStates(ctx.activeSessions));

  ipcMain.on('session-notices', (_event: unknown, notices: unknown) => {
    const { sessionAlerts, sessionNotices } = ctx;
    sessionNotices.publish(notices);
    sessionAlerts.noticesChanged(notices);
  });

  ipcMain.on('front-session', (event: IpcMainEvent | null | undefined, sessionId: unknown) => {
    const { sessionAlerts } = ctx;
    if (!ctx.mainWindow || event?.sender !== ctx.mainWindow.webContents) return;
    ctx.frontSessionId = typeof sessionId === 'string' ? sessionId : null;
    sessionAlerts.refresh();
  });

  ipcMain.handle('launch-session', (_event: unknown, spec: object | null | undefined) => ctx.sessionLauncher.launch(spec || {}));

  // --- IPC: archive-session ---
  ipcMain.handle('archive-session', (_event: unknown, sessionId: string, archived: unknown) => {
    const { notifyRendererProjectsChanged, setArchived } = ctx;
    const val = archived ? 1 : 0;
    setArchived(sessionId, val);
    notifyRendererProjectsChanged('sessions');
    return { archived: val };
  });
}
