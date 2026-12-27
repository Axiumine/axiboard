// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Finding the IDE bridge of a data folder, or starting one, and saying hello to it (ide-bridge-client.ts).
import fs from 'node:fs';
import net from 'node:net';
import { isFromBridge, type FromBridge } from './ide-bridge-incoming';
import { BRIDGE_PROTOCOL, line, lineReader } from './ide-bridge-protocol';
import type { BridgeInfo, BridgeMessage } from './ide-bridge-protocol';

export type Welcome = Extract<BridgeMessage, { t: 'welcome' }>;

/** The messages a connection brought after its welcome, until it is taken (or dropped, for a bridge that hands over). */
export interface Inbox {
  queued: FromBridge[];
  live: boolean;
}

export interface ReachSettings {
  infoFile: string;
  address: string;
  platform: string | undefined;
  startTimeoutMs: number;
  spawnBridge: () => void;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A socket file someone else made (in a shared folder such as /tmp) is not this user's bridge: no secret goes there. */
function ownSocket(address: string, platform: string | undefined): boolean {
  if ((platform ?? process.platform) === 'win32' || typeof process.getuid !== 'function') return true;
  try {
    return fs.statSync(address).uid === process.getuid();
  } catch {
    return false;
  }
}

/** A connection to the bridge of the address; null when none is made. */
function connectTo(address: string, platform: string | undefined): Promise<net.Socket | null> {
  if (!ownSocket(address, platform)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const s = net.connect(address);
    s.once('connect', () => {
      s.removeAllListeners('error');
      s.on('error', () => {});
      resolve(s);
    });
    s.once('error', () => {
      s.destroy();
      resolve(null);
    });
  });
}

export function createReach({ infoFile, address, platform, startTimeoutMs, spawnBridge }: ReachSettings) {
  function readInfo(): BridgeInfo | null {
    try {
      const info = JSON.parse(fs.readFileSync(infoFile, 'utf8')) as BridgeInfo | null;
      return info && typeof info.secret === 'string' ? info : null;
    } catch {
      return null;
    }
  }

  const tryConnect = (): Promise<net.Socket | null> => connectTo(address, platform);

  /** A bridge that answers, waiting for one just started; null after the timeout. */
  async function waitForBridge(): Promise<net.Socket | null> {
    const until = Date.now() + startTimeoutMs;
    while (Date.now() < until) {
      if (readInfo()) {
        const s = await tryConnect();
        if (s) return s;
      }
      await sleep(100);
    }
    return null;
  }

  /** Until nothing listens on the address any more (a bridge that hands over). */
  async function waitUntilGone(): Promise<void> {
    const until = Date.now() + startTimeoutMs;
    while (Date.now() < until) {
      const s = await tryConnect();
      if (!s) return;
      s.destroy();
      await sleep(50);
    }
  }

  function startBridge(): Promise<net.Socket | null> {
    spawnBridge();
    return waitForBridge();
  }

  return { readInfo, tryConnect, startBridge, waitUntilGone };
}

export type Reach = ReturnType<typeof createReach>;

export interface Hello {
  secret: string;
  /** The app's version. */
  version: string;
  inbox: Inbox;
  dispatch: (message: FromBridge) => void;
}

/** Say hello on `s` and wait for the welcome; what comes after it waits in `inbox`. */
export function handshake(s: net.Socket, { secret, version, inbox, dispatch }: Hello): Promise<Welcome | null> {
  return new Promise((resolve) => {
    let got: Welcome | null = null;
    const timer = setTimeout(() => {
      if (!got) {
        s.destroy();
        resolve(null);
      }
    }, 5_000);
    const read = lineReader(
      (raw) => {
        if (!isFromBridge(raw)) return;
        if (!got) {
          if (raw.t !== 'welcome') return;
          got = raw;
          clearTimeout(timer);
          resolve(raw);
          return;
        }
        if (inbox.live) dispatch(raw);
        else inbox.queued.push(raw);
      },
      () => s.destroy(),
    );
    s.on('data', read);
    s.once('close', () => {
      clearTimeout(timer);
      if (!got) resolve(null);
    });
    s.write(line({ t: 'hello', secret, protocol: BRIDGE_PROTOCOL, version }));
  });
}
