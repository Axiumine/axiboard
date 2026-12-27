// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's tools (session-control.js) as a local MCP server.
//
// createRpcHandler answers JSON-RPC messages and knows nothing of HTTP: any
// connection can use it. createMcpHttpServer puts it behind MCP's Streamable
// HTTP, for Claude and Codex: one POST for each message, answered with JSON.
//
// Any program on this computer can reach the server, and so can a web page open
// in a browser. A page's requests have an Origin, or another Host if its name
// was made to lead here, so both are refused. Every other request needs a
// session's token (session-control-tokens.js), which alone says who calls.
// Nothing is logged about a request whose token has not been accepted: anybody
// could fill the log.
//
// Requests carry tokens and conversations, so nothing of them, or of their
// answers, is ever logged. That includes the errors of reading them: those of
// JSON.parse and of Node's HTTP parser quote what they read.
//
// A CLI does not send `initialize` again when Axiboard restarts, so no
// request depends on an earlier one.

import { once } from 'events';
import http from 'http';
import type { Socket } from 'net';
import { finished } from 'stream';
import { codeOf, fieldsOf } from '../common/unknown-values';
import { listeningPort } from './listening-port';
import type { ControlTokens } from './session-control-tokens';
import type { CallOutcome, SessionControl } from './session-control';
import { ImageAnswer, imageResult, textResult, type ToolResult } from './tool-image';
import { INSTRUCTIONS } from './session-control-tools';
import type { Asker } from './merge-queue/session-bridge';

/** A JSON-RPC message as far as it is read here: anything may come in. */
type RpcMessage = Record<string, unknown>;

interface RpcError {
  code: number;
  message: string;
}

/** Who makes a call (control.checkCaller): its current id, or the reason for the agent. */
type Caller = { ok: true; callerId: string } | { ok: false; error: string };

interface RpcContext {
  resolveCaller: () => Caller | Promise<Caller>;
  signal: AbortSignal;
  /** The folder of a connection that serves a whole folder (OpenCode's). */
  folder?: string;
}

/** What runs the tools: the sessions' core, with what it says to some callers only (merge-queue/session-bridge.ts), or that of the apps outside Axiboard (external/). */
type RpcControl = Pick<SessionControl, 'call' | 'tools'> & {
  toolsFor?: (asker: Asker) => Promise<unknown[]>;
  /** What is said after INSTRUCTIONS. */
  instructionsFor?: (asker: Asker) => Promise<string>;
  /** What is said in place of INSTRUCTIONS, which are for a session. */
  instructions?: (asker: Asker) => string;
  /** Whether who calls may have an image: only a session does, never an app outside Axiboard. */
  givesImages?: boolean;
};

export type RpcAnswer = { jsonrpc: '2.0'; id: unknown; result?: unknown; error?: RpcError };

interface Logger {
  error: (...args: unknown[]) => void;
}

// The first one is the answer to a client that asks for any other.
const PROTOCOL_VERSIONS: string[] = ['2025-06-18', '2025-03-26'];

const PARSE_ERROR: RpcError = { code: -32700, message: 'Parse error' };
const INVALID_REQUEST: RpcError = { code: -32600, message: 'Invalid Request' };
const METHOD_NOT_FOUND: RpcError = { code: -32601, message: 'Method not found' };
const INVALID_PARAMS: RpcError = { code: -32602, message: 'Invalid params' };
const INTERNAL_ERROR: RpcError = { code: -32603, message: 'Internal error' };

const HOST = '127.0.0.1';
const ENDPOINT = '/mcp';
const MAX_BODY_BYTES = 1024 * 1024;
// How long a refused client may go on sending before its connection closes.
const LINGER_MS = 500;
const PORT_NOT_AVAILABLE = new Set<string | undefined>(['EADDRINUSE', 'EACCES']);

// --- JSON-RPC ---

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
// A number too big to be one is read as Infinity, and cannot be sent back.
const isId = (value: unknown): value is string | number => typeof value === 'string' || Number.isFinite(value);

/** 'request', 'notification' or 'response', or null when it is not one JSON-RPC 2.0 message. */
function messageKind(message: unknown): 'request' | 'notification' | 'response' | null {
  if (!isObject(message) || message.jsonrpc !== '2.0') return null;
  if (message.id === undefined) return 'notification';
  if (!isId(message.id)) return null;
  return message.method === undefined ? 'response' : 'request';
}

/** The id of the request that a message cancels, or undefined when it is not a cancellation. */
export function cancelledRequest(message: unknown): unknown {
  if (messageKind(message) !== 'notification' || fieldsOf(message).method !== 'notifications/cancelled') return undefined;
  return fieldsOf(fieldsOf(message).params).requestId;
}

function isToolCall(params: unknown): params is { name: string; arguments?: Record<string, unknown> } {
  return isObject(params) && typeof params.name === 'string' && (params.arguments === undefined || isObject(params.arguments));
}

/** What MCP gets of a call. */
function resultOf(outcome: CallOutcome, givesImages: boolean): ToolResult {
  if (!outcome.ok) return textResult(outcome.error, true);
  // A tool that answers in words for the agent to read (show_ui, ui_reference) gives them as they are.
  if ('text' in outcome) return textResult(outcome.text, false);
  return outcome.value instanceof ImageAnswer ? imageResult(outcome.value, givesImages) : textResult(JSON.stringify(outcome.value), false);
}

/** What who connects is told of the tools. */
async function instructionsOf(control: RpcControl, asker: () => Promise<Asker>): Promise<string> {
  if (control.instructions) return control.instructions(await asker());
  const more = control.instructionsFor ? await control.instructionsFor(await asker()) : '';
  return more ? `${INSTRUCTIONS}\n${more}` : INSTRUCTIONS;
}

/**
 * Returns handleRpc(message, { resolveCaller, signal }), which resolves the
 * answer to a parsed message, or null when it gets none. It never rejects.
 *   resolveCaller()  who makes this call: { ok: true, callerId }, or { ok: false, error }
 *                    with the reason for the agent (control.checkCaller). It may be async,
 *                    and is asked only to run a tool. Nothing in the message says who calls.
 *   signal           aborted when the call is cancelled
 *   folder           the folder the connection serves, when it serves one
 */
export function createRpcHandler({ control, log, appVersion }: { control: RpcControl; log: Logger; appVersion: string }) {
  async function callTool({ name, arguments: args = {} }: { name: string; arguments?: Record<string, unknown> }, { resolveCaller, signal }: RpcContext) {
    const caller = await resolveCaller();
    return resultOf(caller.ok ? await control.call(caller.callerId, name, args, { signal }) : caller, control.givesImages ?? false);
  }

  /** Who asks what there is to use. */
  async function askerOf({ resolveCaller, folder }: RpcContext): Promise<Asker> {
    const caller = await resolveCaller();
    return { callerId: caller.ok ? caller.callerId : null, ...(folder === undefined ? {} : { folder }) };
  }

  async function initialize(params: unknown, context: RpcContext) {
    const asked = PROTOCOL_VERSIONS.find(version => version === fieldsOf(params).protocolVersion);
    return {
      protocolVersion: asked ?? PROTOCOL_VERSIONS[0],
      capabilities: { tools: {} },
      serverInfo: { name: 'axiboard', version: appVersion },
      instructions: await instructionsOf(control, () => askerOf(context)),
    };
  }

  /** A request's { result } or { error }. */
  async function answerTo({ method, params }: RpcMessage, context: RpcContext): Promise<{ result?: unknown; error?: RpcError }> {
    switch (method) {
      case 'initialize': return { result: await initialize(params, context) };
      case 'ping': return { result: {} };
      case 'tools/list': return { result: { tools: control.toolsFor ? await control.toolsFor(await askerOf(context)) : control.tools() } };
      case 'tools/call': return isToolCall(params) ? { result: await callTool(params, context) } : { error: INVALID_PARAMS };
      default: return { error: METHOD_NOT_FOUND };
    }
  }

  return async function handleRpc(message: unknown, context: RpcContext): Promise<RpcAnswer | null> {
    const kind = messageKind(message);
    const { id } = fieldsOf(message);
    if (!kind) return { jsonrpc: '2.0', id: isId(id) ? id : null, error: INVALID_REQUEST };
    if (kind !== 'request') return null;
    try {
      return { jsonrpc: '2.0', id, ...await answerTo(fieldsOf(message), context) };
    } catch (err) {
      log.error('[session-control] could not answer a request', err);
      return { jsonrpc: '2.0', id, error: INTERNAL_ERROR };
    }
  };
}

// --- HTTP ---

/**
 * Every value of a header, as it was sent. Node's other lists of headers are
 * not enough for a check: headersDistinct throws on some names in Electron's
 * Node (__proto__, constructor), and headers joins or drops repeated ones.
 */
export function headerValues(req: http.IncomingMessage, name: string): string[] {
  return req.rawHeaders.filter((_value, i) => i % 2 === 1 && req.rawHeaders[i - 1].toLowerCase() === name);
}

/** The status that refuses a request before its token is looked at, or null. */
export function refusalStatus(req: http.IncomingMessage): number | null {
  const hosts = headerValues(req, 'host');
  const port = req.socket.localPort;
  const isOurHost = hosts.length === 1 && [`${HOST}:${port}`, `localhost:${port}`].includes(hosts[0]);
  if (headerValues(req, 'origin').length > 0 || !isOurHost) return 403;
  if (String(req.url).split('?')[0] !== ENDPOINT) return 404;
  return req.method === 'POST' ? null : 405;
}

/** Does a request have exactly one Expect, for 100-continue and nothing else? */
export function expectsContinue(req: http.IncomingMessage): boolean {
  const expected = headerValues(req, 'expect');
  return expected.length === 1 && expected[0].toLowerCase() === '100-continue';
}

// Of several Authorization headers, Node keeps only the first. It is read here
// once, so the token that is checked is always the one that is used.
export function bearerToken(req: http.IncomingMessage): string | null {
  return /^Bearer +(\S+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? null;
}

export function reply(res: http.ServerResponse, status: number, answer: RpcAnswer | null = null): void {
  const text = answer ? JSON.stringify(answer) : '';
  res.writeHead(status, { ...(answer && { 'Content-Type': 'application/json' }), 'Content-Length': Buffer.byteLength(text) });
  res.end(text);
}

/**
 * Refuse a request without using its body, and close its connection. If that
 * closed while the client is still sending, the client could lose the answer.
 * So the answer goes out at once, and what comes after it is thrown away, for
 * a moment at most.
 */
export function refuse(req: http.IncomingMessage, res: http.ServerResponse, status: number): void {
  res.writeHead(status, { ...(status === 405 && { Allow: 'POST' }), 'Content-Length': 0, Connection: 'close' });
  res.flushHeaders();
  const timer = setTimeout(() => res.end(), LINGER_MS);
  finished(req.resume(), { writable: false }, () => {
    clearTimeout(timer);
    res.end();
  });
}

/** A request's body, or null when it is too long. Rejects when the connection closes before its end. */
export function readBody(req: http.IncomingMessage, res: http.ServerResponse): Promise<string | null> {
  if (Number(req.headers['content-length']) > MAX_BODY_BYTES) return Promise.resolve(null);
  // Such a client waits to be asked for its body (HTTP/1.0 has no such answer).
  // Node alone would ask for it before its token is looked at.
  if (expectsContinue(req) && req.httpVersion === '1.1') res.writeContinue();
  return new Promise<string | null>((resolve, reject) => {
    let chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) {
        chunks.push(chunk);
      } else {
        chunks = [];
        resolve(null);
      }
    });
    finished(req, { writable: false }, (err) => {
      if (err) reject(err);
      else resolve(Buffer.concat(chunks).toString('utf8'));
    });
  });
}

/** Listen on a port, or on a free one when that is in use or not allowed; resolves the port in use. */
export async function listen(server: http.Server, port: number, signal: AbortSignal): Promise<number> {
  signal.throwIfAborted();
  server.listen(port, HOST);
  try {
    await once(server, 'listening', { signal });
  } catch (err) {
    if (port === 0 || !PORT_NOT_AVAILABLE.has(codeOf(err))) throw err;
    return listen(server, 0, signal);
  }
  signal.throwIfAborted(); // stopped in the meantime
  return listeningPort(server);
}

type RpcHandler = ReturnType<typeof createRpcHandler>;

/** A call in progress. Nothing else is kept from one request to the next, and this only serves to cancel them. */
interface Call {
  socket: Socket;
  token: string | null;
  id: unknown;
  controller: AbortController;
}

/** Whose message is run, and where it came from. */
type Sender = { socket: Socket; token: string | null; sessionId: string };

function createCalls(handleRpc: RpcHandler, control: SessionControl) {
  const calls = new Set<Call>();

  function abort(matches: (call: { socket: Socket; token: string | null; id: unknown }) => boolean): void {
    for (const call of calls) if (matches(call)) call.controller.abort();
  }

  /**
   * The answer to a message. A session's calls are found by its token: that
   * stays the same when its id changes, and no other session ever has it.
   */
  async function run(message: unknown, { socket, token, sessionId }: Sender) {
    const cancelledId = cancelledRequest(message);
    if (cancelledId !== undefined) abort(call => call.token === token && call.id === cancelledId);

    const call = { socket, token, id: fieldsOf(message).id, controller: new AbortController() };
    calls.add(call);
    try {
      return await handleRpc(message, { resolveCaller: () => control.checkCaller(sessionId), signal: call.controller.signal });
    } finally {
      calls.delete(call);
    }
  }

  function abortAll(): void {
    abort(() => true);
    calls.clear();
  }

  return { run, abort, abortAll };
}

type Calls = ReturnType<typeof createCalls>;

/** The body of an accepted request; null once the request is refused, or nobody waits for its answer. */
async function acceptedBody(req: http.IncomingMessage, res: http.ServerResponse): Promise<string | null> {
  if (headerValues(req, 'expect').length > 0 && !expectsContinue(req)) {
    refuse(req, res, 417);
    return null;
  }
  let body: string | null;
  try {
    body = await readBody(req, res);
  } catch {
    return null; // nobody waits for the answer any more
  }
  if (body === null) refuse(req, res, 413);
  return body;
}

/** What answering a request needs. */
interface Answering {
  tokens: ControlTokens;
  run: Calls['run'];
}

/** Runs the message of a body that arrived, and answers it. */
async function answerBody({ tokens, run }: Answering, req: http.IncomingMessage, res: http.ServerResponse, { token, body }: { token: string | null; body: string }): Promise<void> {
  const { socket } = req;
  // Nobody waits for this call, and its connection's close may come too late to stop it.
  if (socket.destroyed) return;
  // A body can take minutes to arrive. By now the session may have another
  // id, another session its old one, and this may no longer be its token.
  // Nothing else runs between this and the check of the caller.
  const sessionId = tokens.resolve(token);
  if (!sessionId) {
    refuse(req, res, 401);
    return;
  }

  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    reply(res, 400, { jsonrpc: '2.0', id: null, error: PARSE_ERROR });
    return;
  }
  const answer = await run(message, { socket, token, sessionId });
  reply(res, answer ? 200 : 202, answer);
}

function createRequestListener(answering: Answering, log: Logger) {
  const { tokens } = answering;

  /** `onAccepted` is called once the request's token is accepted. */
  async function handleRequest(req: http.IncomingMessage, res: http.ServerResponse, onAccepted: () => void): Promise<void> {
    const status = refusalStatus(req);
    if (status) {
      refuse(req, res, status);
      return;
    }
    const token = bearerToken(req);
    if (!tokens.resolve(token)) {
      refuse(req, res, 401);
      return;
    }
    onAccepted();
    const body = await acceptedBody(req, res);
    if (body !== null) await answerBody(answering, req, res, { token, body });
  }

  return function onRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
    let isAccepted = false;
    handleRequest(req, res, () => { isAccepted = true; }).catch((err: unknown) => {
      // Before that, anybody may have sent it, as often as they like.
      if (isAccepted) log.error('[session-control] could not handle a request', err);
      if (res.headersSent) res.destroy();
      else refuse(req, res, 500);
    });
  };
}

interface Opened {
  server: http.Server;
  port: number | null;
  starting: AbortController;
  started: Promise<number>;
}

interface ServerEvents {
  onRequest: (req: http.IncomingMessage, res: http.ServerResponse) => void;
  /** A connection closed. */
  onClose: (socket: Socket) => void;
  /** The server does not listen and will not. */
  onFailed: (opened: Opened) => void;
  log: Logger;
}

function openServer(wantedPort: number, { onRequest, onClose, onFailed, log }: ServerEvents): Opened {
  // Node limits only how long a request takes to arrive (requestTimeout). An
  // answer may take as long as the longest wait, so server.timeout stays 0.
  // A missing Host is refused here, like a wrong one.
  const server = http.createServer({ requireHostHeader: false }, onRequest);
  server.timeout = 0;
  // By default, Node drops the headers after the first 1000 or so: an Origin
  // among them would not be seen. Their total size still has a limit.
  server.maxHeadersCount = 0;
  // Node would answer a request with an Expect by itself, before any check.
  server.on('checkContinue', onRequest);
  server.on('checkExpectation', onRequest);
  const opened: Opened = { server, port: null, starting: new AbortController(), started: Promise.resolve(wantedPort) };
  // Not the request's or the answer's own events: the request's 'close' comes
  // as soon as its body is read, and an answer may still be waiting its turn.
  server.on('connection', (socket: Socket) => {
    socket.once('close', () => onClose(socket));
  });
  server.on('error', (err) => {
    // Before it listens, start rejects with it.
    if (opened.port !== null) log.error('[session-control] an error in the MCP server', err);
  });
  opened.started = listen(server, wantedPort, opened.starting.signal).then((port) => {
    opened.port = port;
    return port;
  }).catch((err: unknown) => {
    onFailed(opened);
    throw err;
  });
  return opened;
}

/**
 * The server for Claude and Codex. `control` is the core (createSessionControl),
 * and `tokens` is createControlTokens.
 *   start(port)  resolves the port it listens on: `port` (0 for any free one), or a free
 *                one when that is in use or not allowed. Rejects on any other error, or
 *                when it is stopped first. Once started, it only resolves the port in use
 *   stop()       aborts every call and closes every connection; resolves when it is
 *                closed. It may come at any time, and start may come after it
 *   url()        the address for the CLIs, or '' when it does not listen
 */
export function createMcpHttpServer({ control, tokens, log, appVersion }: { control: SessionControl; tokens: ControlTokens; log: Logger; appVersion: string }) {
  const calls = createCalls(createRpcHandler({ control, log, appVersion }), control);
  const onRequest = createRequestListener({ tokens, run: calls.run }, log);

  let current: Opened | null = null; // from start to stop: { server, port (null until it listens), starting, started }
  let closed: Promise<void> = Promise.resolve(); // when the last one stopped is closed

  const open = (wantedPort: number): Opened => openServer(wantedPort, {
    onRequest,
    log,
    onClose: socket => { calls.abort(call => call.socket === socket); },
    onFailed: (opened) => { if (current === opened) current = null; },
  });

  async function start(port: number): Promise<number> {
    current ??= open(port);
    return current.started;
  }

  function stop(): Promise<void> {
    if (current) {
      const { server, starting } = current;
      current = null;
      starting.abort();
      closed = new Promise<void>((resolve) => { server.close(() => resolve()); });
      server.closeAllConnections();
    }
    calls.abortAll();
    return closed;
  }

  function url(): string {
    return current?.port ? `http://${HOST}:${current.port}${ENDPOINT}` : '';
  }

  return { start, stop, url };
}
