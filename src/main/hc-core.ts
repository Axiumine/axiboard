// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What herdr-core says to the engine (hc-engine.ts): each connection's introduction, its inventory of terminals, its
// events and its diagnostics, which never show a credential.

import { fieldsOf, isList } from '../common/unknown-values';
import { answerError, type ExitInfoIn, type HcMessage } from './hc-answers';
import type { Dialing } from './hc-link';
import type { HcLog, HcPty } from './hc-pty';
import { GENERATION, createWire, listenEvents, type HcError, type Wire, type WireInput, type WireOutput } from './hc-wire';

export const APP_LABEL = 'axiboard';

/** A terminal, as hc lists it. */
export interface TerminalRecord {
  address: string;
  pid?: number;
  cols?: number;
  rows?: number;
  labels?: Record<string, string>;
  foreground?: { name?: string; pid?: number };
  state?: string;
  reason?: string;
}

export interface ListResult {
  terminals?: TerminalRecord[];
}

interface SubscribeResult {
  channel?: number | null;
  terminals?: TerminalRecord[];
}

/** What opens the core: its stdio pair (a child process by default; tests pass a fake core). */
export interface HcConnection {
  input: WireInput;
  output: WireOutput;
  stderr?: { setEncoding(encoding: 'utf8'): unknown; on(event: 'data', listener: (chunk: string) => void): unknown; on(event: 'end', listener: () => void): unknown };
  kill?: () => unknown;
}

/** What the engine and the connections to its core share. */
export interface Core {
  log: HcLog;
  /** Text of the core's with every token it may quote taken out. */
  clean: (text: unknown) => string;
  /** address -> credential hash of a launch by this engine */
  launched: Map<string, string | null | undefined>;
  /** address -> terminal */
  live: Map<string | undefined, HcPty>;
  version: string | null | undefined;
  /** The terminal.list of the current connection. */
  inventory: () => Promise<ListResult>;
}

/** Whether what the core says may be shown: not while it may quote a credential this engine does not know. */
interface Trust {
  known: boolean;
}

/** What a diagnostic of the core shows when it may quote a credential. */
const WITHHELD = 'herdr-core diagnostic withheld';

/**
 * Log what the core says on stderr. A diagnostic can arrive in several writes:
 * clean whole lines and discard oversized ones rather than log an incomplete credential.
 */
function readDiagnostics(stderr: NonNullable<HcConnection['stderr']>, trust: Trust, { log, clean }: Core): void {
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

function readError({ clean }: Core, error: unknown, trust: Trust): HcError {
  if (trust.known) return answerError(error, clean);
  const safe: HcError = new Error(WITHHELD);
  // The engine uses these protocol values to distinguish ended terminals.
  const { kind } = fieldsOf(fieldsOf(error).data);
  if (kind === 'not_found' || kind === 'finished') safe.kind = kind;
  return safe;
}

function applyRecord({ live }: Core, record: TerminalRecord): void {
  const pty = live.get(record.address);
  if (!pty) return;
  pty._see(record.foreground);
  if (record.pid) pty.pid = record.pid;
}

/** A `foreground` event: what is in front now, which may be nothing. */
function nowInFront(pty: HcPty, front: ExitInfoIn = {}): void {
  pty._foreground = front.name || '';
  pty._foregroundPid = front.pid ?? null;
}

function onEvent({ live }: Core, msg: HcMessage): void {
  if (msg.method !== 'event') return;
  const { type, terminal, data } = msg.params || {};
  const pty = live.get(terminal);
  if (!pty) return;
  if (type === 'foreground') nowInFront(pty, data);
  else if (type === 'finished') pty._finish(data || {});
  else if (type === 'removed') pty._finish({});
}

/** Was each of these terminals started by this engine, with the credential it knows? */
function allKnown({ launched }: Core, records: unknown): boolean {
  return (
    isList(records) &&
    records.every((record) => {
      // A terminal this engine started without a token is stored as null.
      const { address, labels } = fieldsOf(record);
      if (typeof address !== 'string' || !launched.has(address)) return false;
      const known: unknown = launched.get(address); // as the record says it, whatever it holds there
      return known === (fieldsOf(labels).tokenHash ?? null);
    })
  );
}

/** The inventory of one connection, and what each list of the core's says about showing its diagnostics. */
function createInventory(core: Core, wire: Wire, trust: Trust) {
  let first = true;
  let sawUnknown = false;
  function observe(records: unknown): void {
    if (!allKnown(core, records)) sawUnknown = true;
    if (sawUnknown) trust.known = false;
  }
  async function inventory(): Promise<ListResult> {
    const initial = first;
    first = false;
    const result = await wire.call<ListResult>('terminal.list', { labels: { app: APP_LABEL } });
    observe(fieldsOf(result).terminals);
    if (initial && !sawUnknown) trust.known = true;
    return result;
  }
  return { observe, inventory };
}

/**
 * The terminals of a subscription's answer as terminal.list shows them: the answer also names those that have ended,
 * which the core keeps until Axiboard takes them away (hc-ended.ts). One of an earlier run, whose credential nobody
 * here knows, must not hide what the core says from now on. What is not a list stays as it is.
 */
function notEnded(records: unknown): unknown {
  return isList(records) ? records.filter((record) => fieldsOf(record).state !== 'finished') : records;
}

/** Subscribes to the events of Axiboard's terminals, and takes what the answer says of them. */
async function subscribe(core: Core, wire: Wire, observe: (records: unknown) => void): Promise<SubscribeResult> {
  const sub = await wire.call<SubscribeResult>('events.subscribe', { labels: { app: APP_LABEL } });
  observe(notEnded(sub.terminals));
  for (const record of sub.terminals || []) applyRecord(core, record);
  return sub;
}

/** hello, then the subscription and, on a connection that replaces one, the inventory. */
async function introduce(core: Core, wire: Wire, observe: (records: unknown) => void, replacing: boolean): Promise<void> {
  const hello = await wire.hello();
  if (hello.generation !== GENERATION) {
    const generation = Number.isSafeInteger(hello.generation) ? String(hello.generation) : 'unknown';
    throw new Error(`hc speaks protocol generation ${generation}, Axiboard speaks ${GENERATION}`);
  }
  core.version = hello.core?.version || null;
  const sub = await subscribe(core, wire, observe);
  if (replacing) {
    try {
      await core.inventory();
    } catch {
      /* Continue reattaching with private diagnostics. */
    }
  }
  if (sub.channel !== null && sub.channel !== undefined)
    listenEvents(wire, sub.channel, (msg) => {
      onEvent(core, msg);
    });
}

/** A wire on the connection, and what introduces it to the core. */
export function dial(core: Core, conn: HcConnection, dropped: (wire: Wire) => void): Dialing {
  const trust: Trust = { known: false };
  if (conn.stderr) readDiagnostics(conn.stderr, trust, core);
  const wire: Wire = createWire({
    input: conn.input,
    output: conn.output,
    readError: (error) => readError(core, error, trust),
    onClose: () => {
      dropped(wire);
    },
  });
  const { observe, inventory } = createInventory(core, wire, trust);
  core.inventory = inventory;
  return { wire, introduce: (replacing: boolean) => introduce(core, wire, observe, replacing) };
}
