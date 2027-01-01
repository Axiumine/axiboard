// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The remote-access server: lets a paired phone see and drive this desktop.
//
// It only runs while the sidebar switch is on. It listens on every interface,
// so a phone on the same network (or the same Tailscale tailnet) can reach it,
// and every message after the handshake is encrypted end to end
// (remote-protocol.js). One WebSocket per phone carries requests, replies and
// events. From the Internet a phone comes through a tunnel (Cloudflare or
// ngrok, remote-tunnels.js) and must carry the access key (admits).

import crypto from 'crypto';
import type http from 'http';
import type { NetworkInterfaceInfo } from 'os';
import type { Duplex } from 'stream';
import { PROTOCOL_VERSION, toBase64, encodeUtf8 } from '../../shared/src/remote-protocol';
import { createPreAuthGate } from './remote-limits';
import { createListener, isLoopback } from './remote-listener';
import type { WebHandler } from './remote-listener';
import type { createRemoteApi } from './remote-api';
import type { createRemoteAuth } from './remote-auth';
import type { Client, ClientHandle, Logger, RemoteProtocol } from './remote-server-client';
import { closeAll, createClientEvents } from './remote-server-clients';
import { handleConnection, type ConnectionContext } from './remote-server-connection';

export { type ClientHandle } from './remote-server-client';
/** @public The tests read these from here, by a path knip does not follow. */
export { CLOSE } from './remote-server-client';

export const WS_PATH = '/remote';
const MAX_FRAME_BYTES = 16 * 1024 * 1024;

export interface RemoteStatus {
  running: boolean;
  port: number | null;
  error: string | null;
  clients: { id: string; name: string }[];
}

// Cards that lead only to this computer's own virtual machines and containers:
// Hyper-V and WSL ("vEthernet (…)"), VirtualBox, VMware, Docker, libvirt, macOS's VMs.
const VIRTUAL_CARD = /^(vEthernet|VirtualBox|VMware|vmnet|vboxnet|docker|br-|veth|virbr|bridge1\d\d)/i;

type Reach = 'lan' | 'tailscale' | 'virtual';

/** Where an address of the card `name` is reached from; null for one a phone cannot try. */
function reachOf(name: string, info: NetworkInterfaceInfo): Reach | null {
  if (info.internal || info.family !== 'IPv4') return null;
  const parts = info.address.split('.');
  const a = Number(parts[0]);
  const b = Number(parts[1]);
  if (a === 100 && b >= 64 && b <= 127) return 'tailscale';
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored, a list of fixed names, with nothing repeated
  if (VIRTUAL_CARD.test(name)) return 'virtual';
  return a === 169 && b === 254 ? null : 'lan';
}

/** The computer's .local name, when it has a name. */
function localName(hostName: string | null | undefined): string | null {
  if (!hostName) return null;
  return hostName.endsWith('.local') ? hostName : `${hostName}.local`;
}

/**
 * The addresses a phone can try, best first: LAN addresses, then the
 * machine's .local name, then Tailscale (100.64.0.0/10) addresses. Last the
 * virtual cards': each one tried for nothing costs the phone seconds.
 */
export function reachableAddresses(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> | null | undefined, hostName?: string | null): string[] {
  const found: Record<Reach, string[]> = { lan: [], tailscale: [], virtual: [] };
  for (const [name, list] of Object.entries(interfaces || {})) {
    for (const info of list || []) {
      const reach = reachOf(name, info);
      if (reach) found[reach].push(info.address);
    }
  }
  const local = localName(hostName);
  return [...new Set([...found.lan, ...(local ? [local] : []), ...found.tailscale, ...found.virtual])];
}

/** The text in the pairing QR code: a link the mobile app opens. */
export function pairingLink({ name, addresses, port, publicKey, code, expiresAt, accessKey, routes }: { name: string; addresses: string[]; port: number; publicKey: Uint8Array; code: Uint8Array; expiresAt: number; accessKey?: string | null; routes?: Record<string, string> | null }): string {
  const payload = JSON.stringify({
    v: PROTOCOL_VERSION,
    n: name,
    a: addresses,
    p: port,
    k: toBase64(publicKey),
    c: toBase64(code),
    x: expiresAt,
    // The Internet routes ({ cloudflare, ngrok }: wss:// addresses) and the
    // access key they need. Left out when there are none, as before.
    ...(accessKey ? { ak: accessKey } : {}),
    ...(routes && Object.keys(routes).length ? { r: routes } : {}),
  });
  const data = toBase64(encodeUtf8(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/==?$/, '');
  // Axiboard's own scheme, so the phone camera opens its app,
  // not the old one (the app reads both).
  return `axiboard://pair?d=${data}`;
}

/**
 * Whether a connection may start the handshake. A tunnel (cloudflared, ngrok)
 * reaches the server from this computer, so a connection from here comes from
 * the Internet and must carry the access key. From the local network the key
 * may be missing, for a phone paired before it existed; a wrong one is never
 * let in. Without a key (no tunnels in play) everyone may try, as before.
 */
export function admits({ remoteAddress, given, key }: { remoteAddress?: string | undefined; given: string | null; key: string | null | undefined }): boolean {
  if (!key) return true;
  if (given === null) return !isLoopback(remoteAddress);
  const a = Buffer.from(given);
  const b = Buffer.from(key);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** The path and the access key an upgrade request asks for, or null when its address is not an address ("//", "///"). */
function upgradeTarget(address: string | undefined): { pathname: string; key: string | null } | null {
  try {
    // eslint-disable-next-line sonarjs/no-clear-text-protocols -- a base to read the request's path against: nothing is sent to it
    const url = new URL(String(address), 'http://x');
    return { pathname: url.pathname, key: url.searchParams.get('k') };
  } catch {
    return null;
  }
}

/** Answer a request that cannot become a socket, and end the connection once the answer is out. */
function refuse(socket: Duplex, status: string): void {
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`, () => socket.destroy());
}

/** Whether an upgrade request may become a WebSocket: a good address, the socket's path, and the access key when there is one. */
function admitUpgrade({ log, gate, accessKey }: Pick<ConnectionContext, 'log' | 'gate' | 'accessKey'>, req: http.IncomingMessage, socket: Duplex): boolean {
  const from = req.socket.remoteAddress;
  // Nothing listens to this socket's errors until the WebSocket takes it over, and an error nobody hears ends the app.
  const onError = (err: Error): void => log.warn(`[remote] ${from}: ${err.message}`);
  socket.on('error', onError);
  const target = upgradeTarget(req.url);
  if (!target) {
    log.warn(`[remote] ${from}: bad request`);
    refuse(socket, '400 Bad Request');
    return false;
  }
  if (target.pathname !== WS_PATH) {
    socket.destroy();
    return false;
  }
  if (!admits({ remoteAddress: from, given: target.key, key: accessKey() })) {
    log.warn(`[remote] ${from}: no access key`);
    socket.destroy();
    return false;
  }
  if (!gate.enter(socket, from)) {
    log.warn(`[remote] ${from}: too many connections that have not finished their handshake`);
    refuse(socket, '429 Too Many Requests');
    return false;
  }
  socket.off('error', onError);
  return true;
}

/**
 * The sockets and the server they belong to (remote-listener.ts). It hands
 * an upgrade to `admitUpgrade`, and a WebSocket it accepted to handleConnection.
 */
function listenerFor(context: ConnectionContext, web: WebHandler | undefined) {
  return createListener({
    log: context.log,
    maxPayload: MAX_FRAME_BYTES,
    ...(web ? { web } : {}),
    admit: (req, socket) => admitUpgrade(context, req, socket),
    onConnection: (ws, req) => {
      handleConnection(context, ws, req);
    },
  });
}

interface RemoteServerOptions {
  protocol: RemoteProtocol;
  auth: ReturnType<typeof createRemoteAuth>;
  api: ReturnType<typeof createRemoteApi>;
  log: Logger;
  appVersion: string;
  desktopName: string;
  accessKey?: () => string | null | undefined;
  routes?: () => Record<string, string>;
  onStatus?: (status: RemoteStatus) => void;
  onClientClosed?: (handle: ClientHandle) => void;
  /** Answers the requests of the apps outside Axiboard that come through a tunnel (external/entry.ts). */
  web?: WebHandler;
  /** The clock of how long a phone has read nothing (tests set their own). */
  now?: () => number;
}

export function createRemoteServer({ protocol, auth, api, log, appVersion, desktopName, accessKey = () => null, routes = () => ({}), onStatus = () => {}, onClientClosed = () => {}, web, now = Date.now }: RemoteServerOptions) {
  let state: { running: boolean; port: number | null; error: string | null } = { running: false, port: null, error: null };
  const gate = createPreAuthGate({ log, sharedAddress: isLoopback });
  const clients = new Set<Client>(); // { ws, channel, device, lastProjectsChangedAt, pendingProjectsReason, projectsTimer }

  function status(): RemoteStatus {
    return { ...state, clients: [...clients].map((c) => ({ id: c.device.id, name: c.device.name })) };
  }

  function reportStatus(): void {
    try {
      onStatus(status());
    } catch (err) {
      log.error('[remote] status listener failed', err);
    }
  }

  const context: ConnectionContext = { protocol, auth, api, log, appVersion, desktopName, accessKey, routes, now, gate, clients, reportStatus, onClientClosed };

  const listener = listenerFor(context, web);

  /** Start listening on every interface. Resolves with the status. */
  async function start(port: number): Promise<RemoteStatus> {
    if (state.running) return status();
    const started = await listener.start(port);
    if ('error' in started) {
      // Retried every few seconds while the port is busy: say it once.
      if (state.error !== started.error) log.error(`[remote] could not listen on ${port}: ${started.error}`);
      state = { running: false, port, error: started.error };
    } else {
      state = { running: true, port: started.port, error: null };
      log.info(`[remote] listening on port ${started.port}`);
    }
    reportStatus();
    return status();
  }

  /** Stop listening and disconnect every phone. */
  async function stop(): Promise<RemoteStatus> {
    closeAll(clients, log, onClientClosed);
    const wasListening = await listener.stop();
    state = { running: false, port: null, error: null };
    if (wasListening) log.info('[remote] stopped');
    reportStatus();
    return status();
  }

  return { start, stop, status, ...createClientEvents(clients, log, api) };
}
