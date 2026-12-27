// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the apps outside Axiboard come in: MCP's Streamable HTTP at /mcp of the
// remote access's port (remote-listener.ts), one POST for each message,
// answered with JSON.
//
// A tunnel (remote-tunnels.ts) brings the Internet here, so anybody may knock.
// A request goes on only from a tunnel, under the tunnel's own name, without an
// Origin (no web page's), and with the token of an app the user added. What a
// request without one may cost is bounded for all of them together, and never
// holds back an app that has a token. Of those requests nothing is logged:
// anybody could fill the log.
//
// The sessions' own server (session-control-mcp.ts) is another one, on another
// port: this computer's programs, and their tokens, do not get in here.

import { randomUUID } from 'node:crypto';
import type http from 'node:http';
import type { Socket } from 'node:net';
import { fieldsOf } from '../../common/unknown-values';
import type { ExternalClient } from '../../common/external-apps';
import { isLoopback } from '../remote-listener';
import { bearerToken, cancelledRequest, createRpcHandler, expectsContinue, headerValues, readBody, refuse, reply, type RpcAnswer } from '../session-control-mcp';
import type { ExternalClients } from './client-store';

const ENDPOINT = '/mcp';
const SESSION_HEADER = 'mcp-session-id';
const PARSE_ERROR = { code: -32700, message: 'Parse error' };

/** How many requests of one app are taken in a minute, and how many of its tools run at once. */
const PER_MINUTE = 120;
const AT_ONCE = 4;
/** How many of its requests may still be sending their body: each holds up to 1 MB until it is whole. */
const ARRIVING_AT_ONCE = 8;
const MINUTE_MS = 60_000;
/** How many refused requests may still be closing: beyond them a connection is cut without an answer. */
const MAX_REFUSED = 50;

/** Never one that gives images: what is on the user's screen stays on this computer. */
type RpcControl = Parameters<typeof createRpcHandler>[0]['control'] & { givesImages?: never };

export interface ExternalEntryDeps {
  isOn: () => boolean;
  /** The names the running tunnels publish. */
  hosts: () => string[];
  clients: Pick<ExternalClients, 'withToken'>;
  control: RpcControl;
  log: { error(...args: unknown[]): void };
  appVersion: string;
  now?: () => number;
}

/** A message being answered. The session is only what tells one conversation of an app from another. */
interface Call {
  clientId: string;
  session: string | undefined;
  id: unknown;
  isTool: boolean;
  controller: AbortController;
}

const isToolCall = (message: unknown): boolean => fieldsOf(message).method === 'tools/call';
const pathOf = (req: http.IncomingMessage): string | undefined => String(req.url).split('?')[0];

/** An app asks more than it may: it is told when to try again. */
function tooMany(req: http.IncomingMessage, res: http.ServerResponse): void {
  res.setHeader('Retry-After', '10');
  refuse(req, res, 429);
}

/** How many requests each app made in the last minute. */
class Pace {
  private readonly taken = new Map<string, number[]>();

  /** Whether one more is within the limit; it counts when it is. */
  take(clientId: string, now: number): boolean {
    const recent = (this.taken.get(clientId) ?? []).filter((at) => at > now - MINUTE_MS);
    const isWithin = recent.length < PER_MINUTE;
    this.taken.set(clientId, isWithin ? [...recent, now] : recent);
    return isWithin;
  }

  forget(clientId: string): void {
    this.taken.delete(clientId);
  }
}

export class ExternalEntry {
  private readonly deps: ExternalEntryDeps;
  private readonly handleRpc: ReturnType<typeof createRpcHandler>;
  private readonly calls = new Set<Call>();
  private readonly pace = new Pace();
  private readonly arriving = new Set<{ clientId: string }>();
  private refused = 0;

  constructor(deps: ExternalEntryDeps) {
    this.deps = deps;
    this.handleRpc = createRpcHandler(deps);
  }

  /** Answers a request that is for it; false when it is not, and then it did nothing. */
  readonly serve = (req: http.IncomingMessage, res: http.ServerResponse): boolean => {
    if (pathOf(req) !== ENDPOINT || !this.deps.isOn() || !isLoopback(req.socket.remoteAddress)) return false;
    let isAccepted = false;
    this.handle(req, res, () => {
      isAccepted = true;
    }).catch((err: unknown) => {
      if (isAccepted) this.deps.log.error('[external] could not handle a request', err);
      if (res.headersSent) res.destroy();
      else this.turnAway(req, res, 500);
    });
    return true;
  };

  /** Ends what an app is doing now. */
  abort(clientId: string): void {
    for (const call of this.calls) if (call.clientId === clientId) call.controller.abort();
    this.pace.forget(clientId);
  }

  /** The status that refuses a request before its token is looked at, or null. */
  private refusalStatus(req: http.IncomingMessage): number | null {
    const hosts = headerValues(req, 'host').map((host) => host.toLowerCase());
    const isOurs = hosts.length === 1 && this.deps.hosts().some((host) => host.toLowerCase() === hosts[0]);
    return isOurs && headerValues(req, 'origin').length === 0 ? null : 403;
  }

  /** Refuses a request without the token of an app; one of too many is cut. */
  private turnAway(req: http.IncomingMessage, res: http.ServerResponse, status: number): void {
    if (this.refused >= MAX_REFUSED) {
      req.socket.destroy();
      return;
    }
    this.refused += 1;
    res.once('close', () => {
      this.refused -= 1;
    });
    if (status === 401) res.setHeader('WWW-Authenticate', 'Bearer');
    refuse(req, res, status);
  }

  /** `onAccepted` is called once the request's token is accepted. */
  private async handle(req: http.IncomingMessage, res: http.ServerResponse, onAccepted: () => void): Promise<void> {
    const { clients } = this.deps;
    const token = bearerToken(req);
    const status = this.refusalStatus(req);
    const caller = status ? null : clients.withToken(token);
    if (!caller) {
      this.turnAway(req, res, status ?? 401);
      return;
    }
    onAccepted();
    if (this.turnsDown(req, res, caller.id)) return;
    const body = await this.bodyOf(req, res, caller.id);
    if (body === undefined || req.socket.destroyed) return; // nobody waits for the answer any more
    // A body can take minutes to arrive, and by now the app may have been removed.
    const client = clients.withToken(token);
    if (!client) this.turnAway(req, res, 401);
    else if (body === null) refuse(req, res, 413);
    else await this.answer(req, res, client, body);
  }

  /** Whether a request of an app is refused before its body is read. */
  private turnsDown(req: http.IncomingMessage, res: http.ServerResponse, clientId: string): boolean {
    const { now = Date.now } = this.deps;
    // No stream of its own to open (GET), and no session to end (DELETE).
    if (req.method !== 'POST') refuse(req, res, 405);
    else if (!this.pace.take(clientId, now()) || this.arrivingOf(clientId) >= ARRIVING_AT_ONCE) tooMany(req, res);
    else if (headerValues(req, 'expect').length > 0 && !expectsContinue(req)) refuse(req, res, 417);
    else return false;
    return true;
  }

  private arrivingOf(clientId: string): number {
    return [...this.arriving].filter((one) => one.clientId === clientId).length;
  }

  /** A request's body, null when it is too long, or undefined when it did not arrive. */
  private async bodyOf(req: http.IncomingMessage, res: http.ServerResponse, clientId: string): Promise<string | null | undefined> {
    const one = { clientId };
    this.arriving.add(one);
    const body = await readBody(req, res).catch(() => undefined);
    this.arriving.delete(one);
    return body;
  }

  private async answer(req: http.IncomingMessage, res: http.ServerResponse, client: ExternalClient, body: string): Promise<void> {
    let message: unknown;
    try {
      message = JSON.parse(body);
    } catch {
      reply(res, 400, { jsonrpc: '2.0', id: null, error: PARSE_ERROR });
      return;
    }
    const session = headerValues(req, SESSION_HEADER)[0];
    this.cancel(message, client.id, session);
    const call = { clientId: client.id, session, id: fieldsOf(message).id, isTool: isToolCall(message), controller: new AbortController() };
    if (call.isTool && this.toolsRunning(client.id) >= AT_ONCE) {
      tooMany(req, res);
      return;
    }
    const answer = await this.run(message, call, req.socket);
    if (fieldsOf(message).method === 'initialize' && answer?.result) res.setHeader(SESSION_HEADER, randomUUID());
    reply(res, answer ? 200 : 202, answer);
  }

  private async run(message: unknown, call: Call, socket: Socket): Promise<RpcAnswer | null> {
    const gone = (): void => {
      call.controller.abort();
    };
    socket.once('close', gone);
    this.calls.add(call);
    try {
      return await this.handleRpc(message, { resolveCaller: () => ({ ok: true, callerId: call.clientId }), signal: call.controller.signal });
    } finally {
      this.calls.delete(call);
      socket.off('close', gone);
    }
  }

  private toolsRunning(clientId: string): number {
    return [...this.calls].filter((call) => call.isTool && call.clientId === clientId).length;
  }

  /**
   * An app gives up a call. Two conversations of one app may use the same ids:
   * when they cannot be told apart, both calls go on to their end.
   */
  private cancel(message: unknown, clientId: string, session: string | undefined): void {
    const id = cancelledRequest(message);
    if (id === undefined) return;
    const found = [...this.calls].filter((call) => call.clientId === clientId && call.session === session && call.id === id);
    if (found.length === 1) found[0]?.controller.abort();
  }
}
