// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The state of the one session with codebase-memory-mcp (cbm-client.ts): its process, what waits on it,
// what keeps it from starting again, and how it ends.

import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import type { Readable, Writable } from 'node:stream';
import { keysOf } from '../common/unknown-values';
import { createLiveness } from './cbm-liveness';
import { CbmError } from './cbm-client-protocol';

/** What locate() finds: the binary to run, or null when there is none. */
export interface FoundBinary {
  path: string;
  version: string;
  ok: boolean;
  source?: string;
}

/** The process spawnImpl gives: a ChildProcess, or the tests' fake. */
export interface CbmProcess {
  stdin: Writable;
  stdout: Readable;
  stderr?: Readable | null;
  stopping?: boolean;
  on(event: 'error', listener: (err: Error) => void): unknown;
  on(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
  kill(signal?: NodeJS.Signals): unknown;
}

type SpawnImpl = (
  command: string,
  args: string[],
  options: {
    cwd: string | undefined;
    env: NodeJS.ProcessEnv;
    stdio: ['pipe', 'pipe', 'pipe'];
  },
) => CbmProcess;

interface Logger {
  warn?: (...args: unknown[]) => void;
}

export interface CbmClientOptions {
  locate: (options?: { fresh: boolean }) => FoundBinary | null;
  env?: () => NodeJS.ProcessEnv;
  cwd?: string | (() => string | undefined);
  spawnImpl?: SpawnImpl;
  log?: Logger;
  clientInfo?: { name: string; version: string };
  callTimeoutMs?: number;
  startTimeoutMs?: number;
  hungAfterMs?: number;
  now?: () => number;
  locateTtlMs?: number;
}

type Settings = Required<Omit<CbmClientOptions, 'cwd'>> & Pick<CbmClientOptions, 'cwd'>;

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: unknown) => void;
  timer: NodeJS.Timeout;
}

interface BinaryInfo {
  path: string;
  version: string;
  source: string | undefined;
}

export interface Session {
  settings: Settings;
  events: EventEmitter;
  child: CbmProcess | null;
  starting: Promise<CbmProcess> | null;
  binary: BinaryInfo | null;
  serverInfo: Record<string, unknown> | null;
  nextId: number;
  lastError: string | null;
  crashes: number[];
  halted: boolean;
  located: { at: number; found: FoundBinary | null } | null;
  /** tool → Set of argument names, from tools/list */
  schemas: Map<string, Set<string>>;
  pending: Map<number, Pending>;
  liveness: ReturnType<typeof createLiveness>;
}

const CALL_TIMEOUT_MS = 60_000;
const START_TIMEOUT_MS = 20_000;
// A session that owes an answer and has said nothing at all for this long is hung (cbm-liveness.ts).
const HUNG_AFTER_MS = 5 * 60_000;
const STOP_GRACE_MS = 2000;
// Crashes in this window that stop the automatic restarts until reset().
const CRASH_WINDOW_MS = 60_000;
const CRASH_LIMIT = 3;
// locate() runs the binary's --version synchronously: its answer stands this long.
const LOCATE_TTL_MS = 15_000;

/** Node's spawn, looked up when a process starts. */
const spawnNode: SpawnImpl = (command, args, options) => childProcess.spawn(command, args, options);

/** The options with their defaults; an option given as undefined takes its default too. */
function settingsOf(options: CbmClientOptions): Settings {
  const given: CbmClientOptions = { ...options };
  for (const key of keysOf(given).filter((name) => given[name] === undefined)) Reflect.deleteProperty(given, key);
  return {
    env: () => process.env,
    spawnImpl: spawnNode,
    log: console,
    clientInfo: { name: 'axiboard', version: '0' },
    callTimeoutMs: CALL_TIMEOUT_MS,
    startTimeoutMs: START_TIMEOUT_MS,
    hungAfterMs: HUNG_AFTER_MS,
    now: () => Date.now(),
    locateTtlMs: LOCATE_TTL_MS,
    ...given,
  };
}

export function createSession(options: CbmClientOptions): Session {
  const settings = settingsOf(options);
  const { now, hungAfterMs, callTimeoutMs } = settings;
  return {
    settings,
    events: new EventEmitter(),
    child: null,
    starting: null,
    binary: null,
    serverInfo: null,
    nextId: 1,
    lastError: null,
    crashes: [],
    halted: false,
    located: null,
    schemas: new Map<string, Set<string>>(),
    pending: new Map<number, Pending>(),
    // The app asks after a job about once a second, and each ask can wait a call's time limit.
    liveness: createLiveness({ now, hungAfterMs, jobGraceMs: 2 * callTimeoutMs }),
  };
}

/** The binary, found again at most every locateTtlMs (reset() and a start look again). */
export function findBinaryOf(session: Session, { fresh = false }: { fresh?: boolean } = {}): FoundBinary | null {
  const { locate, now, locateTtlMs } = session.settings;
  if (!fresh && session.located && now() - session.located.at < locateTtlMs) return session.located.found;
  const found = locate({ fresh });
  session.located = { at: now(), found };
  return found;
}

export function crashed(session: Session): void {
  const at = session.settings.now();
  session.crashes = session.crashes.filter((t) => at - t < CRASH_WINDOW_MS).concat(at);
  if (session.crashes.length >= CRASH_LIMIT) session.halted = true;
}

export function failPending(session: Session, err: unknown): void {
  for (const { reject, timer } of session.pending.values()) {
    clearTimeout(timer);
    reject(err);
  }
  session.pending.clear();
}

export function stopProcess(session: Session, proc: CbmProcess | null): void {
  if (!proc) return;
  proc.stopping = true;
  if (session.child === proc) session.child = null;
  try {
    proc.stdin.end();
  } catch {
    // It is gone already.
  }
  const timer = setTimeout(() => {
    try {
      proc.kill('SIGKILL');
    } catch {
      // It is gone already.
    }
  }, STOP_GRACE_MS);
  (timer as Partial<NodeJS.Timeout>).unref?.();
  proc.on('exit', () => clearTimeout(timer));
  try {
    proc.kill('SIGTERM');
  } catch {
    // It is gone already.
  }
}

/** The session ends and the calls waiting on it are told at once (they would only wait for their time-out); the next call starts a new one. */
export function endSession(session: Session, proc: CbmProcess | null, err: CbmError): void {
  failPending(session, err);
  stopProcess(session, proc);
  session.serverInfo = null;
  session.events.emit('change');
}

/** A session that has said nothing for minutes while it owed an answer is ended. */
export function endHung(session: Session, proc: CbmProcess): void {
  const lastError = 'codebase-memory-mcp stopped answering';
  session.lastError = lastError;
  session.settings.log.warn?.(`[cbm] ${lastError}`);
  endSession(session, proc, new CbmError(lastError, 'cbm-exited'));
}

/** What the app shows of the session. */
export function statusOf(session: Session) {
  const { child, serverInfo, binary, lastError, halted } = session;
  return {
    running: !!(child && serverInfo),
    binary: binary ? { ...binary } : null,
    server: serverInfo ? { ...serverInfo } : null,
    error: lastError,
    halted,
  };
}
