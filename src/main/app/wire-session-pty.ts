// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's PTY says, followed: busy/idle and notifications from its
// OSC output, the replay buffer, the windows and phones, and its exit; and
// whether an id is another live session's. Moved from main.js unchanged.
// main.js's state is read through `get` when they run: `data` on each chunk,
// `exit` when the PTY ends, `sessions` when an id is checked.

import { wasIntentionalExit } from '../../common/session-exit';
import { unfinishedEscape } from '../cli-state';
import { REPAINT } from '../hc-pty';
import { readSignals, type SignalDeps, type SignalHarness, type SignalSession } from './session-signals';
import { launchEngineOf, sessionLaunches } from './session-launches';
import { watchStartup, type StartupWatch } from './startup-watch';
import { attempt } from './steps';
import { present } from '../../common/present';

/** The mouse modes a program has on ('' for none): which events it hears, and how they are written. */
interface MouseModes {
  tracking: string;
  encoding: string;
}

interface WiredSession extends SignalSession {
  realSessionId?: string;
  pty: {
    onData(listener: (data: string) => void): void;
    onExit(listener: (exit: ExitInfo) => void): void;
    /** Only herdr-core's PTY has it. */
    relabel?: unknown;
    cols?: number;
    rows?: number;
  };
  exited?: boolean;
  activity?: { feedData(data: string): boolean | null } | null;
  /** The escape sequence the last chunk ended in the middle of. */
  _escapeCarry?: string;
  altScreen?: boolean;
  mouse?: MouseModes;
  _suppressBuffer?: boolean;
  outputBuffer: string[];
  outputBufferSize: number;
  /** The start of what its terminal was written is no longer kept. */
  replayCut?: boolean;
  mcpServer?: unknown;
  stopRequested?: boolean;
  projectId?: string | null;
  _startup?: StartupWatch;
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
    onData: (listener) => pty.onData(guarded(logOf, 'reading its output', listener)),
    onExit: (listener) => pty.onExit(guarded(logOf, 'ending its session', listener)),
  };
}

const ALT_SCREEN_MARKS = [
  ['\x1b[?1049h', true],
  ['\x1b[?47h', true],
  ['\x1b[?1049l', false],
  ['\x1b[?47l', false],
] as const;

/** Whether the alternate screen is on, from the last of the marks in some output. */
function trackAltScreen(session: WiredSession, text: string, say: (now: 'ON' | 'OFF') => void): void {
  let last = -1;
  for (const [mark, on] of ALT_SCREEN_MARKS) {
    const at = text.lastIndexOf(mark);
    if (at <= last) continue;
    last = at;
    session.altScreen = on;
  }
  if (last !== -1) say(session.altScreen ? 'ON' : 'OFF');
}

const MOUSE_TRACKING = new Set(['9', '1000', '1002', '1003']);
const MOUSE_ENCODINGS = new Set(['1006', '1016']);

/**
 * The mouse modes, from the marks in some output, as xterm reads them: the last
 * one set counts, and turning any off turns its kind off. A program sets them
 * once, and the replay buffer soon loses that: a phone's replay sets them again
 * (terminal-fanout.ts).
 */
function trackMouse(session: WiredSession, text: string): void {
  // eslint-disable-next-line no-control-regex -- the marks start with ESC
  for (const [, modes = '', end] of text.matchAll(/\x1b\[\?([\d;]+)([hl])/g)) {
    for (const mode of modes.split(';')) {
      const now = end === 'h' ? mode : '';
      if (MOUSE_TRACKING.has(mode)) session.mouse = { encoding: '', ...session.mouse, tracking: now };
      else if (MOUSE_ENCODINGS.has(mode)) session.mouse = { tracking: '', ...session.mouse, encoding: now };
    }
  }
}

/** The modes a replay needs: the alternate screen and the mouse. */
function trackModes(session: WiredSession, text: string, say: (now: 'ON' | 'OFF') => void): void {
  trackAltScreen(session, text, say);
  trackMouse(session, text);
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

/**
 * A session that is over for good, which the user ended or that ended by itself, or whose process the quit ended, has
 * no row to start it again (the window drops it, and the app starts with none): its launch, with its first prompt,
 * goes, unless another live session has its id now. One that died, or that herdr-core may still run (`lost`), keeps it,
 * and so does that of a session of herdr-core when the process the quit ended was one that ran inside the app (the
 * launch tells it apart, session-launches.ts, endedWithApp).
 */
function letGoOfLaunch({ sessionId, session, exit: { exitCode, signal, lost }, deps, isAnothers }: Ended, realId: string, stopRequested: boolean): void {
  if (lost) return;
  const quitting = deps.appIsQuitting;
  if (!quitting && !wasIntentionalExit({ exitCode, signal, userStopped: stopRequested })) return;
  for (const id of [realId, sessionId]) {
    if (isAnothers(id)) continue;
    if (quitting) sessionLaunches.endedWithApp(id, launchEngineOf(session.pty));
    else sessionLaunches.forget(id);
  }
}

/** What follows the end of a session's PTY: its tools and IDE server, the window told, and the session forgotten. */
function sessionEnded(ended: Ended): void {
  const { sessionId, session, exit, deps, log, isAnothers } = ended;
  const { appIsQuitting, activeSessions, knowledge } = deps;
  const { exitCode, signal, lost } = exit;
  // One step of what follows a session's end: one that fails is logged with the session's id (steps.ts), and the steps after it still run.
  const step = (what: string, run: () => void): void => attempt(log, 'session', `${what} for ${sessionId}`, run);
  session.exited = true;
  // A `lost` one may still be running in herdr-core, and need them (hc-engine.js).
  step('ending its tools', () => {
    if (!lost) deps.endSessionTools(session);
  });
  // Clean up MCP server. A `lost` one may still run: the bridge keeps its server.
  step('closing its IDE server', () => {
    if (lost) deps.detachMcpServer(session.mcpServer);
    else deps.closeMcpServer(session.mcpServer);
  });
  session.mcpServer = null;

  const realId = session.realSessionId || sessionId;
  // The renderer needs to tell "the user ended this" from "this died" to
  // decide whether to tear the terminal down or leave it up with a banner.
  // A signal kill reports exitCode 0, so pass the signal and the
  // stop-session flag along rather than making it guess from the code.
  const stopRequested = !!session.stopRequested;
  const sendExit = (id: string) => {
    if (!isAnothers(id)) step('telling the window', () => deps.emit('process-exited', id, exitCode, signal, stopRequested));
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
  letGoOfLaunch(ended, realId, stopRequested);
  // What the session wrote in the project folder (plans, notes) gets into its graph.
  const { projectId } = session;
  if (!appIsQuitting && projectId) step('its project graph', () => knowledge.sessionEnded(projectId));
}

export interface WireDataDeps extends SignalDeps {
  sendTerminalBusy(session: WiredSession, sessionId: string, busy: boolean): void;
  log: Log;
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

/** A session whose PTY is followed. */
interface Followed {
  sessionId: string;
  session: WiredSession;
  harness: SignalHarness | null;
}

/**
 * Does another live session have this id, as its key or as its real one? A
 * session can be opened again under the id that a /branch of it left, or after
 * the last window closed, while its first process is still there.
 */
function hasOtherOwner(get: WireSessionPtyDeps, id: string, session: WiredSession): boolean {
  for (const [key, other] of get.sessions()) {
    if (other !== session && !other.exited && (key === id || other.realSessionId === id)) return true;
  }
  return false;
}

/** Prompt marks for a plain terminal. Cheap on every chunk: the parse returns at once unless the chunk has an OSC 133. */
function followPrompt(session: WiredSession, id: string, text: string, deps: WireDataDeps): void {
  if (!session.activity) return;
  const busy = session.activity.feedData(text);
  if (busy !== null) deps.sendTerminalBusy(session, id, busy);
}

/** The bell, and the alternate screen and mouse modes, noted from some output. */
function noteMarks(session: WiredSession, id: string, text: string, log: Log): void {
  // Standalone BEL (not part of an OSC sequence)
  if (text.includes('\x07') && !text.includes('\x1b]')) {
    log.info(`[BEL] session=${id}`);
  }

  // Track alternate screen and mouse modes (only if data contains the marker)
  if (text.includes('\x1b[?')) trackModes(session, text, (now) => log.info(`[altscreen] session=${id} ${now}`));
}

/** Buffer output (skip resize-triggered redraws for plain terminals). */
function keepForReplay(session: WiredSession, data: string, maxSize: number): void {
  // A screen painted again (hc-pty.ts) takes the place of all that was kept, and is kept even while a resize holds back.
  if (data === REPAINT) {
    session.outputBuffer = [];
    session.outputBufferSize = 0;
    session.replayCut = false;
    session._suppressBuffer = false;
  }
  if (session._suppressBuffer) return;
  session.outputBuffer.push(data);
  session.outputBufferSize += data.length;
  while (session.outputBufferSize > maxSize && session.outputBuffer.length > 1) {
    session.outputBufferSize -= present(session.outputBuffer.shift(), 'buffered chunk').length;
    // A replay of it no longer draws the whole screen (app/screenless-prompt.ts).
    session.replayCut = true;
  }
}

/** One chunk of a session's output. */
function readChunk(get: WireSessionPtyDeps, { sessionId, session, harness }: Followed, data: string): void {
  const deps = get.data();
  const { log, MAX_BUFFER_SIZE, terminalFanout } = deps;
  const currentId = session.realSessionId || sessionId;
  // What an old process writes until its end, and the end itself (below), are
  // not those of the session that has its id now.
  if (hasOtherOwner(get, currentId, session)) return;

  // What is said once (a title, the end of a run) may be cut by the end of a chunk: its start is read again with the
  // rest, only here, never sent twice to the terminal.
  const text = (session._escapeCarry ?? '') + data;
  session._escapeCarry = unfinishedEscape(text);

  followPrompt(session, currentId, text, deps);
  // Its title, its progress, its notices and its status records.
  readSignals({ id: currentId, session, harness, deps }, text);
  watchStartup(currentId, session, deps);
  noteMarks(session, currentId, text, log);
  keepForReplay(session, data, MAX_BUFFER_SIZE);

  deps.emit('terminal-data', currentId, data);
  terminalFanout.feed(session, data);
}

export function createWireSessionPty(get: WireSessionPtyDeps) {
  /**
   * Follow a session's PTY: busy/idle and notifications from its OSC output,
   * the replay buffer, the window, and its exit. For a session started here and
   * for one herdr-core kept running while Axiboard was closed alike.
   */
  function wireSessionPty(sessionId: string, session: WiredSession, harness: SignalHarness | null): void {
    const ptyProcess = guardListeners(session.pty, () => get.data().log);
    ptyProcess.onData((data: string) => readChunk(get, { sessionId, session, harness }, data));
    // A CLI that writes nothing at all has not started either.
    if (session._startup) watchStartup(sessionId, session, get.data());

    ptyProcess.onExit((exit: ExitInfo) => {
      sessionEnded({ sessionId, session, exit, deps: get.exit(), log: get.data().log, isAnothers: (id) => hasOtherOwner(get, id, session) });
    });
  }

  const isAnothersId = (id: string, session: WiredSession): boolean => hasOtherOwner(get, id, session);

  return { wireSessionPty, isAnothersId };
}
