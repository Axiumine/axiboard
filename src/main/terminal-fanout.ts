// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Terminal output for remote clients (the mobile companion).
//
// The window gets every chunk through broadcast.js and replays the PTY's
// output buffer when it reattaches. A phone needs more: it attaches and
// detaches often (iOS drops the socket in the background), so it must be able
// to pick up exactly where it left off, and it must not slow the PTY down
// when its network is slow.
//
// Every chunk advances the session's outputSeq by its length. Once a phone
// has attached, the session also keeps a ring of recent chunks with their
// positions, so a phone coming back with the position it last saw gets only
// what it missed. Otherwise it gets a reset: the same replay the window gets.
// Attaching takes the snapshot and subscribes in one synchronous step, so no
// chunk can fall between the two.

import { isShell, type OtherCli } from '../../shared/src/other-cli';

export const RING_BYTES = 256 * 1024;
const BATCH_MS = 33;
export const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;

type Timer = ReturnType<typeof setTimeout>;

interface Chunk {
  start: number;
  data: string;
}

interface Ring {
  chunks: Chunk[];
  bytes: number;
  startSeq: number;
}

/** What a remote client (a phone's connection) must offer. */
export interface FanoutClient {
  bufferedAmount(): number;
  send(message: { event: string; args: unknown[] }): void;
  attached?: Set<FanoutSession>;
  /** How long its output is gathered before it goes, when not BATCH_MS: less for a client with no network between. */
  batchMs?: number;
}

interface Subscriber {
  client: FanoutClient;
  sessionId: string;
  pending: string[];
  timer: Timer | null;
}

/** The fields of a session this module reads or sets. */
export interface FanoutSession {
  realSessionId?: string;
  altScreen?: boolean;
  /** The mouse modes its program has on (wire-session-pty.ts). */
  mouse?: { tracking: string; encoding: string };
  isPlainTerminal?: boolean;
  otherCli?: OtherCli;
  outputBuffer?: string[];
  outputSeq?: number;
  remoteRing?: Ring;
  remoteSubscribers?: Set<Subscriber>;
  pty?: { cols?: number; rows?: number } | null;
}

export interface TerminalFanout {
  feed(session: FanoutSession, data: string): void;
  attach(session: FanoutSession, sessionId: string, client: FanoutClient, sinceSeq?: number | null): { seq: number };
  detach(session: FanoutSession, client: FanoutClient): boolean;
  detachClient(client: FanoutClient): void;
  resized(session: FanoutSession, cols: number, rows: number): void;
}

/**
 * Turns the program's mouse modes on again, which the buffer may have lost: with
 * them a drag on the phone scrolls the program (companion/scripts/terminal-scroll.ts).
 */
function mouseModes({ mouse }: ReplayedSession): string {
  return [mouse?.tracking, mouse?.encoding].map((mode) => (mode ? `\x1b[?${mode}h` : '')).join('');
}

type ClearTimer = (timer: Timer) => void;

function idOf(session: FanoutSession, fallback: string): string {
  return session.realSessionId || fallback;
}

/** What of a session its replay is made of. */
export type ReplayedSession = Pick<FanoutSession, 'altScreen' | 'mouse' | 'isPlainTerminal' | 'otherCli' | 'outputBuffer'>;

/** The replay a terminal starts from: the window's reattach, and the mouse modes. */
export function replayOf(session: ReplayedSession): string {
  let text = '';
  if (session.altScreen && !isShell(session)) text += '\x1b[?1049h';
  text += (session.outputBuffer || []).join('');
  if (!isShell(session)) text += mouseModes(session);
  // Hide the cursor until the live stream puts it back in place. A CLI the user added may not: there it stays.
  if (!session.isPlainTerminal) text += '\x1b[?25l';
  return text;
}

function trimRing(ring: Ring): void {
  while (ring.bytes > RING_BYTES && ring.chunks.length > 1) {
    for (const dropped of ring.chunks.splice(0, 1)) {
      ring.bytes -= dropped.data.length;
      ring.startSeq = dropped.start + dropped.data.length;
    }
  }
}

/** Stop sending a session's output to a client. */
function detach(clearTimer: ClearTimer, session: FanoutSession, client: FanoutClient): boolean {
  if (!session.remoteSubscribers) return false;
  let found = false;
  for (const sub of session.remoteSubscribers) {
    if (sub.client !== client) continue;
    if (sub.timer) clearTimer(sub.timer);
    session.remoteSubscribers.delete(sub);
    found = true;
  }
  client.attached?.delete(session);
  return found;
}

function flush(clearTimer: ClearTimer, session: FanoutSession, sub: Subscriber): void {
  sub.timer = null;
  if (!sub.pending.length) return;
  if (sub.client.bufferedAmount() > MAX_BUFFERED_BYTES) {
    // The phone cannot keep up. Drop what is queued and let it reattach,
    // which starts it from a fresh replay instead of a growing backlog.
    sub.pending = [];
    detach(clearTimer, session, sub.client); // the one it has
    sub.client.send({ event: 'terminal-overflow', args: [idOf(session, sub.sessionId)] });
    return;
  }
  const data = sub.pending.join('');
  sub.pending = [];
  sub.client.send({ event: 'terminal-data', args: [idOf(session, sub.sessionId), data, session.outputSeq] });
}

/** What the ring holds past a position. */
function missedSince(ring: Ring, sinceSeq: number): string {
  let missed = '';
  for (const chunk of ring.chunks) {
    const end = chunk.start + chunk.data.length;
    if (end <= sinceSeq) continue;
    missed += chunk.start >= sinceSeq ? chunk.data : chunk.data.slice(sinceSeq - chunk.start);
  }
  return missed;
}

/** Is a client's position one the ring can go on from? */
function inRing(ring: Ring, sinceSeq: number | null, seq: number): sinceSeq is number {
  return typeof sinceSeq === 'number' && Number.isInteger(sinceSeq) && sinceSeq >= ring.startSeq && sinceSeq <= seq;
}

/** What a client that attaches gets first: what it missed when the ring still has it, else the whole replay. */
function sendStart(session: FanoutSession, ring: Ring, client: FanoutClient, { id, sinceSeq }: { id: string; sinceSeq: number | null }): void {
  const seq = session.outputSeq || 0;
  if (inRing(ring, sinceSeq, seq)) {
    const missed = missedSince(ring, sinceSeq);
    if (missed) client.send({ event: 'terminal-data', args: [id, missed, seq] });
    return;
  }
  client.send({
    event: 'terminal-reset',
    args: [
      id,
      replayOf(session),
      seq,
      {
        altScreen: !!session.altScreen,
        plain: isShell(session),
        cols: session.pty?.cols ?? null,
        rows: session.pty?.rows ?? null,
      },
    ],
  });
}

function subscribe(session: FanoutSession, sessionId: string, client: FanoutClient): void {
  session.remoteSubscribers?.add({ client, sessionId, pending: [], timer: null });
  if (!client.attached) client.attached = new Set();
  client.attached.add(session);
}

interface Timers {
  setTimer: (callback: () => void, ms: number) => Timer;
  clearTimer: ClearTimer;
}

/** Call for every PTY chunk, right after it goes to the window. */
function feedRing({ setTimer, clearTimer }: Timers, session: FanoutSession, data: string): void {
  session.outputSeq = (session.outputSeq || 0) + data.length;
  const { remoteRing: ring, remoteSubscribers: subscribers } = session; // attach() makes both
  if (!ring || !subscribers) return;
  ring.chunks.push({ start: session.outputSeq - data.length, data });
  ring.bytes += data.length;
  trimRing(ring);
  for (const sub of subscribers) {
    sub.pending.push(data);
    if (!sub.timer) sub.timer = setTimer(() => flush(clearTimer, session, sub), sub.client.batchMs ?? BATCH_MS);
  }
}

export function createTerminalFanout({ setTimer = setTimeout, clearTimer = clearTimeout }: { setTimer?: (callback: () => void, ms: number) => Timer; clearTimer?: (timer: Timer) => void } = {}): TerminalFanout {
  /**
   * Start sending a session's output to a client. With `sinceSeq` the client
   * gets what it missed since that position, if it is still in the ring;
   * otherwise a terminal-reset with the full replay. Returns the position the
   * client is at afterwards.
   */
  function attach(session: FanoutSession, sessionId: string, client: FanoutClient, sinceSeq: number | null = null): { seq: number } {
    if (!session.remoteRing) session.remoteRing = { chunks: [], bytes: 0, startSeq: session.outputSeq || 0 };
    if (!session.remoteSubscribers) session.remoteSubscribers = new Set();
    detach(clearTimer, session, client);
    const seq = session.outputSeq || 0;
    sendStart(session, session.remoteRing, client, { id: idOf(session, sessionId), sinceSeq });
    subscribe(session, sessionId, client);
    return { seq };
  }

  /**
   * The PTY changed size. Attached clients get what was queued first, then
   * the new size, so they lay the output out at the width it was written for.
   */
  function resized(session: FanoutSession, cols: number, rows: number): void {
    for (const sub of session.remoteSubscribers || []) {
      if (sub.timer) {
        clearTimer(sub.timer);
        flush(clearTimer, session, sub);
      }
      sub.client.send({ event: 'terminal-size', args: [idOf(session, sub.sessionId), cols, rows] });
    }
  }

  /** A client went away: stop everything it was attached to. */
  function detachClient(client: FanoutClient): void {
    for (const session of [...(client.attached || [])]) detach(clearTimer, session, client);
  }

  return {
    feed: (session, data) => feedRing({ setTimer, clearTimer }, session, data),
    attach,
    detach: (session, client) => detach(clearTimer, session, client),
    detachClient,
    resized,
  };
}
