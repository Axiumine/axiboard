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
import type { MessageSearch } from '../message-search';
import type { MessageWindowDb, MessageWindowOptions, MessageWindowRow, MessageWindows } from '../message-windows';
import type { SideQuestionEntry } from '../side-questions';
import type { TrustedLaunch } from '../remote-launch';
import type { SessionOrigin } from '../../../shared/src/session-origin';
import type { TranscriptReads } from '../transcript-reads';
import type Database from 'better-sqlite3';
import { startReading } from '../agents/ask-grants';
import { register as registerSessionLaunches } from './session-launches';
import type { Checked } from './handler-types';
import { textSearchOf } from '../../../shared/src/list-search';
import { isList, messageIn, messageOf } from '../../common/unknown-values';

/** A session in main.js's activeSessions, as these handlers read it. */
interface ActiveSession {
  exited?: boolean;
  stopRequested?: boolean;
  runtime?: string;
  projectPath: string;
  pty: { pid?: number | null; kill(): void; relabel?(labels: Record<string, string>): void };
}

/** A session's row in the cache, as these handlers read it. */
interface CachedSession {
  runtime?: string;
  summary?: string | null;
}

/** What OpenCode's service answers when it stopped a session's agent (opencode-tools.js). */
interface StoppedAgent {
  stopped?: boolean;
  automations?: unknown;
}

export interface SessionsDeps {
  activeSessions: Map<string, ActiveSession>;
  dbModule: Omit<MessageWindowDb, 'getMessageWindows'> & {
    searchSessionIds(query: string, sessionIds: string[]): unknown;
    searchSessionBodyIds(query: string): unknown;
    getMessageWindows(sessionIds?: string[]): Array<MessageWindowRow & { sessionId: string }>;
    database: Database.Database;
  };
  frontSessionId: string | null;
  getCachedSession: Checked<(sessionId: string) => CachedSession | null | undefined>;
  log: { error(...args: unknown[]): void };
  mainWindow: BrowserWindow | null;
  /** First and Last, on the search worker (message-search.ts). */
  messageSearch: MessageSearch;
  messageWindows: {
    lastMessageText(windows: MessageWindows, max?: number): string;
    parseMessageWindows(row: MessageWindowRow | null | undefined): MessageWindows;
  };
  notifyRendererProjectsChanged: Checked<(scope?: string) => void>;
  opencodeTools: { stop(sessionId: string, session: ActiveSession): Promise<StoppedAgent | null | undefined> | null };
  /** The Task Manager's way out of a process tree (process-monitor.ts). */
  processMonitor: { stopTree(pid: number, stop: () => unknown): Promise<{ ok: boolean; error?: string }> };
  searchByType(type: unknown, query: unknown, options: { limit: number; titleOnly: boolean }): unknown;
  sideQuestions(sessionId: string): SideQuestionEntry[];
  sessionAlerts: { noticesChanged(notices: unknown): void; refresh(): void };
  /** For a paired device alone (remote-api.ts): the window opens its sessions with open-terminal. */
  sessionLauncher: { launch(spec: object, trusted: TrustedLaunch): unknown };
  sessionNotices: { publish(notices: unknown): void };
  sessionsReady: Promise<unknown>;
  sessionStates(activeSessions: Map<string, ActiveSession>): unknown;
  setArchived: Checked<(sessionId: string, archived: number) => unknown>;
  setName: Checked<(sessionId: string, name: string | null) => unknown>;
  setPinnedOrder: Checked<(sessionIds: string[]) => unknown>;
  STOP_NOT_CONFIRMED: string;
  toggleStar: Checked<(sessionId: string) => unknown>;
  /** The reads of a session's transcript, on the transcript worker. */
  transcripts: TranscriptReads;
  updateSearchTitle: Checked<(sessionId: string, type: string, title: string) => unknown>;
}

/** A read of a session in the cache: what `read` answers, or { error } when it is not there or cannot be read. */
async function readOf(ctx: SessionsDeps, sessionId: string, read: (row: CachedSession) => Promise<object>): Promise<object> {
  const row = ctx.getCachedSession(sessionId);
  if (!row) return { error: 'Session not found in cache' };
  try {
    return await read(row);
  } catch (err) {
    return { error: messageIn(err) };
  }
}

const isText = (value: unknown): value is string => typeof value === 'string';

/**
 * Closes a session's terminal, and sees that nothing it started is left (stopTree): a child that ignores the hangup would
 * outlive the session. Answers once the terminal is closed; what is left of the tree is seen to after. An OpenCode session
 * only has its terminal closed: its agent runs in a service that other sessions share, which may be a child of this one.
 */
function closeSession(ctx: SessionsDeps, session: ActiveSession): { ok: true } | Promise<{ ok: true }> {
  const { pid } = session.pty;
  if (!pid || pid <= 1 || session.runtime === 'opencode') {
    session.pty.kill();
    return { ok: true };
  }
  return new Promise((resolve, reject) => {
    const hangUp = (): void => {
      try {
        if (!session.exited) session.pty.kill();
        resolve({ ok: true });
      } catch (err) {
        reject(new Error(messageIn(err)));
      }
    };
    ctx.processMonitor.stopTree(pid, hangUp).then(
      (result) => {
        if (!result.ok) ctx.log.error('[stop-session]', result.error);
      },
      (err: unknown) => {
        reject(new Error(messageIn(err)));
      },
    );
  });
}

// --- IPC: stop-session ---
// The window's Stop and the stop_session tool. An OpenCode session's agent and
// its subagents run in OpenCode's service, where closing the terminal does not
// stop them: they are stopped there first (opencode-tools.js), and then the
// terminal closes, as for any session, even when that stop is not confirmed.
function stopSession(ctx: SessionsDeps, sessionId: string): object {
  const { STOP_NOT_CONFIRMED, activeSessions, log, opencodeTools } = ctx;
  const session = activeSessions.get(sessionId);
  if (!session || session.exited) return { ok: false, error: 'not running' };
  session.stopRequested = true;
  const stopping = session.runtime === 'opencode' ? opencodeTools.stop(sessionId, session) : null;
  if (!stopping) return closeSession(ctx, session);
  const closeTerminal = () => {
    if (!session.exited) session.pty.kill();
  };
  return stopping.then(
    (agent) => {
      closeTerminal();
      if (!agent) return { ok: true };
      if (agent.stopped) return { ok: true, automations: agent.automations };
      return { ok: false, error: STOP_NOT_CONFIRMED, unconfirmed: true, automations: agent.automations };
    },
    (err: unknown) => {
      log.error('[opencode] could not stop a session through its service', err);
      closeTerminal();
      return { ok: false, error: STOP_NOT_CONFIRMED, unconfirmed: true };
    },
  );
}

/** The searches over the sessions, and the preview of each in a list. */
function registerSearch(ipcMain: IpcMainLike, ctx: SessionsDeps): void {
  // --- IPC: search ---
  ipcMain.handle('search-session-ids', (_event: unknown, query: unknown, sessionIds: unknown) => {
    const { dbModule } = ctx;
    if (typeof query !== 'string' || !isList(sessionIds) || !sessionIds.every(isText)) return [];
    return dbModule.searchSessionIds(query, sessionIds);
  });

  ipcMain.handle('search', (_event: unknown, type: unknown, query: unknown, titleOnly: unknown) => ctx.searchByType(type, query, { limit: 50, titleOnly: !!titleOnly }));

  ipcMain.handle('search-sessions', (_event: unknown, query: unknown, options: (MessageWindowOptions & { which?: unknown }) | null | undefined) => {
    if (typeof query !== 'string') return [];
    if (options?.which === 'all') return ctx.dbModule.searchSessionBodyIds(query);
    return ctx.messageSearch.search(query, options || {});
  });

  // The same search as VS Code's: with Match case, Match whole word or a regular expression (session-find.ts).
  ipcMain.handle('find-sessions', async (event: { sender?: { id: number } } | null | undefined, query: unknown, options: unknown) => {
    if (typeof query !== 'string' || !query.trim()) return { ids: [] };
    try {
      return { ids: await ctx.messageSearch.find(query, textSearchOf(options), event?.sender?.id) };
    } catch (err) {
      return { error: messageOf(err) };
    }
  });

  // The last message of each session asked for, cut at 300 characters: { [id]: text }.
  ipcMain.handle('get-session-previews', (_event: unknown, sessionIds: unknown) => {
    const { dbModule, messageWindows } = ctx;
    if (!isList(sessionIds) || !sessionIds.every(isText)) return {};
    const previews: Record<string, string> = {};
    for (const row of dbModule.getMessageWindows(sessionIds)) {
      previews[row.sessionId] = messageWindows.lastMessageText(messageWindows.parseMessageWindows(row), 300);
    }
    return previews;
  });
}

/** A session starred, moved among the pinned ones, or renamed. */
function registerNaming(ipcMain: IpcMainLike, ctx: SessionsDeps): void {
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
    if (!isList(sessionIds) || !sessionIds.every(isText)) return { error: 'The order is a list of sessions' };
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
}

/** A session's transcript, whole, its end, or what came since or before. */
function registerTranscripts(ipcMain: IpcMainLike, ctx: SessionsDeps): void {
  // The transcripts are read on the transcript worker, so that a large one does not freeze the windows (transcript-reads.ts).
  ipcMain.handle('read-session-jsonl', (_event: unknown, sessionId: string) => readOf(ctx, sessionId, async (row) => ({ entries: await ctx.transcripts.entries(row) })));

  ipcMain.handle('get-session-last-message', (_event: unknown, sessionId: string) =>
    readOf(ctx, sessionId, async (row) => {
      const { text, truncated } = await ctx.transcripts.lastAssistant(row);
      return { text, truncated };
    }),
  );

  // The entries written since `cursor` (from the previous call: a byte offset, or a database CLI's own position), so a client that
  // follows a live session does not re-read it all. More than an answer may hold: the tail below in their place, with `reset`, to
  // start over from. `maxBytes`, here and in the next two, is the size of an answer to a device (remote-api.ts); the window has none.
  ipcMain.handle('read-session-entries', (_event: unknown, sessionId: string, cursor: number | null | undefined, maxBytes?: number) =>
    readOf(ctx, sessionId, async (row) => {
      const read = await ctx.transcripts.since(row, cursor || 0, maxBytes);
      return { ...read, entries: [...read.entries, ...ctx.sideQuestions(sessionId)] };
    }),
  );

  // The last `count` entries of a conversation, for a first look at a long one:
  // all of it would take seconds to decrypt and lay out on a phone. `earlier`
  // says how many messages are left out, `before` where the entries start (for
  // read-session-before); `cursor` follows on as above.
  ipcMain.handle('read-session-tail', (_event: unknown, sessionId: string, count: number, maxBytes?: number) =>
    readOf(ctx, sessionId, async (row) => {
      const tail = await ctx.transcripts.tail(row, count, maxBytes);
      return { ...tail, entries: [...tail.entries, ...ctx.sideQuestions(sessionId)] };
    }),
  );

  // The same end for a window, which shows it at once: read from the end of the file, however long that is. Where it starts
  // (`before` and `earlier`) comes from read-session-place, as counting takes the whole file the first time.
  ipcMain.handle('read-session-end', (_event: unknown, sessionId: string, count: number) =>
    readOf(ctx, sessionId, async (row) => {
      const end = await ctx.transcripts.end(row, count);
      return { ...end, shown: end.entries.length, entries: [...end.entries, ...ctx.sideQuestions(sessionId)] };
    }),
  );
  ipcMain.handle('read-session-place', (_event: unknown, sessionId: string, ...[cursor, shown, messages]: [cursor: number, shown: number, messages: number]) => readOf(ctx, sessionId, (row) => ctx.transcripts.place(row, { cursor, shown, messages })));

  // The `count` messages before the place a tail, or an earlier call, started at
  // (its `before`), with the tool calls between them.
  ipcMain.handle('read-session-before', (_event: unknown, sessionId: string, ...page: [before: number, count: number, maxBytes?: number]) => readOf(ctx, sessionId, (row) => ctx.transcripts.before(row, ...page)));
}

/** The notices of the sessions, and which one is in front. */
function registerAlerts(ipcMain: IpcMainLike, ctx: SessionsDeps): void {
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
}

export function register(ipcMain: IpcMainLike, ctx: SessionsDeps): void {
  registerSearch(ipcMain, ctx);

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

  ipcMain.handle('stop-session', (_event: unknown, sessionId: string) => stopSession(ctx, sessionId));

  registerNaming(ipcMain, ctx);
  registerTranscripts(ipcMain, ctx);

  // Busy, waiting-for-the-user and starting, for every live PTY at once. Not before the sessions kept while Axiboard was
  // closed are picked up: one that does nothing tells no one later that it runs.
  ipcMain.handle('get-session-states', async () => {
    await ctx.sessionsReady;
    return ctx.sessionStates(ctx.activeSessions);
  });

  registerSessionLaunches(ipcMain, ctx); // what a new session was started with (ipc/session-launches.ts)

  registerAlerts(ipcMain, ctx);

  // The origin is what the remote API adds: the phone, or the terminal of Axiboard Server.
  ipcMain.handle('launch-session', (_event: unknown, spec: object | null | undefined, origin: SessionOrigin = 'phone') => startReading(spec, (reading) => ctx.sessionLauncher.launch(spec || {}, { origin, ...reading })));

  // --- IPC: archive-session ---
  ipcMain.handle('archive-session', (_event: unknown, sessionId: string, archived: unknown) => {
    const { notifyRendererProjectsChanged, setArchived } = ctx;
    const val = archived ? 1 : 0;
    setArchived(sessionId, val);
    notifyRendererProjectsChanged('sessions');
    return { archived: val };
  });
}
