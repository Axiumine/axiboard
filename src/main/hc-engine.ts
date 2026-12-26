// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Terminals that outlive Axiboard: herdr-core (`hc`) owns the PTYs, and
// Axiboard is one of their viewers. Quitting Axiboard detaches; the
// programs keep running, and the next start finds them by their labels and
// attaches again. See https://github.com/herdrdev/herdr-core (schema/README.md)
// for the protocol: `herdr-core connect` speaks JSON-RPC 2.0 over stdio, then,
// after `hello {framed: true}`, frames of [channel u32 LE][kind u8][len u32 LE].
//
// HcPty has the shape of node-pty's IPty (onData, onExit, write, resize, kill,
// pid, process), so main.js treats both engines alike.

import crypto from 'crypto';
import path from 'path';
import { EventEmitter } from 'events';
import { StringDecoder } from 'string_decoder';
import { answerError, unreadableAnswer } from './hc-answers';
import { narrowed } from '../common/narrow';
import { fieldsOf, isRecord, messageOf } from '../common/unknown-values';
import type { ExitInfoIn, HcMessage } from './hc-answers';
import { HcLink, attachAgain, openCore } from './hc-link';
import { RUN_LABEL, startTerminal } from './hc-start';
import type { Dialing, HcTiming } from './hc-link';

// session-mcp-config is typed by another worker: only what this file uses of it.
const { tokensIn, withoutSecrets } = require('./session-mcp-config') as {
  tokensIn: (env: Record<string, unknown> | null | undefined) => string[];
  withoutSecrets: (text: unknown, tokens?: Iterable<string>) => string;
};

export const KIND = { DATA: 0, CREDIT: 1, CLOSE: 2, RESIZE: 3, FOCUS: 4, FACTS: 5, AUTOMATIC_INPUT: 6 };
const GENERATION = 1;
// Finding hc is in app/hc-adopt; main.js reaches it through here.
export { locateHc } from './app/hc-adopt';
export const APP_LABEL = 'axiboard';

/** An error of hc, or of the connection to it. */
export type HcError = Error & { kind?: string; data?: unknown; sent?: boolean };

/** The end of a terminal, as node-pty's onExit reports it. */
export interface ExitInfo {
  exitCode: number;
  signal?: string;
  lost?: boolean;
}

/** One frame of a stream. */
export interface Frame {
  channel: number;
  kind: number;
  payload: Buffer;
}

/** A terminal, as hc lists it. */
export interface TerminalRecord {
  address: string;
  pid?: number;
  cols?: number;
  rows?: number;
  labels?: Record<string, string>;
  foreground?: { name?: string };
  state?: string;
  reason?: string;
}

interface AttachResult {
  channel: number;
  terminal?: { pid?: number; foreground?: { name?: string } };
}

interface HelloResult {
  generation?: unknown;
  core?: { version?: string };
}

interface ListResult {
  terminals?: TerminalRecord[];
}

interface SubscribeResult {
  channel?: number | null;
  terminals?: TerminalRecord[];
}

/** The core's stdin, or what a test uses instead. */
export interface WireInput {
  write(chunk: Buffer | string): unknown;
  end(): unknown;
}

/** The core's stdout, or what a test uses instead. */
export interface WireOutput {
  on(event: 'data', listener: (chunk: Buffer) => void): unknown;
  on(event: 'end' | 'close', listener: () => void): unknown;
}

/** One connection, as createWire returns it. */
export interface Wire {
  ev: EventEmitter;
  readonly closed: boolean;
  call<T = unknown>(method: string, params?: object): Promise<T>;
  hello(): Promise<HelloResult>;
  listen(channel: number, fn: (frame: Frame) => void): void;
  unlisten(channel: number): void;
  data(channel: number, bytes: Buffer): void;
  credit(channel: number, n: number): void;
  resize(channel: number, cols: number, rows: number): void;
  closeChannel(channel: number): void;
  end(): void;
}

/** Where the engine logs to (console by default). */
export interface HcLog {
  warn?: (...args: unknown[]) => void;
  error?: (...args: unknown[]) => void;
  info?: (...args: unknown[]) => void;
}

/** What opens the core: its stdio pair (a child process by default; tests pass a fake core). */
export interface HcConnection {
  input: WireInput;
  output: WireOutput;
  stderr?: { setEncoding(encoding: 'utf8'): unknown; on(event: 'data', listener: (chunk: string) => void): unknown; on(event: 'end', listener: () => void): unknown };
  kill?: () => unknown;
}

/**
 * Axiboard's own hc session (core, terminals and state), apart from the
 * user's. A test or dev instance with its own data dir gets its own too, so it
 * never finds the real app's terminals.
 */
export function hcSessionName(dataDir?: string | null): string {
  if (!dataDir) return APP_LABEL;
  return `${APP_LABEL}-${crypto.createHash('sha1').update(path.resolve(dataDir)).digest('hex').slice(0, 8)}`;
}

// --- The wire: `herdr-core connect` over stdio ---

export function frameBytes(channel: number, kind: number, payload: Buffer = Buffer.alloc(0)): Buffer {
  const head = Buffer.alloc(9);
  head.writeUInt32LE(channel, 0);
  head.writeUInt8(kind, 4);
  head.writeUInt32LE(payload.length, 5);
  return Buffer.concat([head, payload]);
}

/** The object that a message is, or null when it cannot be parsed or is something else. */
function parseMessage(text: string): Record<string, unknown> | null {
  try {
    const msg: unknown = JSON.parse(text);
    return isRecord(msg) ? msg : null;
  } catch {
    return null;
  }
}

/**
 * What comes after `"name":` in a message that cannot be parsed, or ''. Only a
 * name of the message itself counts, not one in a text, an object or a list in it.
 */
function afterName(text: string, name: string): string {
  let depth = 0;
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === '{' || text[at] === '[') depth += 1;
    else if (text[at] === '}' || text[at] === ']') depth -= 1;
    else if (text[at] === '"') {
      const start = at + 1;
      for (at = start; at < text.length && text[at] !== '"'; at += 1) if (text[at] === '\\') at += 1;
      const value = depth === 1 && text.slice(start, at) === name && /^"\s*:\s*(\S.*)/.exec(text.slice(at, at + 100));
      if (value) return value[1];
    }
  }
  return '';
}

/** The id in a message that cannot be parsed, or undefined. It must be complete: a part of it is another call's. */
function readId(text: string): number | undefined {
  const id = /^\d+(?=\s*[,}])/.exec(afterName(text, 'id'));
  return id ? Number(id[0]) : undefined;
}

/**
 * One connection. `input`/`output` are the core's stdin/stdout (a child
 * process by default; tests pass streams). `readError` returns an error safe to show. Emits 'notification' and 'close'.
 */
export function createWire({ input, output, onClose = () => {}, readError = error => answerError(error, withoutSecrets) }: {
  input: WireInput;
  output: WireOutput;
  onClose?: (reason: string) => void;
  readError?: (error: unknown) => HcError;
}): Wire {
  const ev = new EventEmitter();
  const pending = new Map<number, { resolve(value: unknown): void; reject: (reason: unknown) => void }>();
  const listeners = new Map<number, (frame: Frame) => void>();
  const backlog = new Map<number, Frame[]>();
  // How many answers did not say whose they were, and the calls that waited when they came.
  let ownerless = 0;
  const maybeOwners = new Map<number, { reject: (reason: unknown) => void }>();
  let nextId = 1;
  let framed = false;
  let closed = false;
  let buf: Buffer = Buffer.alloc(0);

  /** Take a call that is over off the list. */
  function take(id: number) {
    const call = pending.get(id);
    pending.delete(id);
    maybeOwners.delete(id);
    return call;
  }

  /** Once only as many calls are left as there are answers without an owner, they are theirs. */
  function settleOwners() {
    if (maybeOwners.size > ownerless) return;
    ownerless = 0;
    for (const [id, call] of [...maybeOwners]) { take(id); call.reject(unreadableAnswer()); }
  }

  /** Whatever a message holds, its own call ends, and nothing else does. */
  function receive(text: string): void {
    const msg = parseMessage(text);
    // The reply to hello {framed: true} is the last plain line.
    if (fieldsOf(msg?.result).framed) framed = true;
    const id = msg ? msg.id : readId(text);
    const call = typeof id === 'number' ? take(id) : undefined;
    if (call) {
      if (!msg) call.reject(unreadableAnswer());
      else if (msg.error) call.reject(readError(msg.error));
      else call.resolve(msg.result);
      settleOwners();
    } else if (msg) {
      if (msg.method) ev.emit('notification', msg);
    } else if (id === undefined && !afterName(text, 'method')) {
      ownerless += 1;
      for (const [waiting, call] of pending) maybeOwners.set(waiting, call);
      settleOwners();
    }
  }

  output.on('data', (chunk) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    for (;;) {
      if (!framed) {
        const nl = buf.indexOf(0x0a);
        if (nl < 0) return;
        const line = buf.subarray(0, nl).toString('utf8').trim();
        buf = buf.subarray(nl + 1);
        if (line.startsWith('{')) receive(line); // any other line is not a message
        continue;
      }
      if (buf.length < 9) return;
      const channel = buf.readUInt32LE(0);
      const kind = buf.readUInt8(4);
      const len = buf.readUInt32LE(5);
      if (buf.length < 9 + len) return;
      const payload = Buffer.from(buf.subarray(9, 9 + len));
      buf = buf.subarray(9 + len);
      if (channel === 0 && kind === KIND.DATA) {
        try { receive(payload.toString('utf8')); } catch {}
        continue;
      }
      // A stream's first frames come in the same read as the attach reply,
      // before anyone listens: keep them until a listener takes the channel.
      const frame: Frame = { channel, kind, payload };
      const listener = listeners.get(channel);
      if (listener) listener(frame);
      else backlog.set(channel, [...backlog.get(channel) ?? [], frame]);
    }
  });

  const finish = (reason: string) => {
    if (closed) return;
    closed = true;
    // These were sent: the core may have done what they ask.
    for (const { reject } of pending.values()) reject(Object.assign(new Error('hc connection closed'), { kind: 'disconnected', sent: true }));
    pending.clear();
    maybeOwners.clear();
    onClose(reason);
    ev.emit('close', reason);
  };
  output.on('end', () => finish('end'));
  output.on('close', () => finish('close'));

  function send(channel: number, kind: number, payload?: Buffer): void {
    if (closed) return;
    try { input.write(frameBytes(channel, kind, payload)); } catch {}
  }

  return {
    ev,
    get closed() { return closed; },
    call<T = unknown>(method: string, params: object = {}): Promise<T> {
      if (closed) return Promise.reject(Object.assign(new Error('hc connection closed'), { kind: 'disconnected' }));
      const id = nextId++;
      const text = JSON.stringify({ jsonrpc: '2.0', id, method, params });
      return new Promise<T>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        try {
          if (framed) input.write(frameBytes(0, KIND.DATA, Buffer.from(text, 'utf8')));
          else input.write(text + '\n');
        } catch (err) {
          take(id);
          reject(err);
        }
      });
    },
    hello(): Promise<HelloResult> { return this.call<HelloResult>('hello', { framed: true, generation: GENERATION }); },
    /** Take a stream's frames; the ones that came before this call are delivered first. */
    listen(channel: number, fn: (frame: Frame) => void): void {
      listeners.set(channel, fn);
      const early = backlog.get(channel) || [];
      backlog.delete(channel);
      for (const frame of early) fn(frame);
    },
    unlisten(channel: number): void { listeners.delete(channel); backlog.delete(channel); },
    data(channel: number, bytes: Buffer): void { send(channel, KIND.DATA, bytes); },
    credit(channel: number, n: number): void { const b = Buffer.alloc(4); b.writeUInt32LE(n, 0); send(channel, KIND.CREDIT, b); },
    resize(channel: number, cols: number, rows: number): void { const b = Buffer.alloc(4); b.writeUInt16LE(cols, 0); b.writeUInt16LE(rows, 2); send(channel, KIND.RESIZE, b); },
    closeChannel(channel: number): void { send(channel, KIND.CLOSE); },
    end(): void { try { input.end(); } catch {} finish('ended'); },
  };
}

// --- A terminal in hc, shaped like node-pty's IPty ---

/** How much typed text a terminal keeps while it is not attached; the rest is dropped. */
const QUEUE_LIMIT = 256 * 1024;

/** Call each listener on its own: one that throws is logged, and the ones after it still run. */
function callAll<T>(listeners: Iterable<(arg: T) => void, unknown, unknown>, arg: T, log: HcLog, what: string): void {
  for (const listener of [...listeners]) {
    try {
      listener(arg);
    } catch (err) {
      log.error?.(`[hc] a ${what} listener failed`, err);
    }
  }
}

export class HcPty {
  _engine: HcEngine;
  cols: number;
  rows: number;
  address: string | null;
  pid: number | null;
  labels: Record<string, string>;
  channel: number | null;
  _foreground: string;
  _dataListeners: Set<(text: string) => void>;
  _early: string[];
  _exitListeners: Set<(info: ExitInfo) => void>;
  _queue: string[];
  _held: number;
  _log: HcLog;
  _exitInfo: ExitInfo | null;
  _decoder: StringDecoder;
  _exited: boolean;
  _detached: boolean;
  _wasAttached: boolean;
  _killWhenStarted: boolean;

  constructor(engine: HcEngine, { cols = 120, rows = 30, address = null, pid = null, labels = {}, log = console }: {
    cols?: number;
    rows?: number;
    address?: string | null;
    pid?: number | null;
    labels?: Record<string, string>;
    log?: HcLog;
  } = {}) {
    this._engine = engine;
    this._log = log;
    this.cols = cols;
    this.rows = rows;
    this.address = address;
    this.pid = pid;
    this.labels = { ...labels };
    this.channel = null;
    this._foreground = '';
    this._dataListeners = new Set();
    // Output before anyone listens (the first paint of an adopted terminal) waits here.
    this._early = [];
    this._exitListeners = new Set();
    this._queue = [];
    this._held = 0;
    this._exitInfo = null;
    this._decoder = new StringDecoder('utf8');
    this._exited = false;
    this._detached = false;
    this._wasAttached = false;
    this._killWhenStarted = false;
  }

  /** The foreground process's name, as node-pty's `process`. */
  get process(): string { return this._foreground; }

  onData(fn: (text: string) => void): { dispose: () => boolean } {
    this._dataListeners.add(fn);
    const early = this._early;
    this._early = [];
    for (const text of early) callAll([fn], text, this._log, 'data');
    return { dispose: () => this._dataListeners.delete(fn) };
  }

  _emitData(text: string): void {
    if (!this._dataListeners.size) { this._early.push(text); return; }
    callAll(this._dataListeners, text, this._log, 'data');
  }

  /** A terminal that is over already says so at once: an end that came before anyone listened (a pick-up that was still being attached) is not lost. */
  onExit(fn: (info: ExitInfo) => void): { dispose: () => boolean } {
    if (this._exitInfo) callAll([fn], this._exitInfo, this._log, 'exit');
    else this._exitListeners.add(fn);
    return { dispose: () => this._exitListeners.delete(fn) };
  }

  write(data: unknown): void {
    if (this._exited || this._detached) return;
    if (this.channel === null) { this._hold(String(data)); return; }
    this._engine._wire().data(this.channel, Buffer.from(String(data), 'utf8'));
  }

  /** Keep what is typed before the terminal is attached, up to a limit: one that never is must not grow without end. */
  _hold(text: string): void {
    if (this._held + text.length > QUEUE_LIMIT) {
      this._log.warn?.('[hc] typed text dropped: its terminal is not attached');
      return;
    }
    this._held += text.length;
    this._queue.push(text);
  }

  resize(cols: number, rows: number): void {
    if (!cols || !rows) return;
    this.cols = cols;
    this.rows = rows;
    if (this.channel !== null && !this._exited) this._engine._wire().resize(this.channel, cols, rows);
  }

  /** End the program (hc hangs up, then escalates). Resolves once hc has the request. */
  kill(): Promise<unknown> {
    if (this._exited) return Promise.resolve();
    if (!this.address) { this._killWhenStarted = true; return Promise.resolve(); }
    return this._engine._call('terminal.kill', { terminal: this.address }).catch(() => {});
  }

  /** Stop viewing; the program keeps running in hc. */
  detach(): void {
    if (this._detached || this._exited) return;
    this._detached = true;
    if (this.channel !== null) {
      const wire = this._engine._wire();
      wire.closeChannel(this.channel);
      wire.unlisten(this.channel);
    }
    this._engine._forget(this);
  }

  /** Keep labels in step with the session (e.g. its id once known). `key: ''` removes one. */
  relabel(labels: Record<string, unknown>): void {
    for (const [k, v] of Object.entries(labels)) {
      if (v === '' || v === null || v === undefined) delete this.labels[k];
      else this.labels[k] = String(v);
    }
    if (!this.address || this._exited) return;
    const sent = Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, v === null || v === undefined ? '' : String(v)]));
    this._engine._call('terminal.label', { terminal: this.address, labels: sent }).catch(() => {});
  }

  /** `resumed`: by a reconnection, after a drop. It is part of it, so it cannot wait for it to end. */
  async _attach({ history = 0, resumed = false }: { history?: number; resumed?: boolean } = {}): Promise<void> {
    const result = await this._engine._call<AttachResult>('terminal.attach', {
      terminal: this.address, cols: this.cols, rows: this.rows, history, resumed,
    }, { wait: !resumed });
    // A terminal that ended while it was being attached has no use for its channel.
    if (this._detached || this._exited) { this._engine._wire().closeChannel(result.channel); return; }
    this._wasAttached = true;
    this.channel = result.channel;
    if (result.terminal?.pid) this.pid = result.terminal.pid;
    if (result.terminal?.foreground?.name) this._foreground = result.terminal.foreground.name;
    this._engine._wire().listen(this.channel, (frame: Frame) => this._onFrame(frame));
    const queued = this._queue;
    this._queue = [];
    this._held = 0;
    for (const data of queued) this.write(data);
  }

  _onFrame({ kind, payload }: Frame): void {
    if (kind === KIND.DATA) {
      const text = this._decoder.write(payload);
      // Give the bytes back as consumed: hc stops sending past 256 KiB unacknowledged.
      this._engine._wire().credit(Number(this.channel), payload.length);
      if (text) this._emitData(text);
    } else if (kind === KIND.CLOSE) {
      this._engine._wire().unlisten(Number(this.channel));
      this.channel = null;
      let reason: ExitInfoIn | null = null;
      try { reason = payload.length ? JSON.parse(payload.toString('utf8')) : null; } catch {}
      // An empty CLOSE answers our own detach; anything else means the program is over.
      if (reason && reason.reason) this._finish(reason);
    }
  }

  /**
   * The end, for Axiboard. `lost` when the program may go on in hc, out of
   * reach until the next start: what it uses must stay.
   */
  _finish({ exit_code: exitCode = null, signal = null, lost = false }: ExitInfoIn = {}): void {
    if (this._exited) return;
    this._exited = true;
    this._engine._forget(this);
    const tail = this._decoder.end();
    if (tail) this._emitData(tail);
    // node-pty reports a signal kill as exitCode 0 plus the signal.
    const info: ExitInfo = { exitCode: exitCode ?? 0, signal: signal ?? undefined, ...(lost && { lost }) };
    this._exitInfo = info;
    callAll(this._exitListeners, info, this._log, 'exit');
  }

  _failStart(err: unknown): void {
    const message = `\r\n\x1b[31mAxiboard could not start this terminal in herdr-core: ${messageOf(err)}\x1b[0m\r\n`;
    this._emitData(message);
    // With an address, the program was started. Then it is over only if hc no longer has it.
    const lost = this.address ? fieldsOf(err).kind !== 'not_found' : !!fieldsOf(err).sent;
    this._finish({ exit_code: 1, lost });
  }
}

// --- The engine ---

/** The error of a start whose environment had a token, as it can be shown: only what the app uses of it. */
function startError(err: unknown, clean: (text: string) => string): Error {
  return Object.assign(new Error(clean(messageOf(err))), { kind: fieldsOf(err).kind, sent: fieldsOf(err).sent });
}

/**
 * Is a listed terminal's program known to be over? Only these words are known
 * to mean it. A program with any other state or reason, or none, may be running.
 */
function hasEnded(record?: TerminalRecord | null): boolean {
  return record?.state === 'finished' && (!record.reason || record.reason === 'killed');
}

/** What a diagnostic of the core shows when it may quote a credential. */
const WITHHELD = 'herdr-core diagnostic withheld';

/**
 * Log what the core says on stderr. A diagnostic can arrive in several writes:
 * clean whole lines and discard oversized ones rather than log an incomplete credential.
 */
function readDiagnostics(stderr: NonNullable<HcConnection['stderr']>, trust: { known: boolean }, log: HcLog, clean: (text: unknown) => string): void {
  let pending = '';
  let oversized = false;
  let privateLine = false;
  function finishLine() {
    if (oversized) log.warn?.('[hc] oversized diagnostic omitted');
    else if (pending.trim()) log.warn?.(`[hc] ${privateLine || !trust.known ? WITHHELD : clean(pending).trim()}`);
    pending = '';
    oversized = false;
    privateLine = false;
  }
  stderr.setEncoding('utf8');
  stderr.on('data', (chunk: string) => {
    const lines = chunk.split('\n');
    for (const [i, part] of lines.entries()) {
      if (i) finishLine();
      if (part && !trust.known) privateLine = true;
      if (pending.length + part.length > 65536) oversized = true;
      if (!oversized) pending += part;
    }
  });
  stderr.on('end', finishLine);
}

/** Pass each JSON line the core sends on the event channel to `onEvent`. */
function listenEvents(wire: Wire, channel: number, onEvent: (msg: HcMessage) => void): void {
  const decoder = new StringDecoder('utf8');
  let pendingText = '';
  wire.listen(channel, ({ kind, payload }) => {
    if (kind !== KIND.DATA) return;
    wire.credit(channel, payload.length);
    pendingText += decoder.write(payload);
    let nl: number;
    while ((nl = pendingText.indexOf('\n')) >= 0) {
      const line = pendingText.slice(0, nl).trim();
      pendingText = pendingText.slice(nl + 1);
      if (line) { try { onEvent(JSON.parse(line)); } catch {} }
    }
    const rest = pendingText.trim();
    if (rest.startsWith('{') && rest.endsWith('}')) { try { onEvent(JSON.parse(rest)); pendingText = ''; } catch {} }
  });
}

/** Axiboard's connection to its hc session, as createHcEngine returns it. */
export interface HcEngine {
  readonly version: string | null | undefined;
  /** Would a request made now be sent without waiting for a reconnection? A drop not noticed yet does not show. */
  isConnected: () => boolean;
  /** Start a reconnection when the connection is lost and none runs: a request would, but one that is refused beforehand does not make any. */
  reconnectIfLost: () => void;
  _wire: () => Wire;
  _call: <T = unknown>(method: string, params?: object, options?: { wait?: boolean }) => Promise<T>;
  _forget: (pty: HcPty) => void;
  spawn(file: string, args?: string[] | null, options?: {
    cwd?: string;
    env?: Record<string, string>;
    cols?: number;
    rows?: number;
    labels?: Record<string, unknown>;
    privateToken?: string;
  }): HcPty;
  list(): Promise<TerminalRecord[]>;
  mayBeRunning: () => TerminalRecord[] | null;
  adopt(record: TerminalRecord, options?: { cols?: number; rows?: number; history?: number }): Promise<HcPty>;
  close(): void;
}

/**
 * Start a connection to Axiboard's hc session. `connect` makes the stdio
 * pair (tests pass a fake core). Resolves to the engine, or rejects when hc
 * cannot be reached or speaks another protocol generation.
 */
export async function createHcEngine({ binary, env, log = console, connect, timing, began }: {
  binary?: string;
  env?: NodeJS.ProcessEnv;
  log?: HcLog;
  connect?: () => HcConnection;
  timing?: Partial<HcTiming>;
  began?: (pid: number, labels: Record<string, string>) => void; // hears of each program it starts or picks up
} = {}): Promise<HcEngine> {
  // Every token a terminal was started with: the core may quote it at any time, also once its program has ended.
  const tokens = new Set<string>();
  const clean = (text: unknown) => withoutSecrets(text, tokens);
  // The first inventory determines whether this core kept terminals from an
  // earlier app process. Their credentials cannot be recovered for redaction.
  const launched = new Map<string, string | null>(); // address -> credential hash of a launch by this engine
  function readError(error: unknown, trust: { known: boolean }): HcError {
    if (trust.known) return answerError(error, clean);
    const safe: HcError = new Error(WITHHELD);
    // The engine uses this protocol value to distinguish ended terminals.
    if (fieldsOf(fieldsOf(error).data).kind === 'not_found') safe.kind = 'not_found';
    return safe;
  }
  const live = new Map<string | undefined, HcPty>(); // address -> HcPty
  let info: { version: string | null } | null = null;
  let listed: TerminalRecord[] | null | undefined = null; // what the last terminal.list answered, whatever it is

  let inventory: () => Promise<ListResult>;
  /** A wire on the connection, and what introduces it to the core: hello, then the subscription and the inventory. */
  function dial(conn: HcConnection, dropped: (wire: Wire) => void): Dialing {
    const trust = { known: false };
    if (conn.stderr) readDiagnostics(conn.stderr, trust, log, clean);
    const next: Wire = createWire({ input: conn.input, output: conn.output, readError: error => readError(error, trust), onClose: () => dropped(next) });
    let first = true;
    let sawUnknown = false;
    function observe(records: TerminalRecord[] | undefined): void {
      if (!Array.isArray(records) || !records.every(record => {
        // A terminal this engine started without a token is stored as null.
        return launched.has(record?.address as string) && launched.get(record.address) === (record.labels?.tokenHash ?? null);
      })) sawUnknown = true;
      if (sawUnknown) trust.known = false;
    }
    inventory = async () => {
      const initial = first;
      first = false;
      const result = await next.call<ListResult>('terminal.list', { labels: { app: APP_LABEL } });
      observe(result?.terminals);
      if (initial && !sawUnknown) trust.known = true;
      return result;
    };
    async function introduce(replacing: boolean): Promise<void> {
      const hello = await next.hello();
      if (hello.generation !== GENERATION) {
        const generation = Number.isSafeInteger(hello.generation) ? hello.generation : 'unknown';
        throw new Error(`hc speaks protocol generation ${generation}, Axiboard speaks ${GENERATION}`);
      }
      info = { version: hello.core?.version || null };
      const sub = await next.call<SubscribeResult>('events.subscribe', { labels: { app: APP_LABEL } });
      observe(sub.terminals);
      for (const record of sub.terminals || []) applyRecord(record);
      if (replacing) {
        try { await inventory(); } catch { /* Continue reattaching with private diagnostics. */ }
      }
      if (sub.channel !== null && sub.channel !== undefined) listenEvents(next, sub.channel, onEvent);
    }
    return { wire: next, introduce };
  }

  function applyRecord(record: TerminalRecord): void {
    const pty = live.get(record.address);
    if (!pty) return;
    if (record.foreground?.name) pty._foreground = record.foreground.name;
    if (record.pid) pty.pid = record.pid;
  }

  function onEvent(msg: HcMessage): void {
    if (msg.method !== 'event') return;
    const { type, terminal, data } = msg.params || {};
    const pty = live.get(terminal);
    if (!pty) return;
    if (type === 'foreground') pty._foreground = data?.name || '';
    else if (type === 'finished') pty._finish(data || {});
    else if (type === 'removed') pty._finish({});
  }

  const link: HcLink = new HcLink({
    open: connect || (() => openCore(narrowed(binary, (value): value is string => typeof value === 'string', 'the path of herdr-core'), env, log)),
    dial,
    // A terminal not attached yet is left out: its first attach waits for this to end (one whose first attach was cut is in, hc-start.ts).
    reattach: () => attachAgain([...live.values()].filter(pty => pty._wasAttached), link.wire, log),
    // hc is gone for good: whatever it ran is out of reach.
    lost: () => { for (const pty of [...live.values()]) pty._finish({ lost: true }); },
    log,
    timing,
  });
  await link.connect();

  /** A terminal of this engine from now on. */
  function keep(address: string | undefined, pty: HcPty): void {
    live.set(address, pty);
    if (pty.pid) began?.(pty.pid, pty.labels);
  }

  const engine: HcEngine = {
    get version() { return info?.version; },
    /** Would a request made now be sent without waiting for a reconnection? A drop not noticed yet does not show. */
    isConnected: () => link.isConnected(),
    reconnectIfLost: () => link.wake(),
    _wire: () => link.wire,
    _call: async <T = unknown>(method: string, params?: object, { wait = true }: { wait?: boolean } = {}): Promise<T> => {
      const reconnection = wait ? link.waiting() : null;
      if (reconnection) await reconnection;
      return link.wire.call<T>(method, params);
    },
    _forget: (pty: HcPty) => { if (pty.address && live.get(pty.address) === pty) live.delete(pty.address); },

    /** Start a program in a new hc terminal; returns at once, like node-pty. */
    spawn(file, args, { cwd, env: termEnv = {}, cols = 120, rows = 30, labels = {}, privateToken } = {}) {
      // Each run has a label of its own: a run that is cut is looked for by it (hc-start.ts).
      const allLabels: Record<string, string> = { app: APP_LABEL, ...Object.fromEntries(Object.entries(labels).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => [k, String(v)])), [RUN_LABEL]: crypto.randomUUID() };
      const pty = new HcPty(engine, { cols, rows, labels: allLabels, log });
      const ownTokens = tokensIn(termEnv);
      if (privateToken) ownTokens.push(privateToken);
      for (const token of ownTokens) tokens.add(token); // before anything is sent
      void startTerminal({
        pty, app: APP_LABEL, call: engine._call, closing: () => link.isClosing(), log,
        params: () => ({ argv: [file, ...(args || [])], cwd, env: termEnv, size: { cols, rows }, labels: { ...pty.labels }, no_parent: true, rm: true }),
        started: (run) => {
          pty.address = run.address;
          pty.pid = run.pid || null;
          launched.set(run.address, ownTokens.length ? allLabels.tokenHash : null);
          keep(run.address, pty);
        },
        show: err => (ownTokens.length ? startError(err, clean) : err),
      });
      return pty;
    },

    /** The live terminals Axiboard started (in this hc session), with their labels. */
    async list(): Promise<TerminalRecord[]> {
      listed = null;
      const reconnection = link.waiting();
      if (reconnection) await reconnection;
      const result = await inventory();
      listed = result.terminals;
      return (result.terminals || []).filter(t => t.state === 'live' && !t.reason);
    },

    /**
     * Every record of the last list(), without its filter, except those known to
     * have ended: what they use must stay. Null when there was no list in the answer.
     */
    mayBeRunning: (): TerminalRecord[] | null => (Array.isArray(listed) ? listed.filter(record => !hasEnded(record)) : null),

    /** View a terminal found by list(): its screen and history come first. */
    async adopt(record: TerminalRecord, { cols = record.cols || 120, rows = record.rows || 30, history = 1000 }: { cols?: number; rows?: number; history?: number } = {}): Promise<HcPty> {
      const pty = new HcPty(engine, { cols, rows, address: record.address, pid: record.pid || null, labels: record.labels || {}, log });
      if (record.foreground?.name) pty._foreground = record.foreground.name;
      keep(record.address, pty);
      // In `live` from now on, so that what the core says of it meanwhile (its end) reaches it; one that cannot be attached is not kept.
      try { await pty._attach({ history }); } catch (err) { engine._forget(pty); throw err; }
      return pty;
    },

    /** Detach every terminal and drop the connection; the programs keep running. */
    close(): void {
      for (const pty of [...live.values()]) pty.detach();
      link.close();
    },
  };
  return engine;
}
