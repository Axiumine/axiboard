// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The IDE servers of the bridge (ide-bridge-server.ts), one for each session.
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { codeOf } from '../common/unknown-values';
import { HOST, text } from './ide-bridge-base';
import type { BridgeLog, Server } from './ide-bridge-base';
import { answer, type CliSide } from './ide-bridge-cli';
import { PORT_SPAN, type BridgeServerInfo, type SavedServer } from './ide-bridge-protocol';
import type { BridgeStore } from './ide-bridge-store';
import { listeningPort } from './listening-port';

/** Listen on `port` (0: any free one); resolves the server, or rejects with the error. */
function listenWs(port: number): Promise<WebSocketServer> {
  return new Promise((resolve, reject) => {
    const wss = new WebSocketServer({
      port,
      host: HOST,
      handleProtocols: (protocols) => (protocols.has('mcp') ? 'mcp' : false),
    });
    const onError = (err: Error) => {
      wss.off('listening', onListening);
      try {
        wss.close();
      } catch {
        /* It never listened. */
      }
      reject(err);
    };
    const onListening = () => {
      wss.off('error', onError);
      resolve(wss);
    };
    wss.once('error', onError);
    wss.once('listening', onListening);
  });
}

/** Open a server on the first of `ports` that is free. */
async function openOnOneOf(saved: SavedServer, ports: number[]): Promise<Server> {
  let lastError: unknown = null;
  for (const port of ports) {
    try {
      const wss = await listenWs(port);
      return { ...saved, port: listeningPort(wss), wss, ws: null, calls: new Map() };
    } catch (err) {
      lastError = err;
      const code = codeOf(err);
      if (code !== 'EADDRINUSE' && code !== 'EACCES') throw err;
    }
  }
  throw lastError; // `ports` is never empty (candidatePorts ends with 0), so every path here has failed once
}

type ServerList = Map<string, Server>;

/**
 * Close a server. Its session has ended, and its diffs are closed as tabs
 * are; on a handover nothing is answered (the CLI asks the next bridge
 * again) and the lock file stays.
 */
function closeServer({ servers, store }: { servers: ServerList; store: BridgeStore }, server: Server, { handover }: { handover: boolean }): void {
  servers.delete(server.key);
  if (!handover) for (const callId of [...server.calls.keys()]) answer(server, callId, { result: text('TAB_CLOSED') });
  server.calls.clear();
  if (server.ws) {
    try {
      server.ws.terminate();
    } catch {
      /* It is gone already. */
    }
  }
  for (const client of server.wss.clients) {
    try {
      client.terminate();
    } catch {
      /* It is gone already. */
    }
  }
  try {
    server.wss.close();
  } catch {
    /* It is closed already. */
  }
  if (!handover) store.removeLock(server);
}

/** The ports a new server tries: from the base one up, those this bridge does not use; then any. */
function candidatePorts(servers: ServerList, basePort: unknown): number[] {
  const used = new Set([...servers.values()].map((s) => s.port));
  const ports: number[] = [];
  if (typeof basePort === 'number' && Number.isInteger(basePort) && basePort >= 1024 && basePort <= 65535) {
    for (let port = basePort; port < Math.min(65536, basePort + PORT_SPAN); port++) if (!used.has(port)) ports.push(port);
  }
  // Any free port can still be refused, when the system hands one out to two that ask at once: it is asked again.
  ports.push(0, 0, 0);
  return ports;
}

// Without its lock file no CLI finds the server: it does not stay open.
function writeLockOrClose(store: BridgeStore, server: Server): void {
  try {
    store.writeLock(server);
  } catch (err) {
    try {
      server.wss.close();
    } catch {
      /* The first error is the one that counts. */
    }
    throw err;
  }
}

export interface ServersDeps {
  cli: CliSide;
  store: BridgeStore;
  log: BridgeLog;
}

export function createServers({ cli, store, log }: ServersDeps) {
  const servers: ServerList = new Map();

  async function open(saved: SavedServer, ports: number[]): Promise<Server> {
    const server = await openOnOneOf(saved, ports);
    cli.wire(server);
    return server;
  }

  const save = (): void => {
    store.save([...servers.values()]);
  };

  /** A server for a new session, with a token of its own. */
  async function add(key: string, folders: string[], basePort: unknown): Promise<Server> {
    const server = await open({ key, port: 0, token: crypto.randomUUID(), folders }, candidatePorts(servers, basePort));
    writeLockOrClose(store, server);
    servers.set(server.key, server);
    save();
    return server;
  }

  /** Open again the servers a former bridge kept, on their ports. */
  async function reopen(kept: SavedServer[]): Promise<void> {
    for (const saved of kept) {
      try {
        const server = await open(saved, [saved.port]);
        servers.set(server.key, server);
        store.writeLock(server);
      } catch (err) {
        log.error(`could not open port ${saved.port} again`, err);
        store.removeLock(saved);
      }
    }
    save();
  }

  const close = (server: Server, how: { handover: boolean }): void => {
    closeServer({ servers, store }, server, how);
  };
  const list = (): BridgeServerInfo[] => [...servers.values()].map((s) => ({ key: s.key, port: s.port, folders: s.folders, connected: !!s.ws }));

  return { servers, add, reopen, close, save, list };
}

export type Servers = ReturnType<typeof createServers>;
