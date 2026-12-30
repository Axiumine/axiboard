// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's connection to herdr-core: the process it speaks to, the dial that
// ends in a wire the core has said hello on, how long a call may wait for its
// answer, and the tries that put the connection back after a drop. What the
// engine does with a connection (its inventory, its events, its terminals) stays
// in hc-engine.ts and comes in here as functions.

import childProcess from 'child_process';
import { clearTimeout as stopTimer, setTimeout as startTimer } from 'timers';
import { fieldsOf, messageOf } from '../common/unknown-values';
import { endAsInCore } from './hc-ended';
import type { HcConnection, HcLog, HcPty, Wire } from './hc-engine';

/** The waits before each try of a reconnection. */
const DELAYS = [500, 1000, 2000, 5000, 5000, 10000];
/** The waits before an attach that failed is tried again, within a reconnection. */
const ATTACH_PAUSES = [500, 1000];
/** The calls of a dial; they have the shorter limit. */
const DIAL_CALLS = new Set(['hello', 'events.subscribe']);

/** How long the core may take, in ms. */
export interface HcTiming {
  /** To answer a call of a dial. */
  dialLimit: number;
  /** To answer any other call. */
  callLimit: number;
  /** A connection must last this long for its drop to start the tries over: one that does not goes on with the next. */
  stableAfter: number;
}

const TIMING: HcTiming = { dialLimit: 15_000, callLimit: 30_000, stableAfter: 30_000 };

/** A wait that a test can replace: the global timer, read when it is used. */
const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The core's `connect` process, as the pair of streams a wire speaks over. */
export function openCore(binary: string, env: NodeJS.ProcessEnv | undefined, log: HcLog): HcConnection {
  // windowsHide: `connect` is a console program, which would open a console window on Windows.
  const child = childProcess.spawn(binary, ['connect'], { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  child.on('error', (err) => log.error?.('[hc] connect failed', err));
  // A stream with no listener for its errors throws them in the main process: a write to a core that is gone ends in EPIPE.
  for (const stream of [child.stdin, child.stdout, child.stderr]) stream.on('error', (err) => log.warn?.('[hc] connection stream failed', err));
  return { input: child.stdin, output: child.stdout, stderr: child.stderr, kill: () => child.kill() };
}

/**
 * Make the calls of a wire end. A core that does not answer in time fails the
 * call, which may have been done (the error says it was sent), and the wire is
 * hung: it is ended, so that its drop is seen and the connection is made again.
 * The timers are the clock's own, not the global ones that a test replaces.
 */
function boundCalls(wire: Wire, { dialLimit, callLimit }: HcTiming): void {
  const call = wire.call.bind(wire);
  wire.call = <T = unknown>(method: string, params?: object): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const timer = startTimer(
        () => {
          reject(Object.assign(new Error(`herdr-core did not answer ${method} in time`), { kind: 'timeout', sent: true }));
          wire.end();
        },
        DIAL_CALLS.has(method) ? dialLimit : callLimit,
      );
      timer.unref();
      call<T>(method, params)
        .then(resolve, reject)
        .finally(() => stopTimer(timer));
    });
}

/** Attach each terminal once on the new connection; the ones the core could not attach are returned. */
async function attachEach(ptys: HcPty[], log: HcLog): Promise<HcPty[]> {
  const failed: HcPty[] = [];
  for (const pty of ptys) {
    try {
      await pty._attach({ resumed: true });
    } catch (err) {
      const { kind } = fieldsOf(err);
      // The core no longer has it: its program is over.
      if (kind === 'not_found') pty._finish({});
      // It ended while the connection was down: the core still has how.
      else if (kind !== 'finished' || !(await endAsInCore(pty))) {
        log.warn?.(`[hc] could not attach ${pty.address} again: ${messageOf(err)}`);
        failed.push(pty);
      }
    }
  }
  return failed;
}

/**
 * Attach again, on the new connection, the terminals that were attached. One the
 * core cannot attach is tried again after a pause, and when it still cannot be,
 * it is lost: its program may be running, out of reach until the next start.
 */
export async function attachAgain(ptys: HcPty[], wire: Wire, log: HcLog): Promise<void> {
  // All at once: on this connection, an old number may be another terminal's.
  for (const pty of ptys) pty.channel = null;
  const pauses = [...ATTACH_PAUSES];
  let left = ptys;
  for (;;) {
    left = await attachEach(
      left.filter((pty) => !pty._exited && !pty._detached),
      log,
    );
    // A connection that dropped meanwhile is a new drop: the next one attaches them again.
    if (wire.closed || !left.length) return;
    const pause = pauses.shift();
    if (pause === undefined) break;
    await later(pause);
  }
  for (const pty of left) pty._finish({ lost: true });
}

/** A wire on a new connection, and what tells the core and the engine of each other on it. */
export interface Dialing {
  wire: Wire;
  /** Say hello, check the generation, subscribe: fails when the core does not answer as it should. `replacing`: an earlier connection was made. */
  introduce: (replacing: boolean) => Promise<void>;
}

export interface LinkOptions {
  /** A new connection to the core. */
  open: () => HcConnection;
  /** The wire on it. `dropped` is told when that wire closes. */
  dial: (conn: HcConnection, dropped: (wire: Wire) => void) => Dialing;
  /** The terminals that were attached, attached again on the new connection. */
  reattach: () => Promise<void>;
  /** The core is gone for good: whatever it ran is out of reach. */
  lost: () => void;
  log: HcLog;
  timing: Partial<HcTiming> | undefined;
}

/** The connection to the core, its drops, and the tries that put it back. */
export class HcLink {
  /** The wire of the last connection that was made, from its first hello on: a drop of it is looked for, and what is typed goes to it. */
  wire!: Wire;
  private readonly options: LinkOptions;
  private readonly limits: HcTiming;
  private conn: HcConnection | null = null;
  private dialing: Wire | null = null;
  private dialed = false;
  private ending = false;
  private reconnecting: Promise<void> | null = null;
  private connectedAt = 0;

  constructor(options: LinkOptions) {
    this.options = options;
    this.limits = { ...TIMING, ...options.timing };
  }

  private kill(connection: HcConnection): void {
    try {
      connection.kill?.();
    } catch (err) {
      this.options.log.warn?.('[hc] could not end a connection', err);
    }
  }

  /** Is the link closed? A method, so that a check made again after a wait is not taken for one that cannot change. */
  isClosing(): boolean {
    return this.ending;
  }

  /** A new connection. One that fails is ended, with its process: nothing of it is kept. */
  async connect(): Promise<void> {
    const previous = this.conn;
    const fresh = this.options.open();
    this.conn = fresh;
    if (previous) this.kill(previous);
    const { wire, introduce } = this.options.dial(fresh, (from) => this.dropped(from));
    boundCalls(wire, this.limits);
    const replacing = this.dialed;
    this.dialed = true;
    this.wire = wire;
    this.dialing = wire;
    try {
      await introduce(replacing);
      this.connectedAt = Date.now();
    } catch (err) {
      wire.end();
      this.kill(fresh);
      throw err;
    } finally {
      this.dialing = null;
    }
  }

  // A drop during a reconnection is for that one to deal with. Another one next
  // to it would connect too, and attach every terminal a second time. Nor does
  // a first connection that fails start one: its error ends the engine.
  private dropped(from: Wire): void {
    if (from === this.wire) this.wake();
  }

  /** Start a reconnection if the connection is lost and none runs. */
  wake(): void {
    if (this.ending || this.reconnecting || this.dialing || !this.wire.closed) return;
    this.options.log.warn?.('[hc] connection lost; reconnecting');
    this.reconnecting = this.round();
  }

  /** Would a request made now be sent without waiting for a reconnection? */
  isConnected(): boolean {
    return !this.reconnecting && !this.wire.closed;
  }

  /** The reconnection a request waits for: the one that runs, or a new one when the connection is lost and none does. Null when there is none. */
  waiting(): Promise<void> | null {
    this.wake();
    return this.reconnecting;
  }

  /** One try: connect, and attach again what was attached. True when the connection is whole. */
  private async attempt(): Promise<boolean> {
    await this.connect();
    await this.options.reattach();
    return !this.wire.closed;
  }

  /** The tries to connect again, each after a longer wait. */
  private async round(): Promise<void> {
    const { log } = this.options;
    let waits = [...DELAYS];
    for (let wait = waits.shift(); wait !== undefined; wait = waits.shift()) {
      await later(wait);
      if (this.isClosing()) return;
      try {
        const whole = await this.attempt();
        if (this.isClosing()) return;
        if (whole) {
          log.info?.('[hc] reconnected');
          this.reconnecting = null;
          return;
        }
        // It had connected, so this is a new drop. When the connection lasted, the tries start over, and what waits goes on waiting.
        log.warn?.('[hc] connection lost; reconnecting');
        if (Date.now() - this.connectedAt >= this.limits.stableAfter) waits = [...DELAYS];
      } catch (err) {
        log.warn?.(`[hc] reconnect failed: ${messageOf(err)}`);
      }
    }
    // hc is gone for good. The next request starts a new round.
    this.reconnecting = null;
    this.options.lost();
  }

  /** End the connection, and every try. */
  close(): void {
    this.ending = true;
    this.dialing?.end();
    this.wire.end();
    if (this.conn) this.kill(this.conn);
  }
}
