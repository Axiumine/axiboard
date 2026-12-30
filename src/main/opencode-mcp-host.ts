// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's tools for OpenCode sessions (design 5b). OpenCode 2 keeps its
// MCP servers in its shared service, one set per folder, so a token per
// session cannot work. Instead the app connects to the service through its
// client-mcp route, once for each real folder, and serves the tools there,
// with the same answers as the HTTP server (session-control-mcp.js).
//
// Every session in the folder sees the tools. Who calls is the session id that
// OpenCode puts in each call's _meta (opencode-caller.js): any other session is
// refused, call by call.
//
// A connection is lost when the service restarts or reloads the folder. The
// app then tries again, every 100 ms for 30 s and then less and less often,
// reading the registration again each time. Only a connection that served
// (the tools were listed on it) and then closed for another reason than a
// failed attach (1011) counts as a recovery: one that opens and closes, or
// whose attach fails even after the tools were listed, keeps backing off. A
// call whose connection closes, or which OpenCode cancels, stops waiting, and
// its result is never sent anywhere.

import type WebSocketClass from 'ws';
import type { ClientOptions } from 'ws';
import { fieldsOf, isList } from '../common/unknown-values';
import { cancelledRequest } from './session-control-mcp';

const ROUTE = '/api/experimental/client-mcp';
const MAX_FRAME_BYTES = 1024 * 1024;
export const LINGER_MS = 60_000; // how long a folder stays connected after its last session
const SETTLE_MS = 100; // OpenCode does not say when its list of tools is ready
const FAST_RETRY_MS = 100;
const FAST_RETRIES_FOR_MS = 30_000;
const SLOWEST_RETRY_MS = 5_000;
// A connection that served this long has worked: an attach failure after it is a new one, said again.
const WORKED_FOR_MS = 5_000;
const HANDSHAKE_TIME_LIMIT_MS = 10_000;
const CONFIG_CLASH = '_app'; // after our name, where the user's configuration has a server with it

const PARSE_ERROR = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } };
const INVALID_REQUEST = { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };

type Json = Record<string, unknown>;
type Id = string | number;

type Found = { ok: true } | { ok: false; reason?: string };

/** What the host uses of createOpencodeService's service. */
interface HostService {
  discover(options?: { signal?: AbortSignal }): Promise<Found>;
  request(method: string, path: string, options?: { directory?: string; body?: unknown; signal?: AbortSignal }): Promise<{ status: number; body: unknown }>;
  supportsClientMcp(): Promise<string>;
  socket(path: string, params?: Record<string, string | number>): { url: string; headers: Record<string, string> } | null;
}

/** The reply of createRpcHandler's handler. */
interface RpcReply {
  result?: unknown;
}

interface Timers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
  now(): number;
}

interface Logger {
  warn(message: string): void;
}

interface Link {
  socket: WebSocketClass;
  calls: Map<unknown, Set<AbortController>>; // by the call's id
  isOpen: boolean;
  servedAt: number | null;
}

interface Entry {
  folder: string;
  holders: Set<unknown>;
  state: string;
  link: Link | null;
  name: string | null;
  isReady: boolean;
  isSettling: boolean;
  waiters: Set<(value: boolean) => void>;
  lostAt: number | null;
  delay: number;
  lastClose: number | null;
  retryTimer: unknown;
  closeTimer: unknown;
}

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const isId = (value: unknown): value is Id => typeof value === 'string' || typeof value === 'number';

/** The answer of the handler to a message; null when it gives none, or is no handler. */
async function replyOf(handleRpc: unknown, message: unknown, options: { resolveCaller: () => unknown; signal: AbortSignal; folder: string }): Promise<RpcReply | null> {
  const reply: unknown = typeof handleRpc === 'function' ? await Reflect.apply(handleRpc, undefined, [message, options]) : null;
  return isObject(reply) ? reply : null;
}

/**
 * Every WebSocket to the service is made with these. No agent, so nothing can
 * send it through a proxy: `ws` connects straight to the loopback address.
 */
export function socketOptions(headers: Record<string, string>): ClientOptions {
  return { headers, maxPayload: MAX_FRAME_BYTES, perMessageDeflate: false, handshakeTimeout: HANDSHAKE_TIME_LIMIT_MS, followRedirects: false };
}

/** Does GET /api/mcp's answer list a configured server with this name? OpenCode lists them in `data`. */
function hasServer(answer: unknown, name: string): boolean {
  return isObject(answer) && isList(answer.data) && answer.data.some((server) => fieldsOf(server).name === name);
}

/**
 * Does GET /api/config's answer name a server with this name? It is a list of
 * layers; a file's has its servers in info.mcp.servers, in both of OpenCode's
 * forms. It names a project's server at once, where /api/mcp lists it only once
 * OpenCode has started it, 0.3 to 0.6 s after the folder's first load.
 */
function isConfigured(answer: unknown, name: string): boolean {
  return (
    isList(answer) &&
    answer.some((layer) => {
      const { servers } = fieldsOf(fieldsOf(fieldsOf(layer).info).mcp);
      return isObject(servers) && Object.hasOwn(servers, name);
    })
  );
}

/**
 * Has the folder a server with this name already, by either answer? Null when
 * /api/mcp cannot tell: not 200, or with `strict`, not its list. A
 * configuration that cannot be read leaves /api/mcp's answer alone. The tools'
 * name and the code graph (opencode-graph.js) both ask this.
 */
export async function hasServerIn(service: Pick<HostService, 'request'>, folder: string, name: string, { strict = false }: { strict?: boolean } = {}): Promise<boolean | null> {
  const listed = await service.request('GET', '/api/mcp', { directory: folder });
  if (listed.status !== 200 || (strict && !isList(fieldsOf(listed.body).data))) return null;
  const configured = await service.request('GET', '/api/config', { directory: folder });
  return hasServer(listed.body, name) || (configured.status === 200 && isConfigured(configured.body, name));
}

interface HostOptions {
  service: HostService;
  handleRpc: unknown; // createRpcHandler's, as the wiring hands it over
  callerOf: (meta: unknown, folder: string) => unknown;
  name: string;
  WebSocket: typeof WebSocketClass;
  realpath: (folder: string) => string;
  timers: Timers;
  log: Logger;
}

/** The connections to one state folder's service. */
type Host = HostOptions & {
  folders: Map<string, Entry>; // real folder → its connection
  isClosed: boolean;
};

function realOf(host: Host, folder: string): string | null {
  try {
    return host.realpath(folder);
  } catch {
    return null;
  }
}

const entryOf = (host: Host, folder: string): Entry | undefined => host.folders.get(folder) ?? host.folders.get(realOf(host, folder) ?? folder);
const isGone = (host: Host, entry: Entry): boolean => host.folders.get(entry.folder) !== entry;
const wait = (host: Host, ms: number): Promise<void> =>
  new Promise<void>((resolve) => {
    host.timers.setTimeout(resolve, ms);
  });

function settle(entry: Entry, value: boolean): void {
  for (const resolve of entry.waiters) resolve(value);
  entry.waiters.clear();
}

// --- Connecting ---

/**
 * The name for a folder: ours, unless its configuration already has a server
 * with it, by either answer. Null when /api/mcp cannot tell; a configuration
 * that cannot be read leaves /api/mcp's answer alone, as before.
 */
async function nameIn({ service, name }: Host, folder: string): Promise<string | null> {
  const isTaken = await hasServerIn(service, folder, name);
  if (isTaken === null) return null;
  return isTaken ? `${name}${CONFIG_CLASH}` : name;
}

function retry(host: Host, entry: Entry, { slow = false }: { slow?: boolean } = {}): void {
  entry.state = 'waiting';
  const now = host.timers.now();
  entry.lostAt ??= now;
  let delay = FAST_RETRY_MS;
  if (slow || now - entry.lostAt >= FAST_RETRIES_FOR_MS) {
    delay = Math.min(SLOWEST_RETRY_MS, Math.max(2 * FAST_RETRY_MS, 2 * entry.delay));
    entry.delay = delay;
  }
  entry.retryTimer = host.timers.setTimeout(() => void connect(host, entry), delay);
}

/** Opens the folder's connection under `serverName` and follows it; false when there is none to open. */
function openSocket(host: Host, entry: Entry, serverName: string | null): boolean {
  const target = serverName && host.service.socket(ROUTE, { 'location[directory]': entry.folder, name: serverName });
  if (!target) return false;
  let socket: WebSocketClass;
  try {
    socket = new host.WebSocket(target.url, socketOptions(target.headers));
  } catch {
    return false;
  }
  const link: Link = { socket, calls: new Map(), isOpen: false, servedAt: null };
  entry.link = link;
  entry.name = serverName;
  socket.on('open', () => {
    if (entry.link !== link) return;
    link.isOpen = true;
    entry.state = 'open';
  });
  socket.on('message', (data: unknown, isBinary: boolean) => {
    void onMessage(host, entry, link, { data, isBinary });
  });
  socket.on('close', (code: number) => onClose(host, entry, { link, code }));
  socket.on('error', () => {}); // its close follows, and its text may quote the request
  return true;
}

async function connect(host: Host, entry: Entry): Promise<void> {
  entry.state = 'connecting';
  entry.retryTimer = null;
  const found = await host.service.discover();
  if (isGone(host, entry)) return;
  if (!found.ok) {
    retry(host, entry);
    return;
  }
  const support = await host.service.supportsClientMcp();
  if (isGone(host, entry)) return;
  if (support === 'no') {
    entry.state = 'unsupported';
    settle(entry, false);
    return;
  }
  if (support !== 'yes') {
    retry(host, entry);
    return;
  }
  const serverName = await nameIn(host, entry.folder);
  if (isGone(host, entry)) return;
  if (!openSocket(host, entry, serverName)) retry(host, entry);
}

function stopCalls(link: Link): void {
  link.isOpen = false;
  for (const controllers of link.calls.values()) for (const controller of controllers) controller.abort();
  link.calls.clear();
}

function onClose(host: Host, entry: Entry, { link, code }: { link: Link; code: number }): void {
  stopCalls(link);
  if (entry.link !== link) return;
  entry.link = null;
  entry.isReady = false;
  const isFailedAttach = code === 1011;
  if (link.servedAt !== null && !isFailedAttach) {
    entry.lostAt = null;
    entry.delay = 0;
  }
  // The service could not attach the tools to the folder: no reason to hurry, and said once until it changes,
  // or after a connection that worked. One that lists the tools and fails at once has not worked.
  const hasWorked = link.servedAt !== null && host.timers.now() - link.servedAt >= WORKED_FOR_MS;
  if (isFailedAttach && (entry.lastClose !== 1011 || hasWorked)) host.log.warn(`[opencode] the service could not attach Axiboard's tools in ${entry.folder}`);
  entry.lastClose = code;
  retry(host, entry, { slow: isFailedAttach });
}

// --- Messages ---

function send(link: Link, message: unknown): void {
  if (link.isOpen) link.socket.send(JSON.stringify(message));
}

function onMessage(host: Host, entry: Entry, link: Link, { data, isBinary }: { data: unknown; isBinary: boolean }): Promise<void> | void {
  if (entry.link !== link) return;
  const text = isBinary ? null : String(data);
  if (text === null || Buffer.byteLength(text) > MAX_FRAME_BYTES) {
    send(link, INVALID_REQUEST);
    return;
  }
  let message: unknown;
  try {
    message = JSON.parse(text);
  } catch {
    send(link, PARSE_ERROR);
    return;
  }
  const cancelled = cancelledRequest(message);
  if (cancelled !== undefined) {
    for (const controller of link.calls.get(cancelled) ?? []) controller.abort();
    return undefined;
  }
  return answer(host, entry, { link, message });
}

/** Keeps what stops a call, under its id: a cancel that names it, or the close of its connection. */
function keepCall(link: Link, id: unknown, controller: AbortController): void {
  const running = link.calls.get(id) ?? new Set<AbortController>();
  link.calls.set(id, running.add(controller));
}

function dropCall(link: Link, id: unknown, controller: AbortController): void {
  const controllers = link.calls.get(id);
  controllers?.delete(controller);
  if (controllers?.size === 0) link.calls.delete(id);
}

/** Each call is this connection's: only a cancel on it, or its close, stops it. */
async function answer(host: Host, entry: Entry, { link, message }: { link: Link; message: unknown }): Promise<void> {
  const msg = fieldsOf(message);
  const id = msg.id;
  const controller = new AbortController();
  const isCall = msg.method === 'tools/call' && isId(id);
  if (isCall) keepCall(link, id, controller);
  let reply: RpcReply | null | undefined;
  try {
    reply = await replyOf(host.handleRpc, message, { resolveCaller: () => host.callerOf(fieldsOf(msg.params)._meta, entry.folder), signal: controller.signal, folder: entry.folder });
  } finally {
    dropCall(link, id, controller);
  }
  // MCP: a cancelled request gets no answer.
  if (!reply || controller.signal.aborted) return;
  send(link, reply);
  if (msg.method === 'tools/list' && reply.result) {
    link.servedAt ??= host.timers.now();
    void toolsListed(host, entry, link);
  }
}

/** Ready: the tools were listed, then the service answered for the folder, then a moment passed. */
async function toolsListed(host: Host, entry: Entry, link: Link): Promise<void> {
  if (entry.isReady || entry.isSettling) return;
  entry.isSettling = true;
  try {
    for (;;) {
      const { status } = await host.service.request('GET', '/api/mcp', { directory: entry.folder });
      if (entry.link !== link || isGone(host, entry)) return;
      await wait(host, SETTLE_MS);
      if (entry.link !== link || isGone(host, entry)) return;
      if (status > 0) break;
    }
    entry.isReady = true;
    settle(entry, true);
  } finally {
    entry.isSettling = false;
  }
}

// --- Folders ---

function retain(host: Host, folder: string, launchId: unknown): string | null {
  const real = realOf(host, folder);
  if (!real || host.isClosed) return null;
  let entry: Entry | undefined = host.folders.get(real);
  if (!entry) {
    entry = {
      folder: real,
      holders: new Set(),
      state: 'new',
      link: null,
      name: null,
      isReady: false,
      isSettling: false,
      waiters: new Set(),
      lostAt: null,
      delay: 0,
      lastClose: null,
      retryTimer: null,
      closeTimer: null,
    };
    host.folders.set(real, entry);
  }
  entry.holders.add(launchId);
  if (entry.closeTimer) host.timers.clearTimeout(entry.closeTimer);
  entry.closeTimer = null;
  // A new session tries at once, also during a backoff, and asks again a service that had no route.
  if (entry.state === 'waiting' && entry.retryTimer) host.timers.clearTimeout(entry.retryTimer);
  if (['new', 'waiting', 'unsupported'].includes(entry.state)) {
    entry.lostAt = null;
    entry.delay = 0;
    void connect(host, entry);
  }
  return real;
}

function shut(host: Host, entry: Entry): void {
  if (isGone(host, entry)) return;
  host.folders.delete(entry.folder);
  for (const timer of [entry.retryTimer, entry.closeTimer]) if (timer) host.timers.clearTimeout(timer);
  entry.state = 'closed';
  settle(entry, false);
  const { link } = entry;
  entry.link = null;
  if (!link) return;
  stopCalls(link);
  try {
    link.socket.close(1000);
  } catch {
    // Closed already, or never open: its calls are stopped either way.
  }
}

function release(host: Host, folder: string, launchId: unknown): void {
  const entry = entryOf(host, folder);
  if (!entry || !entry.holders.delete(launchId) || entry.holders.size > 0) return;
  entry.closeTimer = host.timers.setTimeout(() => shut(host, entry), LINGER_MS);
}

function ready(host: Host, folder: string): Promise<boolean> {
  const entry = entryOf(host, folder);
  if (!entry || entry.state === 'unsupported') return Promise.resolve(false);
  if (entry.isReady) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    entry.waiters.add(resolve);
  });
}

function close(host: Host): void {
  host.isClosed = true;
  for (const entry of [...host.folders.values()]) shut(host, entry);
}

/**
 *   service      createOpencodeService's, for one state folder
 *   handleRpc    createRpcHandler's
 *   callerOf(meta, folder)  { ok: true, callerId } or { ok: false, error }, for each call
 *   name         the server's name (opencode-tools.js serverName)
 *   WebSocket    `ws`'s class; realpath, timers ({ setTimeout, clearTimeout, now }), log
 * Returns:
 *   retain(folder, launchId)   the real folder, connected from now on; null when it is not there
 *   release(folder, launchId)  the folder closes 60 s after its last launch lets it go
 *   ready(folder)              resolves true once its tools are there, false when they will not be
 *   serverName(folder)         the name of its connection
 *   close()                    every connection, for good
 */
export function createOpencodeMcpHost(options: HostOptions) {
  const host: Host = { ...options, folders: new Map(), isClosed: false };
  return {
    retain: (folder: string, launchId: unknown) => retain(host, folder, launchId),
    release: (folder: string, launchId: unknown) => release(host, folder, launchId),
    ready: (folder: string) => ready(host, folder),
    serverName: (folder: string): string | null => entryOf(host, folder)?.name ?? null,
    close: () => close(host),
  };
}
