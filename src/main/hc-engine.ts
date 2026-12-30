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
import { narrowed } from '../common/narrow';
import { fieldsOf, messageOf } from '../common/unknown-values';
import { APP_LABEL, dial, type Core, type HcConnection, type TerminalRecord } from './hc-core';
import { removeEnded } from './hc-ended';
import { HcLink, attachAgain, openCore } from './hc-link';
import { HcPty, type HcLog, type PtyEngine } from './hc-pty';
import { RUN_LABEL, startTerminal } from './hc-start';
import type { HcTiming } from './hc-link';

// session-mcp-config is typed by another worker: only what this file uses of it.
const { tokensIn, withoutSecrets } = require('./session-mcp-config') as {
  tokensIn: (env: Record<string, unknown> | null | undefined) => string[];
  withoutSecrets: (text: unknown, tokens?: Iterable<string>) => string;
};

// Finding hc is in app/hc-adopt; main.js reaches it through here.
export { locateHc } from './app/hc-adopt';
export { type HcConnection, type TerminalRecord } from './hc-core';
/** @public The tests read these from here, by a path knip does not follow. */
export { APP_LABEL } from './hc-core';
export { HcPty, type ExitInfo, type HcLog } from './hc-pty';
export { type Frame, type HcError, type Wire } from './hc-wire';
/** @public The tests read these from here, by a path knip does not follow. */
export { KIND, createWire, frameBytes } from './hc-wire';

/**
 * Axiboard's own hc session (core, terminals and state), apart from the
 * user's. A test or dev instance with its own data dir gets its own too, so it
 * never finds the real app's terminals.
 */
export function hcSessionName(dataDir?: string | null): string {
  if (!dataDir) return APP_LABEL;
  // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- names the herdr-core session after the data folder, not a security use
  return `${APP_LABEL}-${crypto.createHash('sha1').update(path.resolve(dataDir)).digest('hex').slice(0, 8)}`;
}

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

interface SpawnOptions {
  cwd?: string;
  env?: Record<string, string>;
  cols?: number;
  rows?: number;
  labels?: Record<string, unknown>;
  privateToken?: string;
}

interface AdoptOptions {
  cols?: number;
  rows?: number;
  history?: number;
}

/** Axiboard's connection to its hc session, as createHcEngine returns it. */
export interface HcEngine extends PtyEngine {
  readonly version: string | null | undefined;
  /** Would a request made now be sent without waiting for a reconnection? A drop not noticed yet does not show. */
  isConnected: () => boolean;
  /** Start a reconnection when the connection is lost and none runs: a request would, but one that is refused beforehand does not make any. */
  reconnectIfLost: () => void;
  spawn(file: string, args?: string[] | null, options?: SpawnOptions): HcPty;
  list(): Promise<TerminalRecord[]>;
  mayBeRunning: () => TerminalRecord[] | null;
  /** Take away the terminals that ended while nobody was there to hear it. */
  removeEnded: () => Promise<void>;
  adopt(record: TerminalRecord, options?: AdoptOptions): Promise<HcPty>;
  close(): void;
}

/** What the engine's methods work with. */
interface Parts {
  core: Core;
  link: HcLink;
  /** Every token a terminal was started with: the core may quote it at any time, also once its program has ended. */
  tokens: Set<string>;
  began: ((pid: number, labels: Record<string, string>) => void) | undefined;
}

/** A terminal of this engine from now on. */
function keep({ core, began }: Parts, address: string | undefined, pty: HcPty): void {
  core.live.set(address, pty);
  if (pty.pid) began?.(pty.pid, pty.labels);
}

/** The labels of a new run: what the caller gives, without the empty ones. Each run has a label of its own: a run that is cut is looked for by it (hc-start.ts). */
function runLabels(labels: Record<string, unknown>): Record<string, string> {
  const given = Object.entries(labels)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => [k, String(v)] as const);
  return { app: APP_LABEL, ...Object.fromEntries(given), [RUN_LABEL]: crypto.randomUUID() };
}

/** The tokens a run is given, noted before anything is sent. */
function noteTokens({ tokens }: Parts, env: Record<string, string>, privateToken: string | undefined): string[] {
  const ownTokens = tokensIn(env);
  if (privateToken) ownTokens.push(privateToken);
  for (const token of ownTokens) tokens.add(token);
  return ownTokens;
}

/** Start a program in a new hc terminal; returns at once, like node-pty. */
function spawnIn(parts: Parts, engine: HcEngine, [file, args, options]: [string, string[] | null | undefined, SpawnOptions]): HcPty {
  const { cwd, env: termEnv = {}, cols = 120, rows = 30, labels = {}, privateToken } = options;
  const { core, link } = parts;
  const allLabels = runLabels(labels);
  const pty = new HcPty(engine, { cols, rows, labels: allLabels, log: core.log });
  const ownTokens = noteTokens(parts, termEnv, privateToken);
  void startTerminal({
    pty,
    app: APP_LABEL,
    call: engine._call,
    closing: () => link.isClosing(),
    log: core.log,
    // At the size the view has by now. Kept when it ends (rm: false): what it wrote is not lost with it (hc-ended.ts).
    params: () => ({ argv: [file, ...(args || [])], cwd, env: termEnv, size: { cols: pty.cols, rows: pty.rows }, labels: { ...pty.labels }, no_parent: true, rm: false }),
    started: (run) => {
      pty.address = run.address;
      pty.pid = run.pid || null;
      core.launched.set(run.address, ownTokens.length ? allLabels.tokenHash : null);
      keep(parts, run.address, pty);
    },
    show: (err) => (ownTokens.length ? startError(err, core.clean) : err),
  });
  return pty;
}

/** The terminal a record of list() describes, not attached yet. */
function listedPty({ core }: Parts, engine: HcEngine, record: TerminalRecord, { cols, rows }: AdoptOptions): HcPty {
  const pty = new HcPty(engine, {
    cols: cols ?? (record.cols || 120),
    rows: rows ?? (record.rows || 30),
    address: record.address,
    pid: record.pid || null,
    labels: record.labels || {},
    log: core.log,
  });
  pty._see(record.foreground);
  return pty;
}

/** View a terminal found by list(): its screen and history come first. */
async function adoptIn(parts: Parts, engine: HcEngine, record: TerminalRecord, options: AdoptOptions): Promise<HcPty> {
  const { history = 1000 } = options;
  const pty = listedPty(parts, engine, record, options);
  keep(parts, record.address, pty);
  // In `live` from now on, so that what the core says of it meanwhile (its end) reaches it; one that cannot be attached is not kept.
  try {
    await pty._attach({ history });
  } catch (err) {
    engine._forget(pty);
    throw err;
  }
  // A plain terminal's paint has gone by once a screen of lines came after it. A CLI draws its screen over and over: a
  // count of its lines says nothing, and it is always painted again.
  const left = pty.labels.kind === 'terminal' ? history + 2 * pty.rows : Infinity;
  pty._paint = { cols: pty.cols, rows: pty.rows, left };
  return pty;
}

/** What a request goes through: the current wire, once a reconnection that runs is over. */
function requests({ core, link }: Parts): PtyEngine {
  return {
    _wire: () => link.wire,
    _call: async <T = unknown>(method: string, params?: object, { wait = true }: { wait?: boolean } = {}): Promise<T> => {
      const reconnection = wait ? link.waiting() : null;
      if (reconnection) await reconnection;
      return link.wire.call<T>(method, params);
    },
    _forget: (pty: HcPty) => {
      if (pty.address && core.live.get(pty.address) === pty) core.live.delete(pty.address);
    },
  };
}

function engineOf(parts: Parts): HcEngine {
  const { core, link } = parts;
  let listed: TerminalRecord[] | null | undefined = null; // what the last terminal.list answered, whatever it is
  const engine: HcEngine = {
    ...requests(parts),
    get version() {
      return core.version;
    },
    isConnected: () => link.isConnected(),
    reconnectIfLost: () => link.wake(),

    spawn: (file, args, options = {}) => spawnIn(parts, engine, [file, args, options]),

    /** The live terminals Axiboard started (in this hc session), with their labels. */
    async list(): Promise<TerminalRecord[]> {
      listed = null;
      const reconnection = link.waiting();
      if (reconnection) await reconnection;
      const result = await core.inventory();
      listed = result.terminals;
      return (result.terminals || []).filter((t) => t.state === 'live' && !t.reason);
    },

    /**
     * Every record of the last list(), without its filter, except those known to
     * have ended: what they use must stay. Null when there was no list in the answer.
     */
    mayBeRunning: (): TerminalRecord[] | null => (Array.isArray(listed) ? listed.filter((record) => !hasEnded(record)) : null),

    removeEnded: () => removeEnded({ call: engine._call, app: APP_LABEL, live: core.live, log: core.log }),

    adopt: (record, options = {}) => adoptIn(parts, engine, record, options),

    /** Detach every terminal and drop the connection; the programs keep running. */
    close(): void {
      for (const pty of [...core.live.values()]) pty.detach();
      link.close();
    },
  };
  return engine;
}

function newCore(log: HcLog, tokens: Set<string>): Core {
  return {
    log,
    clean: (text: unknown) => withoutSecrets(text, tokens),
    launched: new Map(),
    live: new Map(),
    version: null,
    // The first connection sets it: the first inventory determines whether this core kept terminals from an
    // earlier app process. Their credentials cannot be recovered for redaction.
    inventory: () => Promise.reject(new Error('hc is not connected')),
  };
}

/**
 * Start a connection to Axiboard's hc session. `connect` makes the stdio
 * pair (tests pass a fake core). Resolves to the engine, or rejects when hc
 * cannot be reached or speaks another protocol generation.
 */
export async function createHcEngine({
  binary,
  env,
  log = console,
  connect,
  timing,
  began,
}: {
  binary?: string;
  env?: NodeJS.ProcessEnv;
  log?: HcLog;
  connect?: () => HcConnection;
  timing?: Partial<HcTiming>;
  began?: (pid: number, labels: Record<string, string>) => void; // hears of each program it starts or picks up
} = {}): Promise<HcEngine> {
  const tokens = new Set<string>();
  const core = newCore(log, tokens);
  const link: HcLink = new HcLink({
    open:
      connect ||
      (() =>
        openCore(
          narrowed(binary, (value): value is string => typeof value === 'string', 'the path of herdr-core'),
          env,
          log,
        )),
    dial: (conn, dropped) => dial(core, conn, dropped),
    // A terminal not attached yet is left out: its first attach waits for this to end (one whose first attach was cut is in, hc-start.ts).
    reattach: () =>
      attachAgain(
        [...core.live.values()].filter((pty) => pty._wasAttached),
        link.wire,
        log,
      ),
    // hc is gone for good: whatever it ran is out of reach.
    lost: () => {
      for (const pty of [...core.live.values()]) pty._finish({ lost: true });
    },
    log,
    timing,
  });
  await link.connect();
  return engineOf({ core, link, tokens, began });
}
