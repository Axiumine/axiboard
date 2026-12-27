// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The listening side of the remote-access server: one HTTP server on every
// interface, the WebSocket server that takes its upgrades, and the heartbeat
// that drops the phones that stopped answering. They are made together by
// start() and closed together by stop(), so a stop always closes and clears
// everything it made, and a heartbeat only ever reads the server it was made
// for. What a connection may do once it is accepted is remote-server.ts's.

import http from 'http';

import type { Duplex } from 'stream';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { listeningPort } from './listening-port';

const HEARTBEAT_MS = 30_000;

/** Whether a connection's address is this computer's, as that of one that comes through a tunnel is. */
export const isLoopback = (address: string | undefined): boolean => address !== undefined && /^(?:::1|(?:::ffff:)?127\.0\.0\.1)$/.test(address);

/** Answers a request that asks for no WebSocket; false when it is not for it (external/entry.ts). */
export type WebHandler = (req: http.IncomingMessage, res: http.ServerResponse) => boolean;

export type Socket = WebSocket & { isAlive?: boolean };

interface Logger {
  error(...args: unknown[]): void;
}

/** What start() answers: the port it listens on, or why it cannot. */
export type Started = { port: number } | { error: string };

interface ListenerOptions {
  log: Logger;
  maxPayload: number;
  /** Whether an upgrade request may become a WebSocket. When it may not, this answers the request itself. */
  admit: (req: http.IncomingMessage, socket: Duplex) => boolean;
  onConnection: (ws: Socket, req: http.IncomingMessage) => void;
  web?: WebHandler;
  heartbeatMs?: number;
}

/** A server that is starting or listening. */
interface Running {
  server: http.Server;
  wss: WebSocketServer;
  /** What is made once it listens, kept here so that closing it reaches it. */
  live: { heartbeat: ReturnType<typeof setInterval> | undefined };
  /** Never rejects. */
  started: Promise<Started>;
}

/** Ends the connections that did not answer the last ping, and pings the others. */
function beat(sockets: Iterable<Socket, unknown, unknown>): void {
  for (const ws of sockets) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    try {
      ws.ping();
    } catch {
      /* a socket that cannot be pinged is dropped at the next beat */
    }
  }
}

function notFound(_req: http.IncomingMessage, res: http.ServerResponse): void {
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found\n');
}

/** The HTTP side: what `web` answers, and nothing else. */
function webServer(web: WebHandler): http.Server {
  const onRequest = (req: http.IncomingMessage, res: http.ServerResponse): void => {
    if (!web(req, res)) notFound(req, res);
  };
  const server = http.createServer(onRequest);
  // By default, Node drops the headers after the first 1000 or so, and an Origin among them would not be seen.
  server.maxHeadersCount = 0;
  // Node would answer a request with an Expect by itself, before any check.
  server.on('checkContinue', onRequest);
  server.on('checkExpectation', onRequest);
  return server;
}

/**
 * Listen on `port`. `failed` is told when it could not, so that the owner
 * forgets it. A fault after it listens (running out of file handles when a
 * connection comes in, say) leaves the server listening: it is logged, once
 * for each message, and not taken for the end of the server.
 */
function open(port: number, { log, maxPayload, admit, onConnection, web = () => false, heartbeatMs = HEARTBEAT_MS }: ListenerOptions, failed: () => void): Running {
  const server = webServer(web);
  const wss = new WebSocketServer({ noServer: true, maxPayload });
  const live: Running['live'] = { heartbeat: undefined };
  wss.on('connection', onConnection);
  server.on('upgrade', (req, socket, head) => {
    if (admit(req, socket)) wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });
  const started = new Promise<Started>((resolve) => {
    let listening = false;
    let lastFault = '';
    server.on('error', (err: NodeJS.ErrnoException) => {
      if (listening) {
        if (err.message !== lastFault) log.error(`[remote] the server reported an error and goes on: ${err.message}`);
        lastFault = err.message;
        return;
      }
      failed();
      resolve({ error: err.code === 'EADDRINUSE' ? `Port ${port} is already in use` : err.message });
    });
    server.listen(port, '0.0.0.0', () => {
      listening = true;
      live.heartbeat = setInterval(() => beat(wss.clients), heartbeatMs);
      resolve({ port: listeningPort(server) });
    });
  });
  return { server, wss, live, started };
}

/** Close what `run` made, once it has finished starting: the heartbeat, every socket, the server. */
async function close({ server, wss, live, started }: Running): Promise<boolean> {
  const result = await started;
  clearInterval(live.heartbeat);
  for (const ws of wss.clients) {
    try {
      ws.terminate();
    } catch {
      /* it is closing already */
    }
  }
  if ('error' in result) return false;
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  return true;
}

export function createListener(options: ListenerOptions) {
  let current: Running | null = null;
  return {
    /** Listen, or answer what the server that is listening already (or is starting) answers. */
    start(port: number): Promise<Started> {
      if (!current) {
        const run: Running = open(port, options, () => {
          if (current === run) current = null;
        });
        current = run;
      }
      return current.started;
    },
    /** Close whatever is open, also while it starts. Resolves whether a server was listening. */
    stop(): Promise<boolean> {
      const run = current;
      current = null;
      return run ? close(run) : Promise.resolve(false);
    },
  };
}
