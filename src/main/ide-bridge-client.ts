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
import { createConnection } from './ide-bridge-connection';
import { createOpenings } from './ide-bridge-opening';
import { bridgeFiles, controlAddress } from './ide-bridge-protocol';
import type { BridgeServerInfo, RpcError } from './ide-bridge-protocol';
import { createReach } from './ide-bridge-reach';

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
  platform?: string | undefined;
  /** How long a bridge just started may take to listen. */
  startTimeoutMs?: number;
  /** How long `open` waits for its port. */
  openTimeoutMs?: number;
}

/** The connection to the bridge, which hands on to the app what the bridge says. */
function connectionOf(opts: BridgeClientOptions, infoFile: string, openings: ReturnType<typeof createOpenings>) {
  const startTimeoutMs = opts.startTimeoutMs ?? 8_000;
  const reach = createReach({
    infoFile,
    address: controlAddress(opts.dataDir, opts.platform),
    platform: opts.platform,
    startTimeoutMs,
    spawnBridge: () => {
      opts.spawnBridge();
    },
  });
  return createConnection({
    version: opts.version,
    log: opts.log,
    reach,
    openings,
    onCall: (key, callId, name, args) => {
      opts.onCall(key, callId, name, args);
    },
    onWelcome:
      opts.onWelcome &&
      ((servers) => {
        opts.onWelcome?.(servers);
      }),
    onCli:
      opts.onCli &&
      ((key, connected) => {
        opts.onCli?.(key, connected);
      }),
  });
}

export function createIdeBridgeClient(opts: BridgeClientOptions) {
  const files = bridgeFiles(opts.dataDir);
  const openings = createOpenings(opts.openTimeoutMs ?? 10_000);
  const connection = connectionOf(opts, files.info, openings);
  const { connect, send } = connection;
  let nextRid = 0;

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
    mayHaveServers: () => connection.isConnected() || fs.existsSync(files.info) || fs.existsSync(files.state),
    /** Connected now, or after the attempt in progress. */
    ready: connect,
    isConnected: connection.isConnected,
    servers: (): BridgeServerInfo[] => connection.servers(),
    /** A server for a session: resolves its port. */
    async open(key: string, folders: string[], basePort: number): Promise<number> {
      if (!(await connect())) throw new Error('The IDE bridge is not running');
      const rid = ++nextRid;
      return openings.wait(rid, () => send({ t: 'open', rid, key, folders, basePort }));
    },
    close(key: string): void {
      send({ t: 'close', key });
    },
    reply(key: string, callId: number, answer: { result?: unknown; error?: RpcError }): void {
      send({ t: 'reply', key, callId, ...answer });
    },
    /** The app quits: let go of the bridge, which keeps what it has. */
    disconnect: connection.disconnect,
  };
}
