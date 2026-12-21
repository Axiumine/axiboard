// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's side of the IDE bridge (ide-bridge-server.ts): it connects to the
// bridge of its data folder, or starts one, and proves itself with the secret
// the bridge wrote. A bridge of another version hands its servers over to a
// new one (same ports, same tokens): the CLIs see their connection drop for a
// moment and come back, well within the seconds Claude waits.
//
// If the bridge goes away, it is started again, and it opens the servers it
// had saved; the calls that wait come again after the welcome.
import fs from 'node:fs';
import net from 'node:net';
import { isRecord } from '../common/unknown-values';
import { isFromBridge, type FromBridge } from './ide-bridge-incoming';
import { BRIDGE_PROTOCOL, bridgeFiles, controlAddress, line, lineReader } from './ide-bridge-protocol';
import type { AppMessage, BridgeInfo, BridgeMessage, BridgeServerInfo, RpcError } from './ide-bridge-protocol';

type Welcome = Extract<BridgeMessage, { t: 'welcome' }>;

export interface BridgeClientLog {
  info(message: string): void;
  error(message: string, err?: unknown): void;
}

export interface BridgeClientOptions {
  dataDir: string;
  /** The app's version: a bridge of another one is replaced. */
  version: string;
  /** Start a bridge process for this data folder. */
  spawnBridge(): void;
  log: BridgeClientLog;
  /** A tool call of a session's CLI, to answer with reply(). */
  onCall(key: string, callId: number, name: string, args: Record<string, unknown>): void;
  /** Connected to a bridge: the servers it has (the calls that wait come right after). */
  onWelcome?(servers: BridgeServerInfo[]): void;
  /** A session's CLI connected or went. */
  onCli?(key: string, connected: boolean): void;
  platform?: string;
  /** How long a bridge just started may take to listen. */
  startTimeoutMs?: number;
  /** How long `open` waits for its port. */
  openTimeoutMs?: number;
}

/** Attempts in a row before it stops trying by itself. */
const MAX_RETRIES = 6;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createIdeBridgeClient(opts: BridgeClientOptions) {
  const { log } = opts;
  const files = bridgeFiles(opts.dataDir);
  const address = controlAddress(opts.dataDir, opts.platform);
  const startTimeoutMs = opts.startTimeoutMs ?? 8_000;
  const openTimeoutMs = opts.openTimeoutMs ?? 10_000;

  let socket: net.Socket | null = null;
  let welcome: Welcome | null = null;
  let connecting: Promise<boolean> | null = null;
  let stopped = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retries = 0;
  let nextRid = 0;
  const opening = new Map<number, { resolve(port: number): void; reject(err: Error): void; timer: ReturnType<typeof setTimeout> }>();

  function readInfo(): BridgeInfo | null {
    try {
      const info = JSON.parse(fs.readFileSync(files.info, 'utf8')) as BridgeInfo;
      return info && typeof info.secret === 'string' ? info : null;
    } catch {
      return null;
    }
  }

  /** A socket file someone else made (in a shared folder such as /tmp) is not this user's bridge: no secret goes there. */
  function ownSocket(): boolean {
    if ((opts.platform ?? process.platform) === 'win32' || typeof process.getuid !== 'function') return true;
    try {
      return fs.statSync(address).uid === process.getuid();
    } catch {
      return false;
    }
  }

  function tryConnect(): Promise<net.Socket | null> {
    if (!ownSocket()) return Promise.resolve(null);
    return new Promise((resolve) => {
      const s = net.connect(address);
      s.once('connect', () => { s.removeAllListeners('error'); s.on('error', () => {}); resolve(s); });
      s.once('error', () => { s.destroy(); resolve(null); });
    });
  }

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

  function dispatch(message: FromBridge): void {
    switch (message.t) {
      case 'opened':
      case 'failed': {
        const waiting = opening.get(message.rid);
        if (!waiting) return;
        opening.delete(message.rid);
        clearTimeout(waiting.timer);
        if (message.t === 'opened') waiting.resolve(message.port);
        else waiting.reject(new Error(message.error));
        return;
      }
      case 'call':
        opts.onCall(message.key, message.callId, message.name, isRecord(message.args) ? message.args : {});
        return;
      case 'cli':
        opts.onCli?.(message.key, message.connected);
    }
  }

  /** The messages a connection brought after its welcome, until it is taken (or dropped, for a bridge that hands over). */
  interface Inbox { queued: FromBridge[]; live: boolean }

  /** Say hello on `s` and wait for the welcome; what comes after it waits in `inbox`. */
  function handshake(s: net.Socket, secret: string, inbox: Inbox): Promise<Welcome | null> {
    return new Promise((resolve) => {
      let got: Welcome | null = null;
      const timer = setTimeout(() => { if (!got) { s.destroy(); resolve(null); } }, 5_000);
      const read = lineReader((raw) => {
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
      }, () => s.destroy());
      s.on('data', read);
      s.once('close', () => {
        clearTimeout(timer);
        if (!got) resolve(null);
      });
      s.write(line({ t: 'hello', secret, protocol: BRIDGE_PROTOCOL, version: opts.version }));
    });
  }

  function onClosed(s: net.Socket): void {
    if (s !== socket) return;
    socket = null;
    welcome = null;
    for (const [rid, waiting] of opening) {
      clearTimeout(waiting.timer);
      waiting.reject(new Error('The IDE bridge went away'));
      opening.delete(rid);
    }
    if (stopped) return;
    log.error('[ide-bridge] the bridge went away; starting it again');
    scheduleRetry();
  }

  function scheduleRetry(): void {
    if (stopped || retryTimer) return;
    // A bridge that cannot start is not started forever: the next server asked for tries again.
    if (retries >= MAX_RETRIES) {
      log.error('[ide-bridge] giving up until a session asks for a server');
      retries = 0;
      return;
    }
    const delay = Math.min(30_000, 500 * 2 ** retries);
    retries++;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connect();
    }, delay);
  }

  /** Use this socket from now on: the servers first, then the calls that came with the welcome. */
  function adopt(s: net.Socket, w: Welcome, inbox: Inbox): void {
    socket = s;
    welcome = w;
    retries = 0;
    s.once('close', () => onClosed(s));
    opts.onWelcome?.(w.servers);
    inbox.live = true;
    for (const message of inbox.queued.splice(0)) dispatch(message);
  }

  function startBridge(): Promise<net.Socket | null> {
    opts.spawnBridge();
    return waitForBridge();
  }

  async function connectOnce(): Promise<boolean> {
    const s = await tryConnect() ?? await startBridge();
    if (!s || stopped) { s?.destroy(); return false; }
    const info = readInfo();
    if (!info) { s.destroy(); return false; }
    const inbox: Inbox = { queued: [], live: false };
    const w = await handshake(s, info.secret, inbox);
    if (!w) return false;
    if (w.protocol === BRIDGE_PROTOCOL && w.version === opts.version) {
      adopt(s, w, inbox);
      log.info(`[ide-bridge] connected (bridge pid ${w.pid}, ${w.servers.length} server(s))`);
      return true;
    }
    // Another version: it hands its servers over to a bridge of ours.
    log.info(`[ide-bridge] replacing the bridge of ${w.version} (protocol ${w.protocol})`);
    s.write(line({ t: 'shutdown', handover: true }));
    await new Promise<void>((resolve) => { if (s.destroyed) resolve(); else s.once('close', () => resolve()); });
    await waitUntilGone();
    const next = await startBridge();
    if (!next || stopped) { next?.destroy(); return false; }
    const nextInfo = readInfo();
    if (!nextInfo) { next.destroy(); return false; }
    const nextInbox: Inbox = { queued: [], live: false };
    const nw = await handshake(next, nextInfo.secret, nextInbox);
    if (!nw) return false;
    adopt(next, nw, nextInbox);
    log.info(`[ide-bridge] connected to the new bridge (pid ${nw.pid}, ${nw.servers.length} server(s))`);
    return true;
  }

  /** Connected, or the reason it is not after trying once (then it tries again by itself). */
  function connect(): Promise<boolean> {
    if (socket && welcome) return Promise.resolve(true);
    connecting ??= connectOnce().catch((err: unknown) => {
      log.error('[ide-bridge] could not connect', err);
      return false;
    }).then((ok) => {
      connecting = null;
      if (!ok && !stopped) scheduleRetry();
      return ok;
    });
    return connecting;
  }

  function send(message: AppMessage): boolean {
    if (!socket || !welcome || socket.destroyed) return false;
    socket.write(line(message));
    return true;
  }

  return {
    /** Connect (starting a bridge if none runs). Resolves whether it is connected. */
    start: connect,
    /**
     * At the app's start: connect only when a bridge runs or left servers to
     * open again; otherwise the first server asked for starts one.
     */
    startIfNeeded(): Promise<boolean> {
      if (!fs.existsSync(files.info) && !fs.existsSync(files.state)) return Promise.resolve(false);
      return connect();
    },
    /** Whether a bridge may have servers: it runs, or it left some to open again. */
    mayHaveServers: () => !!(socket && welcome) || fs.existsSync(files.info) || fs.existsSync(files.state),
    /** Connected now, or after the attempt in progress. */
    ready: connect,
    isConnected: () => !!(socket && welcome),
    /** The servers the bridge had when this connected to it. */
    servers: (): BridgeServerInfo[] => welcome?.servers ?? [],
    /** A server for a session: resolves its port. */
    async open(key: string, folders: string[], basePort: number): Promise<number> {
      if (!(await connect())) throw new Error('The IDE bridge is not running');
      const rid = ++nextRid;
      return new Promise<number>((resolve, reject) => {
        const timer = setTimeout(() => {
          opening.delete(rid);
          reject(new Error('The IDE bridge did not answer'));
        }, openTimeoutMs);
        opening.set(rid, { resolve, reject, timer });
        if (!send({ t: 'open', rid, key, folders, basePort })) {
          clearTimeout(timer);
          opening.delete(rid);
          reject(new Error('The IDE bridge is not connected'));
        }
      });
    },
    close(key: string): void {
      send({ t: 'close', key });
    },
    reply(key: string, callId: number, answer: { result?: unknown; error?: RpcError }): void {
      send({ t: 'reply', key, callId, ...answer });
    },
    /** The app quits: let go of the bridge, which keeps what it has. */
    disconnect(): void {
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
      const s = socket;
      socket = null;
      welcome = null;
      s?.end();
    },
  };
}
