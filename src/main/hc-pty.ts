// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A terminal in herdr-core (hc-engine.ts), shaped like node-pty's IPty.

import { StringDecoder } from 'string_decoder';
import { fieldsOf, messageOf } from '../common/unknown-values';
import type { ExitInfoIn } from './hc-answers';
import { KIND, type Frame, type Wire } from './hc-wire';

/** Where the engine logs to (console by default). */
export interface HcLog {
  warn?: (...args: unknown[]) => void;
  error?: (...args: unknown[]) => void;
  info?: (...args: unknown[]) => void;
}

/** The end of a terminal, as node-pty's onExit reports it. */
export interface ExitInfo {
  exitCode: number;
  signal: string | undefined;
  lost?: boolean;
}

interface AttachResult {
  channel: number;
  terminal?: { pid?: number; foreground?: { name?: string } };
}

/** What a terminal asks of the engine that has it. */
export interface PtyEngine {
  _wire: () => Wire;
  _call: <T = unknown>(method: string, params?: object, options?: { wait?: boolean }) => Promise<T>;
  _forget: (pty: HcPty) => void;
}

/** How much typed text a terminal keeps while it is not attached; the rest is dropped. */
const QUEUE_LIMIT = 256 * 1024;

const asText = (value: unknown): string => String(value);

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

/** Why the core closed a terminal's channel, or null when it does not say. */
function closeReason(payload: Buffer): ExitInfoIn | null {
  try {
    return payload.length ? (JSON.parse(payload.toString('utf8')) as ExitInfoIn) : null;
  } catch {
    return null;
  }
}

export class HcPty {
  _engine: PtyEngine;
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

  constructor(
    engine: PtyEngine,
    {
      cols = 120,
      rows = 30,
      address = null,
      pid = null,
      labels = {},
      log = console,
    }: {
      cols?: number;
      rows?: number;
      address?: string | null;
      pid?: number | null;
      labels?: Record<string, string>;
      log?: HcLog;
    } = {},
  ) {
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
  get process(): string {
    return this._foreground;
  }

  onData(fn: (text: string) => void): { dispose: () => boolean } {
    this._dataListeners.add(fn);
    const early = this._early;
    this._early = [];
    for (const text of early) callAll([fn], text, this._log, 'data');
    return { dispose: () => this._dataListeners.delete(fn) };
  }

  _emitData(text: string): void {
    if (!this._dataListeners.size) {
      this._early.push(text);
      return;
    }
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
    if (this.channel === null) {
      this._hold(String(data));
      return;
    }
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
    if (!this.address) {
      this._killWhenStarted = true;
      return Promise.resolve();
    }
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
      if (v === '' || v === null || v === undefined) Reflect.deleteProperty(this.labels, k);
      else this.labels[k] = asText(v);
    }
    if (!this.address || this._exited) return;
    const sent = Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, v === null || v === undefined ? '' : asText(v)]));
    this._engine._call('terminal.label', { terminal: this.address, labels: sent }).catch(() => {});
  }

  /** `resumed`: by a reconnection, after a drop. It is part of it, so it cannot wait for it to end. */
  async _attach({ history = 0, resumed = false }: { history?: number; resumed?: boolean } = {}): Promise<void> {
    const result = await this._engine._call<AttachResult>(
      'terminal.attach',
      {
        terminal: this.address,
        cols: this.cols,
        rows: this.rows,
        history,
        resumed,
      },
      { wait: !resumed },
    );
    // A terminal that ended while it was being attached has no use for its channel.
    if (this._detached || this._exited) {
      this._engine._wire().closeChannel(result.channel);
      return;
    }
    this._follow(result);
  }

  /** Attached: its frames are read, and what was typed meanwhile goes. */
  _follow(result: AttachResult): void {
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
      const reason = closeReason(payload);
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
