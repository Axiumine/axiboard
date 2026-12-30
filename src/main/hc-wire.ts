// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The wire to herdr-core (hc-engine.ts): `herdr-core connect` over stdio, JSON-RPC 2.0 lines until `hello` asks for
// frames, then frames of [channel u32 LE][kind u8][len u32 LE].

import { EventEmitter } from 'events';
import { StringDecoder } from 'string_decoder';
import { present, fieldsOf, isRecord } from '../common/unknown-values';
import { answerError, unreadableAnswer, type HcMessage } from './hc-answers';
import { withoutSecrets } from './session-mcp-config';

export const KIND = { DATA: 0, CREDIT: 1, CLOSE: 2, RESIZE: 3, FOCUS: 4, FACTS: 5, AUTOMATIC_INPUT: 6 };
export const GENERATION = 1;

/** An error of hc, or of the connection to it. */
export type HcError = Error & { kind?: string; data?: unknown; sent?: boolean };

export interface HelloResult {
  generation?: unknown;
  core?: { version?: string };
}

/** One frame of a stream. */
export interface Frame {
  channel: number;
  kind: number;
  payload: Buffer;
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

/** Where the text that starts at `start` ends: at its closing quote, or at the end of the message. */
function closingQuote(text: string, start: number): number {
  let at = start;
  while (at < text.length && text[at] !== '"') at += text[at] === '\\' ? 2 : 1;
  return at;
}

function depthChange(char: string | undefined): number {
  if (char === '{' || char === '[') return 1;
  return char === '}' || char === ']' ? -1 : 0;
}

/**
 * What comes after `"name":` in a message that cannot be parsed, or ''. Only a
 * name of the message itself counts, not one in a text, an object or a list in it.
 */
function afterName(text: string, name: string): string {
  let depth = 0;
  let at = 0;
  while (at < text.length) {
    if (text[at] === '"') {
      // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored, and given 100 characters at most
      const end = closingQuote(text, at + 1);
      const value = depth === 1 && text.slice(at + 1, end) === name && /^"\s*:\s*(\S.*)/.exec(text.slice(end, end + 100));
      if (value) return present(value[1], 'the value after a name');
      at = end + 1;
    } else {
      depth += depthChange(text[at]);
      at += 1;
    }
  }
  return '';
}

/** The id in a message that cannot be parsed, or undefined. It must be complete: a part of it is another call's. */
function readId(text: string): number | undefined {
  const id = /^\d+(?=\s*[,}])/.exec(afterName(text, 'id'));
  return id ? Number(id[0]) : undefined;
}

interface Call {
  resolve(value: unknown): void;
  reject: (reason: unknown) => void;
}

/** What one connection holds. */
interface Connection {
  input: WireInput;
  readError: (error: unknown) => HcError;
  ev: EventEmitter;
  pending: Map<number, Call>;
  listeners: Map<number, (frame: Frame) => void>;
  backlog: Map<number, Frame[]>;
  /** How many answers did not say whose they were, and the calls that waited when they came. */
  ownerless: number;
  maybeOwners: Map<number, { reject: (reason: unknown) => void }>;
  nextId: number;
  framed: boolean;
  closed: boolean;
  buf: Buffer;
}

/** Take a call that is over off the list. */
function take(wire: Connection, id: number): Call | undefined {
  const call = wire.pending.get(id);
  wire.pending.delete(id);
  wire.maybeOwners.delete(id);
  return call;
}

/** Once only as many calls are left as there are answers without an owner, they are theirs. */
function settleOwners(wire: Connection): void {
  if (wire.maybeOwners.size > wire.ownerless) return;
  wire.ownerless = 0;
  for (const [id, call] of [...wire.maybeOwners]) {
    take(wire, id);
    call.reject(unreadableAnswer());
  }
}

/** The answer to a call of ours. */
function answer(wire: Connection, call: Call, msg: Record<string, unknown> | null): void {
  if (!msg) call.reject(unreadableAnswer());
  else if (msg.error) call.reject(wire.readError(msg.error));
  else call.resolve(msg.result);
  settleOwners(wire);
}

/** A message that answers no call that waits: a notification, or an answer that does not say whose it is. */
function unclaimed(wire: Connection, text: string, msg: Record<string, unknown> | null, id: unknown): void {
  if (msg) {
    if (msg.method) wire.ev.emit('notification', msg);
  } else if (id === undefined && !afterName(text, 'method')) {
    wire.ownerless += 1;
    for (const [waiting, call] of wire.pending) wire.maybeOwners.set(waiting, call);
    settleOwners(wire);
  }
}

/** Whatever a message holds, its own call ends, and nothing else does. */
function receive(wire: Connection, text: string): void {
  const msg = parseMessage(text);
  // The reply to hello {framed: true} is the last plain line.
  if (fieldsOf(msg?.result).framed) wire.framed = true;
  const id = msg ? msg.id : readId(text);
  const call = typeof id === 'number' ? take(wire, id) : undefined;
  if (call) answer(wire, call, msg);
  else unclaimed(wire, text, msg, id);
}

/** Reads the next plain line of what came; false when none is whole. */
function readLine(wire: Connection): boolean {
  const nl = wire.buf.indexOf(0x0a);
  if (nl < 0) return false;
  const line = wire.buf.subarray(0, nl).toString('utf8').trim();
  wire.buf = wire.buf.subarray(nl + 1);
  if (line.startsWith('{')) receive(wire, line); // any other line is not a message
  return true;
}

function deliver(wire: Connection, frame: Frame): void {
  const { channel, kind, payload } = frame;
  if (channel === 0 && kind === KIND.DATA) {
    try {
      receive(wire, payload.toString('utf8'));
    } catch {
      // A listener that throws on one message must not stop the ones after it.
    }
    return;
  }
  // A stream's first frames come in the same read as the attach reply,
  // before anyone listens: keep them until a listener takes the channel.
  const listener = wire.listeners.get(channel);
  if (listener) listener(frame);
  else wire.backlog.set(channel, [...(wire.backlog.get(channel) ?? []), frame]);
}

/** Reads the next frame of what came; false when none is whole. */
function readFrame(wire: Connection): boolean {
  const { buf } = wire;
  if (buf.length < 9) return false;
  const channel = buf.readUInt32LE(0);
  const kind = buf.readUInt8(4);
  const len = buf.readUInt32LE(5);
  if (buf.length < 9 + len) return false;
  const payload = Buffer.from(buf.subarray(9, 9 + len));
  wire.buf = buf.subarray(9 + len);
  deliver(wire, { channel, kind, payload });
  return true;
}

function read(wire: Connection, chunk: Buffer): void {
  wire.buf = wire.buf.length ? Buffer.concat([wire.buf, chunk]) : chunk;
  let more = true;
  while (more) more = wire.framed ? readFrame(wire) : readLine(wire);
}

function finish(wire: Connection, reason: string, onClose: (reason: string) => void): void {
  if (wire.closed) return;
  wire.closed = true;
  // These were sent: the core may have done what they ask.
  for (const { reject } of wire.pending.values()) reject(Object.assign(new Error('hc connection closed'), { kind: 'disconnected', sent: true }));
  wire.pending.clear();
  wire.maybeOwners.clear();
  onClose(reason);
  wire.ev.emit('close', reason);
}

function send(wire: Connection, channel: number, kind: number, payload?: Buffer): void {
  if (wire.closed) return;
  try {
    wire.input.write(frameBytes(channel, kind, payload));
  } catch {
    // The end of the connection says it.
  }
}

function call<T>(wire: Connection, method: string, params: object): Promise<T> {
  if (wire.closed) return Promise.reject(Object.assign(new Error('hc connection closed'), { kind: 'disconnected' }));
  const id = wire.nextId++;
  const text = JSON.stringify({ jsonrpc: '2.0', id, method, params });
  return new Promise<T>((resolve, reject) => {
    wire.pending.set(id, { resolve, reject });
    try {
      if (wire.framed) wire.input.write(frameBytes(0, KIND.DATA, Buffer.from(text, 'utf8')));
      else wire.input.write(text + '\n');
    } catch (err) {
      take(wire, id);
      throw err; // rejects the promise with it
    }
  });
}

/** Take a stream's frames; the ones that came before this call are delivered first. */
function listen(wire: Connection, channel: number, fn: (frame: Frame) => void): void {
  wire.listeners.set(channel, fn);
  const early = wire.backlog.get(channel) || [];
  wire.backlog.delete(channel);
  for (const frame of early) fn(frame);
}

/** The frames a connection sends on a stream. */
function streamSenders(wire: Connection): Pick<Wire, 'data' | 'credit' | 'resize' | 'closeChannel'> {
  return {
    data(channel: number, bytes: Buffer): void {
      send(wire, channel, KIND.DATA, bytes);
    },
    credit(channel: number, n: number): void {
      const b = Buffer.alloc(4);
      b.writeUInt32LE(n, 0);
      send(wire, channel, KIND.CREDIT, b);
    },
    resize(channel: number, cols: number, rows: number): void {
      const b = Buffer.alloc(4);
      b.writeUInt16LE(cols, 0);
      b.writeUInt16LE(rows, 2);
      send(wire, channel, KIND.RESIZE, b);
    },
    closeChannel(channel: number): void {
      send(wire, channel, KIND.CLOSE);
    },
  };
}

/**
 * One connection. `input`/`output` are the core's stdin/stdout (a child
 * process by default; tests pass streams). `readError` returns an error safe to show. Emits 'notification' and 'close'.
 */
export function createWire({ input, output, onClose = () => {}, readError = (error) => answerError(error, withoutSecrets) }: { input: WireInput; output: WireOutput; onClose?: (reason: string) => void; readError?: (error: unknown) => HcError }): Wire {
  const wire: Connection = { input, readError, ev: new EventEmitter(), pending: new Map(), listeners: new Map(), backlog: new Map(), ownerless: 0, maybeOwners: new Map(), nextId: 1, framed: false, closed: false, buf: Buffer.alloc(0) };
  output.on('data', (chunk) => {
    read(wire, chunk);
  });
  output.on('end', () => {
    finish(wire, 'end', onClose);
  });
  output.on('close', () => {
    finish(wire, 'close', onClose);
  });

  return {
    ev: wire.ev,
    get closed() {
      return wire.closed;
    },
    call<T = unknown>(method: string, params: object = {}): Promise<T> {
      return call<T>(wire, method, params);
    },
    hello(): Promise<HelloResult> {
      return this.call<HelloResult>('hello', { framed: true, generation: GENERATION });
    },
    listen(channel: number, fn: (frame: Frame) => void): void {
      listen(wire, channel, fn);
    },
    unlisten(channel: number): void {
      wire.listeners.delete(channel);
      wire.backlog.delete(channel);
    },
    ...streamSenders(wire),
    end(): void {
      try {
        input.end();
      } catch {
        // It is over either way.
      }
      finish(wire, 'ended', onClose);
    },
  };
}

/** Pass each JSON line the core sends on the event channel to `onEvent`. */
export function listenEvents(wire: Wire, channel: number, onEvent: (msg: HcMessage) => void): void {
  const decoder = new StringDecoder('utf8');
  let pendingText = '';
  const pass = (line: string): boolean => {
    try {
      onEvent(JSON.parse(line) as HcMessage);
      return true;
    } catch {
      return false;
    }
  };
  wire.listen(channel, ({ kind, payload }) => {
    if (kind !== KIND.DATA) return;
    wire.credit(channel, payload.length);
    pendingText += decoder.write(payload);
    let nl: number;
    while ((nl = pendingText.indexOf('\n')) >= 0) {
      const line = pendingText.slice(0, nl).trim();
      pendingText = pendingText.slice(nl + 1);
      if (line) pass(line);
    }
    const rest = pendingText.trim();
    if (rest.startsWith('{') && rest.endsWith('}') && pass(rest)) pendingText = '';
  });
}
