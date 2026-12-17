// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a connection to the remote-access server may cost before it has shown
// who it is. Anyone on the network can open one, so until the handshake is
// done it gets small limits; the limits of a phone that is known (the size of
// a frame, in remote-server.ts) are not these.
//
//   - Time: 10 seconds to finish the handshake. A hello and a proof take two
//     round trips, a few seconds at the worst on a phone's data link.
//   - Size: 8 KiB in all, whatever the frames. A hello is about 200 bytes, a
//     proof about 350, a name for the pairing at most 80 characters: with the
//     frames' own bytes, under 1 KiB. Past 8 KiB the connection is cut at the
//     first chunk that crosses it, before the 16 MiB a known phone may send is
//     read into memory.
//   - Number: 64 connections at once that have not finished, 16 for each
//     address. Each phone or computer on the network has an address of its
//     own, and finishing takes about a second: 16 from one address is far above
//     what a phone, or the windows of Axiboard Remote, open at once, even all
//     of them reconnecting after this computer restarted. A tunnel (Cloudflare,
//     ngrok) brings every phone from the Internet in through this computer's
//     own address, and only behind the access key: that address is held to the
//     total alone, or all of a household's phones there would share 16.

import type { Duplex } from 'stream';

export const HANDSHAKE_TIMEOUT_MS = 10_000;
const MAX_BYTES_BEFORE_HANDSHAKE = 8 * 1024;
const MAX_BEFORE_HANDSHAKE = 64;
const MAX_BEFORE_HANDSHAKE_PER_ADDRESS = 16;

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
    const left = (perAddress.get(entry.address) as number) - 1;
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
