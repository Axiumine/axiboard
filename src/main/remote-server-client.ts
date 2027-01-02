// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One phone's connection to the remote-access server (remote-server.ts), and what is sent over it.

import { fieldsOf, isList, messageOf } from '../common/unknown-values';
import { isForPhones } from './manage/confirmations';
import { backgroundForPhones } from './remote-background';
import type { createBacklog } from './remote-limits';
import type { Socket } from './remote-listener';
import type { KeyPair, RemoteDevice } from './remote-auth';

// Close codes a phone can act on.
export const CLOSE = {
  PROTOCOL: 4002,
  UNKNOWN_DEVICE: 4003,
  REVOKED: 4004,
  PAIRING_FAILED: 4005,
  SHUTDOWN: 1001,
};

/** What the server uses of the handshake and of an encrypted channel (remote-protocol.js). */
export interface HandshakeState {
  mode: 'auth' | 'pair';
  devicePublicKey: Uint8Array;
  name: string;
}
export interface Channel {
  seal(value: unknown): Uint8Array;
  open(frame: unknown): unknown;
}
export interface RemoteProtocol {
  desktopChallenge(hello: unknown, identity: KeyPair): { message: unknown; state: HandshakeState };
  desktopVerifyProof(
    proof: unknown,
    state: HandshakeState,
    identity: KeyPair,
  ): {
    channel: Channel;
    devicePublicKey: Uint8Array;
    pairingCode: Uint8Array | null;
  };
}

export interface Logger {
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

export interface Client {
  ws: Socket;
  channel: Pick<Channel, 'seal' | 'open'>;
  device: RemoteDevice;
  lastProjectsChangedAt: number;
  pendingProjectsReason: string | null;
  projectsTimer: ReturnType<typeof setTimeout> | undefined;
  handle: ClientHandle;
  /** What to do with an event, as what waits for this phone goes (remote-limits.ts). */
  backlog: ReturnType<typeof createBacklog>;
}

export function send(client: Client, message: unknown): void {
  // nosemgrep: ajinabraham.njsscan.generic.logic_bypass.node_logic_bypass -- the socket's own state: it only skips a send on a connection that is not open
  if (client.ws.readyState !== client.ws.OPEN) return;
  client.ws.send(client.channel.seal(message));
}

/** The answer to a call. One that cannot be sent (too large) is an error of that call: the phone, closed out, would connect and ask again without end. */
export function sendAnswer(log: Logger, client: Client, { id, method }: { id?: unknown; method?: unknown }, reply: object): void {
  try {
    send(client, { id, ...reply });
  } catch (err) {
    log.warn(`[remote] "${client.device.name}": no answer to ${String(method)}: ${messageOf(err)}`);
    send(client, { id, error: messageOf(err) });
  }
}

export function closeClient(client: Client, code: number, reason: string): void {
  clearTimeout(client.projectsTimer);
  try {
    client.ws.close(code, reason);
  } catch {
    // A connection that cannot be closed is gone already.
  }
}

/**
 * An event for a phone. One that is far behind (remote-limits.ts) is not sent
 * what it can read again, and when it stops reading its connection ends: it
 * comes back and reads the state afresh, as after any lost connection.
 */
export function sendEvent(log: Logger, client: Client, event: string, args: unknown[]): void {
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
 * alone are left out of the open ones (manage/confirmations.ts), and the names of what a session runs in the background.
 */
export function forPhones(event: string, args: unknown[]): unknown[] {
  if (event === 'confirmations-changed') return args.map((open) => (isList(open) ? open.filter((question) => isForPhones(fieldsOf(question))) : []));
  if (event === 'session-awaiting') return [...args.slice(0, 2), backgroundForPhones(args[2])];
  return event === 'terminal-notification' ? [args[0], '', ...args.slice(2)] : args;
}
