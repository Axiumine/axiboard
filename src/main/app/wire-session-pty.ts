// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's PTY says, followed: busy/idle and notifications from its
// OSC output, the replay buffer, the windows and phones, and its exit; and
// whether an id is another live session's. Moved from main.js unchanged.
// main.js's state is read through `get` when they run: `data` on each chunk,
// `exit` when the PTY ends, `sessions` when an id is checked.

import { statusRecords, unfinishedEscape } from '../cli-state';
import { attempt } from './steps';

interface StatusReport {
  state?: string;
  [field: string]: unknown;
}

interface WiredHarness {
  parseStatusReport?(payload: string): StatusReport | null;
  statusId(id: string | null | undefined): unknown;
  parseTitleState(title: string): string | null;
  titleFromTerminal?(title: string): string | null;
  classifyNotification(message: string): string | null;
}

interface WiredSession {
  pty: {
    onData(listener: (data: string) => void): void;
    onExit(listener: (exit: ExitInfo) => void): void;
  };
  realSessionId?: string | null;
  exited?: boolean;
  activity?: { feedData(data: string): boolean | null } | null;
  /** The escape sequence the last chunk ended in the middle of. */
  _escapeCarry?: string;
  _statusAttention?: boolean;
  opencode?: { openCodeId: string } | null;
  pendingLaunch?: { tag?: string | null } | null;
  _cliBusy?: boolean;
  _titleBusy?: boolean;
  _cliTitle?: string;
  _titleAttention?: boolean;
  _needsAttention?: boolean;
  altScreen?: boolean;
  _suppressBuffer?: boolean;
  outputBuffer: string[];
  outputBufferSize: number;
  mcpServer?: unknown;
  stopRequested?: boolean;
  projectId?: string | null;
}

interface Log {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

type ExitInfo = { exitCode: number; signal?: number; lost?: boolean };

/**
 * A listener of the PTY that fails is logged and goes no further: node-pty
 * would make it an uncaught exception of the main process, and herdr-core's
 * own PTY would pass over the listeners after it.
 */
function guarded<A extends unknown[]>(logOf: () => Log, what: string, listener: (...args: A) => void): (...args: A) => void {
  return (...args: A) => {
    try {
      listener(...args);
    } catch (err) {
      logOf().error(`[session] ${what} failed`, err);
    }
  };
}

/** The PTY with each of its listeners guarded, whatever the listener is. */
function guardListeners(pty: WiredSession['pty'], logOf: () => Log): WiredSession['pty'] {
  return {
    onData: listener => pty.onData(guarded(logOf, 'reading its output', listener)),
    onExit: listener => pty.onExit(guarded(logOf, 'ending its session', listener)),
  };
}

/** Whether the alternate screen is on, from the marks in some output. */
function trackAltScreen(session: WiredSession, text: string, say: (now: 'ON' | 'OFF') => void): void {
  if (text.includes('\x1b[?1049h') || text.includes('\x1b[?47h')) {
    session.altScreen = true;
    say('ON');
  }
  if (text.includes('\x1b[?1049l') || text.includes('\x1b[?47l')) {
    session.altScreen = false;
    say('OFF');
  }
}

/** What an ended session needs to be told that it is over. */
interface Ended {
  sessionId: string;
  session: WiredSession;
  exit: ExitInfo;
  deps: WireExitDeps;
  log: Log;
  /** Is the id another live session's (isAnothersId)? */
  isAnothers: (id: string) => boolean;
}

/** What follows the end of a session's PTY: its tools and IDE server, the window told, and the session forgotten. */
function sessionEnded({ sessionId, session, exit, deps, log, isAnothers }: Ended): void {
  const { endSessionTools, closeMcpServer, detachMcpServer, appIsQuitting, activeSessions, emit, knowledge } = deps;
  const { exitCode, signal, lost } = exit;
  // One step of what follows a session's end: one that fails is logged with the session's id (steps.ts), and the steps after it still run.
  const step = (what: string, run: () => void): void => attempt(log, 'session', `${what} for ${sessionId}`, run);
  session.exited = true;
  // A `lost` one may still be running in herdr-core, and need them (hc-engine.js).
  step('ending its tools', () => { if (!lost) endSessionTools(session); });
  // Clean up MCP server. A `lost` one may still run: the bridge keeps its server.
  step('closing its IDE server', () => { if (lost) detachMcpServer(session.mcpServer); else closeMcpServer(session.mcpServer); });
  session.mcpServer = null;

  const realId = session.realSessionId || sessionId;
  // The renderer needs to tell "the user ended this" from "this died" to
  // decide whether to tear the terminal down or leave it up with a banner.
  // A signal kill reports exitCode 0, so pass the signal and the
  // stop-session flag along rather than making it guess from the code.
  const stopRequested = !!session.stopRequested;
  const sendExit = (id: string) => {
    if (!isAnothers(id)) step('telling the window', () => emit('process-exited', id, exitCode, signal, stopRequested));
  };
  if (!appIsQuitting) {
    sendExit(realId);
    // If a fork/plan-accept transition re-keyed this session under realId
    // but the PTY exited before transition detection ran, also notify the
    // renderer for the original sessionId so it doesn't stay stuck as "Running".
    if (realId !== sessionId && activeSessions.has(sessionId)) sendExit(sessionId);
  }
  // Clean up the original key too in case transition detection hasn't run yet
  for (const id of [realId, sessionId]) {
    if (activeSessions.get(id) === session) activeSessions.delete(id);
  }
  // What the session wrote in the project folder (plans, notes) gets into its graph.
  if (!appIsQuitting && session.projectId) step('its project graph', () => knowledge.sessionEnded(session.projectId as string));
}

export interface WireDataDeps {
  sendTerminalBusy(session: WiredSession, sessionId: string, busy: boolean): void;
  isOwnStatusReport(report: StatusReport, ownId: unknown): boolean;
  applyStatusReport(session: WiredSession, report: StatusReport): Iterable<[string, ...unknown[]]>;
  log: Log;
  emit(channel: string, ...args: unknown[]): void;
  getCachedSession(sessionId: string): unknown;
  notifyRendererProjectsChanged(): void;
  markBusy(session: WiredSession): boolean;
  markIdle(session: WiredSession): boolean;
  progressBusyState(input: { level: string; titleBusy: boolean }): string | null;
  MAX_BUFFER_SIZE: number;
  terminalFanout: { feed(session: WiredSession, data: string): void };
}

export interface WireExitDeps {
  endSessionTools(session: WiredSession): void;
  closeMcpServer(server: unknown): void;
  /** Let go of an IDE server the bridge keeps (a session herdr-core lost track of). */
  detachMcpServer(server: unknown): void;
  appIsQuitting: boolean;
  activeSessions: Map<string, WiredSession>;
  emit(channel: string, ...args: unknown[]): void;
  knowledge: { sessionEnded(projectId: string): void };
}

export interface WireSessionPtyDeps {
  data(): WireDataDeps;
  exit(): WireExitDeps;
  sessions(): Map<string, WiredSession>;
}

export function createWireSessionPty(get: WireSessionPtyDeps) {
  /**
   * Follow a session's PTY: busy/idle and notifications from its OSC output,
   * the replay buffer, the window, and its exit. For a session started here and
   * for one herdr-core kept running while Axiboard was closed alike.
   */
  function wireSessionPty(sessionId: string, session: WiredSession, harness: WiredHarness | null): void {
    const ptyProcess = guardListeners(session.pty, () => get.data().log);
    ptyProcess.onData((data: string) => {
      const {
        sendTerminalBusy, isOwnStatusReport, applyStatusReport, log, emit, getCachedSession,
        notifyRendererProjectsChanged, markBusy, markIdle, progressBusyState, MAX_BUFFER_SIZE, terminalFanout,
      } = get.data();
      const currentId = session.realSessionId || sessionId;
      // What an old process writes until its end, and the end itself (below), are
      // not those of the session that has its id now.
      if (isAnothersId(currentId, session)) return;

      // What is said once (a title, the end of a run) may be cut by the end of a chunk: its start is read again with the
      // rest, only here, never sent twice to the terminal.
      const text = (session._escapeCarry ?? '') + data;
      session._escapeCarry = unfinishedEscape(text);

      // Prompt marks for a plain terminal. Cheap on every chunk: the parse
      // returns immediately unless the chunk actually contains an OSC 133.
      if (session.activity) {
        const busy = session.activity.feedData(text);
        if (busy !== null) sendTerminalBusy(session, currentId, busy);
      }

      // OpenCode's status records (OSC 7501): one per session the TUI has open,
      // its tabs share the folder's, and one with no id that sums them up. Only
      // this session's own records say what it does, under the id OpenCode has
      // for it (the one its launch chose, for a new one), and the summary's idle
      // (isOwnStatusReport). Claude's: whether it waits for the user.
      if (harness?.parseStatusReport) {
        const ownId = session.opencode ? session.opencode.openCodeId : (session.pendingLaunch?.tag || currentId);
        for (const payload of statusRecords(text)) {
          const report = harness.parseStatusReport(payload);
          if (!report || !isOwnStatusReport(report, harness.statusId(ownId))) continue;
          log.debug(`[OSC 7501] session=${currentId} state=${report.state} wasBusy=${!!session._cliBusy}`);
          for (const [channel, ...args] of applyStatusReport(session, report)) {
            if (channel === 'terminal-notification') log.info(`[OSC 7501] session=${currentId} → ATTENTION "${args[0]}"`);
            emit(channel, currentId, ...args);
          }
        }
      }

      // Parse OSC sequences (title changes, progress, notifications, etc.)
      if (text.includes('\x1b]')) {
        const oscMatches = text.matchAll(/\x1b](\d+);([^\x07\x1b]*)(?:\x07|\x1b\\)/g);
        for (const m of oscMatches) {
          const code = m[1];
          const payload = m[2].slice(0, 120);
          // Detect Claude CLI busy state from OSC 0 title (spinner chars = busy, ✳ = idle).
          // OSC 2 sets the title too: herdr-core repaints a kept session's title with it.
          if ((code === '0' || code === '2') && harness) {
            // What a title means is the harness's business: Claude marks idle with
            // ✳, codex drops the spinner prefix and says "Action Required" when
            // it is blocked on the user.
            const titleState = harness.parseTitleState(payload);
            // Remembered for the OSC 9;4 handler below, which trusts the title
            // over a progress report from any process in the PTY. A title without a mark says nothing: Claude leaves the
            // marks out once the terminal has said that it reads status records, which can be after its first busy title.
            session._titleBusy = titleState === 'busy';
            // The CLI's own title for the session: what it is called until its
            // transcript is indexed (session-cache.js), so the lists follow it.
            if (typeof harness.titleFromTerminal === 'function') {
              const cliTitle = harness.titleFromTerminal(payload);
              if (cliTitle && cliTitle !== session._cliTitle) {
                session._cliTitle = cliTitle;
                if (!getCachedSession(session.realSessionId || currentId)) notifyRendererProjectsChanged();
              }
            }
            const isBusy = titleState === 'busy';
            const isIdle = titleState === 'idle' || titleState === 'attention';
            log.debug(`[OSC 0] session=${currentId} state=${titleState || 'none'} wasBusy=${!!session._cliBusy}`);

            // A blocked session is announced by OSC 9 too, but only when the CLI's
            // notifications are on — which a session started before Axiboard
            // began forcing them is not. The title is the signal that is always
            // there, so it raises attention on its own. Latched, because the title
            // is rewritten on every repaint.
            if (titleState === 'attention') {
              if (!session._titleAttention) {
                session._titleAttention = true;
                log.info(`[OSC 0] session=${currentId} → ATTENTION "${payload}"`);
                emit('terminal-notification', currentId, payload, 'attention');
              }
            } else if (titleState) {
              session._titleAttention = false;
            }

            if (isBusy && markBusy(session)) {
              log.debug(`[OSC 0] session=${currentId} → BUSY`);
              emit('cli-busy-state', currentId, true);
            } else if (isIdle && markIdle(session)) {
              log.debug(`[OSC 0] session=${currentId} → IDLE`);
              emit('cli-busy-state', currentId, false);
            }
          }
        }
        // Parse iTerm2 OSC 9 sequences (terminated by BEL \x07 or ST \x1b\\)
        const osc9Matches = text.matchAll(/\x1b]9;([^\x07\x1b]*)(?:\x07|\x1b\\)/g);
        for (const osc9 of osc9Matches) {
          const payload = osc9[1];
          // OSC 9;4 progress: 4;0; = clear/done, 4;1;N = running at N%, 4;2;N = error, 4;3; = indeterminate
          if (payload.startsWith('4;')) {
            const level = payload.split(';')[1];
            const progressState = progressBusyState({ level, titleBusy: !!session._titleBusy });
            log.debug(`[OSC 9;4] session=${currentId} level=${level} payload="${payload}" state=${progressState || 'none'} titleBusy=${!!session._titleBusy} wasBusy=${!!session._cliBusy}`);
            if (progressState === 'busy' && markBusy(session)) {
              log.debug(`[OSC 9;4] session=${currentId} → BUSY`);
              emit('cli-busy-state', currentId, true);
            } else if (progressState === 'idle' && markIdle(session)) {
              // The end of the progress run. Without acting on this, a busy state
              // raised by 9;4 could only be cleared by a spinner-to-idle title
              // change, which does not come for a slash command — the session sat
              // spinning until Claude's "waiting for your input" notice a full
              // minute later.
              log.debug(`[OSC 9;4] session=${currentId} → IDLE`);
              emit('cli-busy-state', currentId, false);
            }
          } else {
            // Regular notification (attention, permission, etc.). The harness
            // decides what its own wording means — codex says "Approval
            // requested: …" where Claude says "needs your permission…" — so the
            // renderer is handed a kind rather than re-deriving one from text.
            // What a status record has said already (it waits for the user) is not said twice.
            const kind = harness && !session._statusAttention ? harness.classifyNotification(payload) : null;
            log.info(`[OSC 9] session=${currentId} kind=${kind || 'none'} message="${payload}"`);
            // Remembered for get-session-states, until the CLI is busy again.
            if (kind === 'attention') session._needsAttention = true;
            emit('terminal-notification', currentId, payload, kind);
            // The windows take an idle notice for the end of the turn, and so do the squad's messages and the waits.
            if (kind === 'idle' && markIdle(session)) emit('cli-busy-state', currentId, false);
          }
        }
      }

      // Standalone BEL (not part of an OSC sequence)
      if (text.includes('\x07') && !text.includes('\x1b]')) {
        log.info(`[BEL] session=${currentId}`);
      }

      // Track alternate screen mode (only if data contains the marker)
      if (text.includes('\x1b[?')) trackAltScreen(session, text, now => log.info(`[altscreen] session=${currentId} ${now}`));

      // Buffer output (skip resize-triggered redraws for plain terminals)
      if (!session._suppressBuffer) {
        session.outputBuffer.push(data);
        session.outputBufferSize += data.length;
        while (session.outputBufferSize > MAX_BUFFER_SIZE && session.outputBuffer.length > 1) {
          session.outputBufferSize -= (session.outputBuffer.shift() as string).length;
        }
      }

      emit('terminal-data', currentId, data);
      terminalFanout.feed(session, data);
    });

    ptyProcess.onExit((exit: ExitInfo) => {
      sessionEnded({ sessionId, session, exit, deps: get.exit(), log: get.data().log, isAnothers: id => isAnothersId(id, session) });
    });
  }

  /**
   * Does another live session have this id, as its key or as its real one? A
   * session can be opened again under the id that a /branch of it left, or after
   * the last window closed, while its first process is still there.
   */
  function isAnothersId(id: string, session: WiredSession): boolean {
    for (const [key, other] of get.sessions()) {
      if (other !== session && !other.exited && (key === id || other.realSessionId === id)) return true;
    }
    return false;
  }

  return { wireSessionPty, isAnothersId };
}
