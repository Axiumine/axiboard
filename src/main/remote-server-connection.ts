// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A connection to the remote-access server (remote-server.ts): the handshake of remote-protocol.js, then one encrypted
// request and answer after another.

import type http from 'http';
import { PROTOCOL_VERSION, KEY_BYTES, fromBase64 } from '../../shared/src/remote-protocol';
import { narrowed } from '../common/narrow';
import { fieldsOf, messageOf } from '../common/unknown-values';
import { HANDSHAKE_TIMEOUT_MS, createBacklog, endUnfinished, type createPreAuthGate } from './remote-limits';
import type { Socket } from './remote-listener';
import type { createRemoteApi } from './remote-api';
import type { createRemoteAuth, RemoteDevice } from './remote-auth';
import { CLOSE, send, sendAnswer, type Channel, type Client, type ClientHandle, type HandshakeState, type Logger, type RemoteProtocol } from './remote-server-client';

/** What the server gives each connection. */
export interface ConnectionContext {
  protocol: RemoteProtocol;
  auth: ReturnType<typeof createRemoteAuth>;
  api: ReturnType<typeof createRemoteApi>;
  log: Logger;
  appVersion: string;
  desktopName: string;
  accessKey: () => string | null | undefined;
  routes: () => Record<string, string>;
  now: () => number;
  gate: ReturnType<typeof createPreAuthGate>;
  clients: Set<Client>;
  reportStatus: () => void;
  onClientClosed: (handle: ClientHandle) => void;
}

interface Connection {
  ws: Socket;
  socket: http.IncomingMessage['socket'];
  remote: string | undefined;
  /** Between the challenge and the proof. */
  handshake: HandshakeState | null;
  /** Once the handshake is done. */
  client: Client | null;
  timer: ReturnType<typeof setTimeout> | undefined;
  fail: (code: number, reason: string, frame?: boolean) => void;
}

interface Frame {
  data: unknown;
  isBinary: boolean;
}

const isBuffer = (value: unknown): value is Buffer => Buffer.isBuffer(value);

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

/** The first message of a connection: a hello, answered with a challenge. */
function challenge({ auth, protocol }: ConnectionContext, connection: Connection, message: unknown): void {
  const turnedAway = turnAway(message, auth);
  if (turnedAway) {
    connection.fail(...turnedAway);
    return;
  }
  const { message: answer, state } = protocol.desktopChallenge(message, auth.identity());
  connection.handshake = state;
  connection.ws.send(JSON.stringify(answer));
}

/** The device of a proof that holds: the one that just paired, or the one known. Null when it is refused. */
function provenDevice({ auth, log }: ConnectionContext, connection: Connection, handshake: HandshakeState, proof: ReturnType<RemoteProtocol['desktopVerifyProof']>): RemoteDevice | null {
  if (handshake.mode === 'pair') {
    const paired = auth.completePairing(proof.pairingCode, proof.devicePublicKey, handshake.name);
    if (!paired.ok) {
      connection.fail(CLOSE.PAIRING_FAILED, paired.error);
      return null;
    }
    log.info(`[remote] paired "${paired.device.name}" from ${connection.remote}`);
    return paired.device;
  }
  const device = auth.findDevice(proof.devicePublicKey);
  if (!device) connection.fail(CLOSE.UNKNOWN_DEVICE, 'Unknown device');
  return device;
}

/** The handshake is done: the phone is a client, and is told what this computer is. */
function accept(ctx: ConnectionContext, connection: Connection, channel: Channel, device: RemoteDevice): void {
  const { api, appVersion, auth, clients, desktopName, gate, log, now } = ctx;
  clearTimeout(connection.timer);
  gate.leave(connection.socket);
  connection.handshake = null;
  const { ws } = connection;
  // What the methods that need to know the caller get: a way to send
  // to this phone, and how much it still has to receive.
  const handle: ClientHandle = { device, send: (message) => send(accepted, message), bufferedAmount: () => ws.bufferedAmount };
  const accepted: Client = { ws, channel, device, lastProjectsChangedAt: 0, pendingProjectsReason: null, projectsTimer: undefined, handle, backlog: createBacklog(now) };
  clients.add(accepted);
  connection.client = accepted;
  auth.touchDevice(device.id);
  log.info(`[remote] "${device.name}" connected from ${connection.remote}`);
  send(accepted, {
    event: 'remote-access-hello',
    // The access key and routes too, so a phone paired before them learns them here.
    args: [{ v: PROTOCOL_VERSION, appVersion, desktop: desktopName, device: { id: device.id, name: device.name }, methods: api.capabilities(), accessKey: ctx.accessKey() || undefined, routes: ctx.routes() }],
  });
  ctx.reportStatus();
}

/** A message of a connection whose handshake is not done. */
function onHandshake(ctx: ConnectionContext, connection: Connection, { data, isBinary }: Frame): void {
  if (isBinary) {
    connection.fail(CLOSE.PROTOCOL, 'Expected a handshake message');
    return;
  }
  const message: unknown = JSON.parse(narrowed(data, isBuffer, 'a frame in one piece').toString('utf8'));
  const { handshake } = connection;
  if (!handshake) {
    challenge(ctx, connection, message);
    return;
  }
  const proof = ctx.protocol.desktopVerifyProof(message, handshake, ctx.auth.identity());
  const device = provenDevice(ctx, connection, handshake, proof);
  if (device) accept(ctx, connection, proof.channel, device);
}

/** Ready: every frame is an encrypted request. */
async function onRequest({ api, log }: ConnectionContext, connection: Connection, client: Client, { data, isBinary }: Frame): Promise<void> {
  if (!isBinary) {
    connection.fail(CLOSE.PROTOCOL, 'Expected an encrypted frame');
    return;
  }
  // What holds no fields, a phone's frame being anything it likes, has no method.
  const request = fieldsOf(client.channel.open(data));
  if (typeof request.method !== 'string') {
    connection.fail(CLOSE.PROTOCOL, 'Malformed request');
    return;
  }
  const reply = await api.call(request.method, request.params, client.handle);
  sendAnswer(log, client, request, reply);
}

async function onMessage(ctx: ConnectionContext, connection: Connection, frame: Frame): Promise<void> {
  try {
    if (connection.client) await onRequest(ctx, connection, connection.client, frame);
    else onHandshake(ctx, connection, frame);
  } catch (err) {
    connection.fail(CLOSE.PROTOCOL, messageOf(fieldsOf(err).message || 'Protocol error'));
  }
}

function onClose({ clients, log, onClientClosed, reportStatus }: ConnectionContext, { client, timer }: Connection): void {
  clearTimeout(timer);
  if (client && clients.delete(client)) {
    clearTimeout(client.projectsTimer);
    log.info(`[remote] "${client.device.name}" disconnected`);
    try {
      onClientClosed(client.handle);
    } catch (err) {
      log.error('[remote] cleanup after a disconnect failed', err);
    }
    reportStatus();
  }
}

export function handleConnection(ctx: ConnectionContext, ws: Socket, req: http.IncomingMessage): void {
  const remote = req.socket.remoteAddress;
  const connection: Connection = {
    ws,
    socket: req.socket,
    remote,
    handshake: null,
    client: null,
    timer: undefined,
    fail: failing(ctx.log, remote, ws, () => connection.client !== null),
  };
  // A peer that has not answered in all this time is not reading a close frame either.
  connection.timer = setTimeout(() => {
    if (!connection.client) connection.fail(CLOSE.PROTOCOL, 'Handshake timed out', false);
  }, HANDSHAKE_TIMEOUT_MS);
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });
  ws.on('message', (data, isBinary) => {
    void onMessage(ctx, connection, { data, isBinary });
  });
  ws.on('close', () => {
    onClose(ctx, connection);
  });
  ws.on('error', (err) => {
    ctx.log.warn(`[remote] ${remote}: ${err.message}`);
  });
}
