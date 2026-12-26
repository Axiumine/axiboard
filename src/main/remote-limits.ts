// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a connection to the remote-access server may cost before it has shown
// who it is, and how far behind a phone that is known may fall. Anyone on the
// network can open a connection, so until the handshake is done it gets small
// limits; the limits of a phone that is known (the size of a frame, in
// remote-server.ts) are not these.
//
//   - Time: 10 seconds to finish the handshake. A hello and a proof take two
//     round trips, a few seconds at the worst on a phone's data link.
//   - Size: 8 KiB in all, whatever the frames. A hello is about 200 bytes, a
//     proof about 350, a name for the pairing at most 80 characters: with the
//     frames' own bytes, under 1 KiB. Past 8 KiB the connection is cut at the
//     first chunk that crosses it, before the 16 MiB a known phone may send is
//     read into memory.
//   - Number: 64 connections at once that have not finished, 8 for each
//     address. Each phone or computer on the network has an address of its
//     own, and finishing takes about a second: a household's phones, and the
//     windows of Axiboard Remote on its computers, each open one or two at a
//     time, so 8 from one address is enough even when all of them reconnect
//     after this computer restarted. Fewer than that is better, not worse: a
//     connection that stalls is cut when its time is up (see below) and its
//     place is free at once, so the address that holds 8 places keeps them for
//     10 seconds at the most. A tunnel (Cloudflare, ngrok) brings every phone
//     from the Internet in through this computer's own address, and only behind
//     the access key: that address is held to the total alone, or all of a
//     household's phones there would share 8.
//   - Ending: a connection that fails before the handshake is done is cut at
//     once and its place is free at once. A phone that needs to know why (the
//     close codes it acts on: it is not known, it was revoked, the pairing
//     failed) is sent the close frame first, and the connection is cut a
//     second after at the most: a polite close waits 30 seconds for a peer that
//     never answers, and 8 such peers would keep a whole address out.
//   - Behind: a phone that does not read leaves what is sent to it in memory,
//     here, and in the system's buffers. Past 1 MiB waiting, the events that
//     the phone can ask for again are left out: only 'task-output', which no
//     screen of the phone builds from the events (the task's log is read again
//     with get-task-run every two seconds while it is open). Every other event
//     is a change that the phone would never know it missed, so it is sent.
//     Past 16 MiB, the most a frame may be, the connection ends when the
//     phone has read nothing for 30 seconds (what waits has not gone down),
//     and the phone reconnects and reads everything again. The answers a
//     phone asks for when it connects can wait past 16 MiB on a slow link
//     (a tunnel): cutting it then only made it connect and ask again, every
//     few seconds, with the computer busy making the answers each time.
//     Past 64 MiB it ends at once, so memory stays bounded. The output of a
//     terminal has a limit of its own (terminal-fanout.ts).
//   - A conversation: 4 MiB of it in one answer, half of what the window gets
//     (transcript-reader.ts). A device gets an answer whole or not at all,
//     and meanwhile nothing else reaches it: 8 MiB take more than the 15
//     seconds the app gives its check of the connection (connection.ts) on
//     a link under 4.5 Mbit/s, and it would give up on one that works. The
//     rest is under the earlier messages.

import type { Duplex } from 'stream';
import type { WebSocket } from 'ws';

export const HANDSHAKE_TIMEOUT_MS = 10_000;
const MAX_BYTES_BEFORE_HANDSHAKE = 8 * 1024;
const MAX_BEFORE_HANDSHAKE = 64;
const MAX_BEFORE_HANDSHAKE_PER_ADDRESS = 8;
const CLOSE_FRAME_WAIT_MS = 1000;
const REREAD_ONLY_BEHIND_BYTES = 1024 * 1024;
const END_BEHIND_BYTES = 16 * 1024 * 1024;
const END_BEHIND_STALLED_MS = 30_000;
const END_ANYWAY_BYTES = 64 * 1024 * 1024;
/** The most the entries of a conversation hold in one answer to a device. */
export const DEVICE_ANSWER_BYTES = 4 * 1024 * 1024;
const EVENTS_READ_AGAIN = new Set(['task-output']);

interface Logger {
  warn(...args: unknown[]): void;
}

interface Waiting {
  address: string;
  bytes: number;
  onData: (chunk: Buffer | string) => void;
  onClose: () => void;
}

/**
 * The connections that have not finished their handshake. `enter` counts one
 * (false when there are too many: the caller turns it away) and cuts it if it
 * sends more than the size above; `leave` forgets it when it is known, and it
 * is forgotten when it closes. `sharedAddress` says which addresses many phones
 * come from at once (the tunnels'), and they are held to the total only.
 */
export function createPreAuthGate({ log, sharedAddress, maxTotal = MAX_BEFORE_HANDSHAKE, maxPerAddress = MAX_BEFORE_HANDSHAKE_PER_ADDRESS, maxBytes = MAX_BYTES_BEFORE_HANDSHAKE }: {
  log: Logger;
  sharedAddress: (address: string) => boolean;
  maxTotal?: number;
  maxPerAddress?: number;
  maxBytes?: number;
}) {
  const waiting = new Map<Duplex, Waiting>();
  const perAddress = new Map<string, number>();

  function leave(socket: Duplex): void {
    const entry = waiting.get(socket);
    if (!entry) return;
    waiting.delete(socket);
    socket.off('data', entry.onData);
    socket.off('close', entry.onClose);
    const left = Number(perAddress.get(entry.address)) - 1;
    if (left) perAddress.set(entry.address, left);
    else perAddress.delete(entry.address);
  }

  function enter(socket: Duplex, remoteAddress: string | undefined): boolean {
    const address = remoteAddress ?? 'unknown';
    const sameAddress = perAddress.get(address) ?? 0;
    if (waiting.size >= maxTotal || (sameAddress >= maxPerAddress && !sharedAddress(address))) return false;
    const entry: Waiting = {
      address,
      bytes: 0,
      onData: (chunk) => {
        entry.bytes += chunk.length;
        if (entry.bytes <= maxBytes) return;
        log.warn(`[remote] ${address}: more than ${maxBytes} bytes before the handshake`);
        socket.destroy();
      },
      onClose: () => leave(socket),
    };
    waiting.set(socket, entry);
    perAddress.set(address, sameAddress + 1);
    socket.on('data', entry.onData);
    socket.on('close', entry.onClose);
    return true;
  }

  return { enter, leave };
}

/** Whether an event for a phone that has `waiting` bytes still to receive is sent or left out (it can ask for it again). */
export function backlogVerdict(event: string, waiting: number): 'send' | 'skip' {
  return waiting > REREAD_ONLY_BEHIND_BYTES && EVENTS_READ_AGAIN.has(event) ? 'skip' : 'send';
}

/**
 * What to do with the events of one phone, as what waits for it goes: send each, leave it out, or end the
 * connection. Past 16 MiB it ends when the least that waited has not gone down for 30 seconds, past 64 MiB at once.
 */
export function createBacklog(now: () => number): (event: string, waiting: number) => 'send' | 'skip' | 'close' {
  let least = Infinity;
  let readAt = 0;
  return (event, waiting) => {
    if (waiting <= END_BEHIND_BYTES) {
      least = Infinity;
      return backlogVerdict(event, waiting);
    }
    if (waiting > END_ANYWAY_BYTES) return 'close';
    if (waiting < least) {
      least = waiting;
      readAt = now();
    }
    return now() - readAt >= END_BEHIND_STALLED_MS ? 'close' : backlogVerdict(event, waiting);
  };
}

/**
 * End a connection that has not finished its handshake, and with it its place in the gate. With a `frame` the close
 * frame is sent first, and the connection is cut a second later if the peer has not closed it by then; without one it
 * is cut at once.
 */
export function endUnfinished(ws: Pick<WebSocket, 'close' | 'terminate' | 'once'>, frame: { code: number; reason: string } | null): void {
  if (frame) {
    try {
      ws.close(frame.code, frame.reason);
      const timer = setTimeout(() => ws.terminate(), CLOSE_FRAME_WAIT_MS);
      ws.once('close', () => clearTimeout(timer));
      return;
    } catch {
      // A frame that cannot be made (a reason that is too long) is not worth waiting for either.
    }
  }
  ws.terminate();
}
