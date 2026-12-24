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
import http from 'http';
import type { NetworkInterfaceInfo } from 'os';
import type { Duplex } from 'stream';
import { PROTOCOL_VERSION, KEY_BYTES, toBase64, fromBase64, encodeUtf8 } from '../../shared/src/remote-protocol';
import { narrowed } from '../common/narrow';
import { fieldsOf, isList, messageOf } from '../common/unknown-values';
import { isForPhones } from './manage/confirmations';
import { HANDSHAKE_TIMEOUT_MS, createBacklog, createPreAuthGate, endUnfinished } from './remote-limits';
import { createListener, isLoopback } from './remote-listener';
import type { Socket, WebHandler } from './remote-listener';
import type { createRemoteApi } from './remote-api';
import type { createRemoteAuth, KeyPair, RemoteDevice } from './remote-auth';

export const WS_PATH = '/remote';
const MAX_FRAME_BYTES = 16 * 1024 * 1024;
// projects-changed fires several times a minute per running session; a phone
// gets it at most this often.
const PROJECTS_CHANGED_INTERVAL_MS = 1000;

// Close codes a phone can act on.
export const CLOSE = {
  PROTOCOL: 4002,
  UNKNOWN_DEVICE: 4003,
  REVOKED: 4004,
  PAIRING_FAILED: 4005,
  SHUTDOWN: 1001,
};

/** What the server uses of the handshake and of an encrypted channel (remote-protocol.js). */
interface HandshakeState {
  mode: 'auth' | 'pair';
  devicePublicKey: Uint8Array;
  name: string;
}
interface Channel {
  seal(value: unknown): Uint8Array;
  open(frame: unknown): { id?: unknown; method?: unknown; params?: unknown } | null | undefined;
}
interface RemoteProtocol {
  desktopChallenge(hello: unknown, identity: KeyPair): { message: unknown; state: HandshakeState };
  desktopVerifyProof(proof: unknown, state: HandshakeState, identity: KeyPair): {
    channel: Channel;
    devicePublicKey: Uint8Array;
    pairingCode: Uint8Array | null;
  };
}

interface Logger {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

/** What a method that needs to know its caller gets: a way to send to that phone, and how much it still has to receive. */
export interface ClientHandle {
  device: RemoteDevice;
  send(message: unknown): void;
  bufferedAmount(): number;
}

export interface RemoteStatus {
  running: boolean;
  port: number | null;
  error: string | null;
  clients: { id: string; name: string }[];
}

interface Client {
  ws: Socket;
  channel: Channel;
  device: RemoteDevice;
  lastProjectsChangedAt: number;
  pendingProjectsReason: string | null;
  projectsTimer: ReturnType<typeof setTimeout> | undefined;
  handle: ClientHandle;
  /** What to do with an event, as what waits for this phone goes (remote-limits.ts). */
  backlog: ReturnType<typeof createBacklog>;
}

// Cards that lead only to this computer's own virtual machines and containers:
// Hyper-V and WSL ("vEthernet (…)"), VirtualBox, VMware, Docker, libvirt, macOS's VMs.
const VIRTUAL_CARD = /^(vEthernet|VirtualBox|VMware|vmnet|vboxnet|docker|br-|veth|virbr|bridge1\d\d)/i;

/**
 * The addresses a phone can try, best first: LAN addresses, then the
 * machine's .local name, then Tailscale (100.64.0.0/10) addresses. Last the
 * virtual cards': each one tried for nothing costs the phone seconds.
 */
export function reachableAddresses(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> | null | undefined, hostName?: string | null): string[] {
  const lan: string[] = [];
  const tailscale: string[] = [];
  const virtual: string[] = [];
  for (const [name, list] of Object.entries(interfaces || {})) {
    for (const info of list || []) {
      if (info.internal || info.family !== 'IPv4') continue;
      const parts = info.address.split('.');
      const a = Number(parts[0]);
      const b = Number(parts[1]);
      if (a === 100 && b >= 64 && b <= 127) tailscale.push(info.address);
      else if (VIRTUAL_CARD.test(name)) virtual.push(info.address);
      else if (!(a === 169 && b === 254)) lan.push(info.address);
    }
  }
  const local = hostName ? (hostName.endsWith('.local') ? hostName : `${hostName}.local`) : null;
  return [...new Set([...lan, ...(local ? [local] : []), ...tailscale, ...virtual])];
}

/** The text in the pairing QR code: a link the mobile app opens. */
export function pairingLink({ name, addresses, port, publicKey, code, expiresAt, accessKey, routes }: {
  name: string;
  addresses: string[];
  port: number;
  publicKey: Uint8Array;
  code: Uint8Array;
  expiresAt: number;
  accessKey?: string | null;
  routes?: Record<string, string> | null;
}): string {
  const payload = JSON.stringify({
    v: PROTOCOL_VERSION, n: name, a: addresses, p: port,
    k: toBase64(publicKey), c: toBase64(code), x: expiresAt,
    // The Internet routes ({ cloudflare, ngrok }: wss:// addresses) and the
    // access key they need. Left out when there are none, as before.
    ...(accessKey ? { ak: accessKey } : {}),
    ...(routes && Object.keys(routes).length ? { r: routes } : {}),
  });
  const data = toBase64(encodeUtf8(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  // Axiboard's own scheme, so the phone camera opens its app,
  // not the old one (the app reads both).
  return `axiboard://pair?d=${data}`;
}

const isBuffer = (value: unknown): value is Buffer => Buffer.isBuffer(value);

/**
 * Whether a connection may start the handshake. A tunnel (cloudflared, ngrok)
 * reaches the server from this computer, so a connection from here comes from
 * the Internet and must carry the access key. From the local network the key
 * may be missing, for a phone paired before it existed; a wrong one is never
 * let in. Without a key (no tunnels in play) everyone may try, as before.
 */
export function admits({ remoteAddress, given, key }: { remoteAddress?: string; given: string | null; key: string | null | undefined }): boolean {
  if (!key) return true;
  if (given === null) return !isLoopback(remoteAddress);
  const a = Buffer.from(String(given));
  const b = Buffer.from(key);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function send(client: Client, message: unknown): void {
  if (client.ws.readyState !== client.ws.OPEN) return;
  client.ws.send(client.channel.seal(message));
}

/** The answer to a call. One that cannot be sent (too large) is an error of that call: the phone, closed out, would connect and ask again without end. */
function sendAnswer(log: Logger, client: Client, { id, method }: { id?: unknown; method?: unknown }, reply: object): void {
  try {
    send(client, { id, ...reply });
  } catch (err) {
    log.warn(`[remote] "${client.device.name}": no answer to ${String(method)}: ${messageOf(err)}`);
    send(client, { id, error: messageOf(err) });
  }
}

function closeClient(client: Client, code: number, reason: string): void {
  clearTimeout(client.projectsTimer);
  try { client.ws.close(code, reason); } catch {}
}

/**
 * An event for a phone. One that is far behind (remote-limits.ts) is not sent
 * what it can read again, and when it stops reading its connection ends: it
 * comes back and reads the state afresh, as after any lost connection.
 */
function sendEvent(log: Logger, client: Client, event: string, args: unknown[]): void {
  if (client.ws.readyState !== client.ws.OPEN) return;
  const verdict = client.backlog(event, client.ws.bufferedAmount);
  if (verdict === 'send') send(client, { event, args });
  else if (verdict === 'close') {
    log.warn(`[remote] "${client.device.name}" is too far behind: ending its connection, it will connect again`);
    client.ws.terminate();
  }
}

/**
 * An event as phones may have it: without the words of a CLI's raw notice, whose secrets nobody masked. Phones say what the
 * session's alert holds (session-alerts.ts), which is masked and which the user can turn off. The questions for the computer
 * alone are left out of the open ones (manage/confirmations.ts).
 */
function forPhones(event: string, args: unknown[]): unknown[] {
  if (event === 'confirmations-changed') return args.map(open => (isList(open) ? open.filter(question => isForPhones(fieldsOf(question))) : []));
  return event === 'terminal-notification' ? [args[0], '', ...args.slice(2)] : args;
}

/** The path and the access key an upgrade request asks for, or null when its address is not an address ("//", "///"). */
function upgradeTarget(address: string | undefined): { pathname: string; key: string | null } | null {
  try {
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

/** The mode and the device's key of a message that has the shape of a hello, or null. */
function helloOf(message: unknown): { mode: 'auth' | 'pair'; key: Uint8Array } | null {
  const { t, v, mode, device } = fieldsOf(message);
  if (t !== 'hello' || v !== PROTOCOL_VERSION || (mode !== 'auth' && mode !== 'pair') || typeof device !== 'string') return null;
  try {
    const key = fromBase64(device);
    return key.length === KEY_BYTES ? { mode, key } : null;
  } catch {
    return null;
  }
}

/**
 * A hello that the handshake need not answer, because it is from a device this computer does not know, or opens a pairing
 * that is not open: [close code, reason]. The handshake costs two curve operations, and anyone on the network can send a
 * hello. Null when the protocol is to look at it, which includes every message that is not a hello.
 */
function turnAway(message: unknown, auth: Pick<ReturnType<typeof createRemoteAuth>, 'findDevice' | 'pairingOpen'>): [number, string] | null {
  const hello = helloOf(message);
  if (!hello) return null;
  if (hello.mode === 'pair') return auth.pairingOpen() ? null : [CLOSE.PAIRING_FAILED, 'Pairing is not open'];
  return auth.findDevice(hello.key) ? null : [CLOSE.UNKNOWN_DEVICE, 'Unknown device'];
}

/**
 * What a connection does when it goes wrong: say why in the log, then close it. One whose handshake is not done is ended
 * at once, with the close frame unless `frame` is false (remote-limits.ts); a phone that is known is closed as usual.
 */
function failing(log: Logger, remote: string | undefined, ws: Socket, known: () => boolean) {
  return (code: number, reason: string, frame = true): void => {
    log.warn(`[remote] ${remote}: ${reason}`);
    try {
      if (known()) ws.close(code, reason);
      else endUnfinished(ws, frame ? { code, reason } : null);
    } catch (err) {
      log.warn(`[remote] ${remote}: the connection would not end: ${messageOf(err)}`);
    }
  };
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
    return { ...state, clients: [...clients].map(c => ({ id: c.device.id, name: c.device.name })) };
  }

  function reportStatus(): void {
    try { onStatus(status()); } catch (err) { log.error('[remote] status listener failed', err); }
  }

  function handleConnection(ws: Socket, req: http.IncomingMessage): void {
    const remote = req.socket.remoteAddress;
    let handshake: HandshakeState | null = null;
    let client: Client | null = null;
    const fail = failing(log, remote, ws, () => client !== null);
    // A peer that has not answered in all this time is not reading a close frame either.
    const handshakeTimer = setTimeout(() => {
      if (!client) fail(CLOSE.PROTOCOL, 'Handshake timed out', false);
    }, HANDSHAKE_TIMEOUT_MS);
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });

    ws.on('message', async (data, isBinary) => {
      try {
        if (!client) {
          if (isBinary) return fail(CLOSE.PROTOCOL, 'Expected a handshake message');
          const message: unknown = JSON.parse(narrowed(data, isBuffer, 'a frame in one piece').toString('utf8'));
          if (!handshake) {
            const turnedAway = turnAway(message, auth);
            if (turnedAway) return fail(...turnedAway);
            const { message: challenge, state: pending } = protocol.desktopChallenge(message, auth.identity());
            handshake = pending;
            ws.send(JSON.stringify(challenge));
            return;
          }
          const verified = protocol.desktopVerifyProof(message, handshake, auth.identity());
          let device: RemoteDevice | null;
          if (handshake.mode === 'pair') {
            const paired = auth.completePairing(verified.pairingCode, verified.devicePublicKey, handshake.name);
            if (!paired.ok) return fail(CLOSE.PAIRING_FAILED, paired.error);
            device = paired.device;
            log.info(`[remote] paired "${device.name}" from ${remote}`);
          } else {
            device = auth.findDevice(verified.devicePublicKey);
            if (!device) return fail(CLOSE.UNKNOWN_DEVICE, 'Unknown device');
          }
          clearTimeout(handshakeTimer);
          gate.leave(req.socket);
          handshake = null;
          // What the methods that need to know the caller get: a way to send
          // to this phone, and how much it still has to receive.
          const handle: ClientHandle = { device, send: (message) => send(accepted, message), bufferedAmount: () => ws.bufferedAmount };
          const accepted: Client = { ws, channel: verified.channel, device, lastProjectsChangedAt: 0, pendingProjectsReason: null, projectsTimer: undefined, handle, backlog: createBacklog(now) };
          clients.add(accepted);
          client = accepted;
          auth.touchDevice(device.id);
          log.info(`[remote] "${device.name}" connected from ${remote}`);
          send(client, {
            event: 'remote-access-hello',
            // The access key and routes too, so a phone paired before them learns them here.
            args: [{ v: PROTOCOL_VERSION, appVersion, desktop: desktopName, device: { id: device.id, name: device.name }, methods: api.capabilities(), accessKey: accessKey() || undefined, routes: routes() }],
          });
          reportStatus();
          return;
        }
        // Ready: every frame is an encrypted request.
        if (!isBinary) return fail(CLOSE.PROTOCOL, 'Expected an encrypted frame');
        const request = client.channel.open(data);
        if (!request || typeof request.method !== 'string') return fail(CLOSE.PROTOCOL, 'Malformed request');
        const reply = await api.call(request.method, request.params, client.handle);
        sendAnswer(log, client, request, reply);
      } catch (err) {
        fail(CLOSE.PROTOCOL, messageOf(fieldsOf(err).message || 'Protocol error'));
      }
    });

    ws.on('close', () => {
      clearTimeout(handshakeTimer);
      if (client && clients.delete(client)) {
        clearTimeout(client.projectsTimer);
        log.info(`[remote] "${client.device.name}" disconnected`);
        try { onClientClosed(client.handle); } catch (err) { log.error('[remote] cleanup after a disconnect failed', err); }
        reportStatus();
      }
    });
    ws.on('error', (err) => log.warn(`[remote] ${remote}: ${err.message}`));
  }

  /** Whether an upgrade request may become a WebSocket: a good address, the socket's path, and the access key when there is one. */
  function admit(req: http.IncomingMessage, socket: Duplex): boolean {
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
    if (target.pathname !== WS_PATH) { socket.destroy(); return false; }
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
   * an upgrade to `admit`, and a WebSocket it accepted to handleConnection.
   */
  const listener = createListener({ log, maxPayload: MAX_FRAME_BYTES, admit, onConnection: handleConnection, ...(web ? { web } : {}) });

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
    for (const client of [...clients]) closeClient(client, CLOSE.SHUTDOWN, 'Remote access turned off');
    for (const client of clients) {
      try { onClientClosed(client.handle); } catch (err) { log.error('[remote] cleanup on stop failed', err); }
    }
    clients.clear();
    const wasListening = await listener.stop();
    state = { running: false, port: null, error: null };
    if (wasListening) log.info('[remote] stopped');
    reportStatus();
    return status();
  }

  /** Disconnect a device's open connections, after it is revoked. */
  function disconnectDevice(id: string): void {
    for (const client of [...clients]) {
      if (client.device.id === id) closeClient(client, CLOSE.REVOKED, 'Device revoked');
    }
  }

  /** An event for one device alone, in every connection it has: Axiboard Remote has one for each window. */
  function sendTo(deviceId: string, event: string, args: unknown[]): void {
    for (const client of clients) if (client.device.id === deviceId) sendEvent(log, client, event, args);
  }

  function sendProjectsChanged(client: Client): void {
    client.projectsTimer = undefined;
    client.lastProjectsChangedAt = Date.now();
    const reason = client.pendingProjectsReason;
    client.pendingProjectsReason = null;
    sendEvent(log, client, 'projects-changed', [reason]);
  }

  /** A broadcast.js destination: forward the events a phone receives, each as phones may have it. */
  function eventSink(channel: string, args: unknown[]): void {
    if (!api.forwardsEvent(channel)) return;
    for (const client of clients) {
      if (channel !== 'projects-changed') { sendEvent(log, client, channel, forPhones(channel, args)); continue; }
      // A 'project' change outranks a 'sessions' one.
      client.pendingProjectsReason = client.pendingProjectsReason === 'project' || args[0] === 'project' ? 'project' : 'sessions';
      if (client.projectsTimer) continue;
      const wait = PROJECTS_CHANGED_INTERVAL_MS - (Date.now() - client.lastProjectsChangedAt);
      if (wait <= 0) sendProjectsChanged(client);
      else client.projectsTimer = setTimeout(() => sendProjectsChanged(client), wait);
    }
  }

  return { start, stop, status, eventSink, sendTo, disconnectDevice };
}
