// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graph (codebase-memory-mcp, CBM) for OpenCode sessions (design
// 5d). OpenCode 2 keeps its MCP servers in its shared service, one set per
// folder, so the app adds CBM to the service for a session's folder, when the
// user's own configuration has none. It never replaces, hides or turns on a
// server of anybody's: a server with CBM's name that the folder lists or
// configures, connected or not, is left as it is.
//
// On a folder's first load, OpenCode lists a project's own server 0.3 to 0.6 s
// late, and 2.4.1's configuration may not name it yet: before a PUT in a folder
// that this run has not named in this service, both are asked again a second
// later.
//
// The service loses what was added when it restarts or lets the folder go. So
// while a session holds the folder, it is made sure of again when the service
// has a new id (a restart) and every 5 minutes. A release stops that and takes
// nothing away. Only remove() takes it away, when the graph is turned off, and
// only when this run added it to the same service and the user's
// configuration still has no CBM: a DELETE would hide a server of theirs with
// that name too. CBM starts in the session's folder (`cwd`), because it may
// index the folder it starts in, and keeps its own cache.

import { isRecentVersion } from './opencode-service';
import { hasServerIn } from './opencode-mcp-host';
import { fieldsOf, isList } from '../common/unknown-values';

const ROUTE = '/api/experimental/mcp/';
export const CHECK_EVERY_MS = 5 * 60 * 1000;
// How often the service's id is looked at while a folder is held, for a restart.
export const WATCH_EVERY_MS = 2000;
// After a check that could not tell, the next one comes this long after, then twice as long, up to CHECK_EVERY_MS.
const FIRST_RETRY_MS = WATCH_EVERY_MS;
// How long an added server may take to say it is connected, asked this often.
const CONNECT_WAIT_MS = 10_000;
const CONNECT_POLL_MS = 200;
// How long after a folder's first naming its server is looked for again, before a PUT.
export const FIRST_LOAD_MS = 1000;
const NEED_VERSION = 'the code graph needs OpenCode 2.4.1 or newer, with its route for MCP servers';

type Json = Record<string, unknown>;

/** The server the graph adds: a name and its configuration. */
interface GraphServer {
  name: string;
  config: Json;
}

type FoundService = { ok: true; id: string; version: string; url?: string } | { ok: false; reason?: string };

/** What the graph uses of createOpencodeService's service. */
interface GraphService {
  discover(options?: { signal?: AbortSignal }): Promise<FoundService>;
  request(method: string, path: string, options?: { directory?: string; body?: unknown; signal?: AbortSignal }): Promise<{ status: number; body: unknown }>;
}

interface Timers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
  now(): number;
}

interface Logger {
  info(message: string): void;
  warn(message: string): void;
}

type Result = 'present' | 'added' | 'unavailable';

interface Entry {
  folder: string;
  server: GraphServer;
  holds: number;
  checkedIn: string | null;
  dueAt: number;
  retryMs: number;
  running: Promise<Result> | null;
}

interface Wait {
  resolve: () => void;
  timer: unknown;
}

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const isServer = (server: unknown): server is GraphServer => isObject(server) && typeof server.name === 'string' && /^[A-Za-z0-9_-]+$/.test(server.name) && isObject(server.config);

/** The state OpenCode gives a server of this name in GET /api/mcp's answer, or null. */
function statusOf(answer: unknown, name: string): string | null {
  const { data } = fieldsOf(answer);
  const listed = isList(data) ? data.map(fieldsOf).find((server) => server.name === name) : undefined;
  const { status } = fieldsOf(fieldsOf(listed).status);
  return typeof status === 'string' ? status : null;
}

interface GraphOptions {
  service: GraphService;
  registered: (folder: string) => unknown;
  realpath: (folder: string) => string;
  timers: Timers;
  log: Logger;
}

/** The graph's servers of one state folder's service. */
type Graphs = GraphOptions & {
  folders: Map<string, Entry>; // real folder → { folder, server, holds, checkedIn, dueAt, retryMs, running }
  added: Map<string, { serviceId: string; name: string }>; // real folder → { serviceId, name }: what this run added
  named: Map<string, string>; // real folder → the id of the service this run last named it in
  told: Set<string>; // the ids of the services said to be too old
  refusedIn: Set<string>; // the ids of the services whose refusal of a PUT was said
  sleeps: Set<Wait>;
  watchTimer: unknown;
  isClosed: boolean;
};

function realOf(graphs: Graphs, folder: string): string | null {
  try {
    return graphs.realpath(folder);
  } catch {
    return null;
  }
}

const entryOf = (graphs: Graphs, folder: string): Entry | undefined => graphs.folders.get(folder) ?? graphs.folders.get(realOf(graphs, folder) ?? folder);
const isHeld = (graphs: Graphs, entry: Entry): boolean => !graphs.isClosed && graphs.folders.get(entry.folder) === entry;

/** Whether the configuration has CBM; one that cannot be read cannot say no. */
function isRegistered(graphs: Graphs, folder: string): boolean {
  try {
    return !!graphs.registered(folder);
  } catch {
    return true;
  }
}

function sleep(graphs: Graphs, ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const wait: Wait = {
      resolve,
      timer: graphs.timers.setTimeout(() => {
        graphs.sleeps.delete(wait);
        resolve();
      }, ms),
    };
    graphs.sleeps.add(wait);
  });
}

/** Nothing waits any more: every folder is gone, or the app quits. */
function stopWaiting(graphs: Graphs): void {
  if (graphs.watchTimer) graphs.timers.clearTimeout(graphs.watchTimer);
  graphs.watchTimer = null;
  for (const wait of graphs.sleeps) {
    graphs.timers.clearTimeout(wait.timer);
    wait.resolve();
  }
  graphs.sleeps.clear();
}

function tellOnce(graphs: Graphs, serviceId: string): void {
  if (graphs.told.has(serviceId)) return;
  graphs.told.add(serviceId);
  graphs.log.info(`[opencode] ${NEED_VERSION}`);
}

// --- Making sure of one folder ---

/** One check at a time for a folder: a second call meanwhile gets the same answer. */
function check(graphs: Graphs, entry: Entry, found: FoundService | null = null): Promise<Result> {
  entry.running ??= make(graphs, entry, found).finally(() => {
    entry.running = null;
  });
  return entry.running;
}

/** Until the next check: 5 minutes after one that could tell, sooner after one that could not. */
function done(graphs: Graphs, entry: Entry, { serviceId, result, canTell = result !== 'unavailable' }: { serviceId: string; result: Result; canTell?: boolean }): Result {
  entry.checkedIn = serviceId;
  const retry = entry.retryMs ? entry.retryMs * 2 : FIRST_RETRY_MS;
  entry.retryMs = canTell ? 0 : Math.min(CHECK_EVERY_MS, retry);
  entry.dueAt = graphs.timers.now() + (canTell ? CHECK_EVERY_MS : entry.retryMs);
  return result;
}

/** Whether the folder has a server of that name, asked twice on the folder's first load in the service; null when it cannot be told. */
async function serverThere(graphs: Graphs, entry: Entry, name: string, serviceId: string): Promise<boolean | null> {
  const isFirstLoad = graphs.named.get(entry.folder) !== serviceId;
  graphs.named.set(entry.folder, serviceId);
  let isThere = await hasServerIn(graphs.service, entry.folder, name, { strict: true });
  if (isThere === false && isFirstLoad && isHeld(graphs, entry)) {
    await sleep(graphs, FIRST_LOAD_MS);
    if (isHeld(graphs, entry)) isThere = await hasServerIn(graphs.service, entry.folder, name, { strict: true });
  }
  return isThere;
}

/** Gives the service the folder's server, and waits for it to connect. */
async function addServer(graphs: Graphs, entry: Entry, serviceId: string, { name, config }: GraphServer): Promise<Result> {
  const put = await graphs.service.request('PUT', ROUTE + encodeURIComponent(name), { directory: entry.folder, body: { config: { ...config, cwd: entry.folder } } });
  if (put.status === 404) {
    tellOnce(graphs, serviceId);
    return done(graphs, entry, { serviceId, result: 'unavailable', canTell: true });
  }
  if (put.status !== 204 && put.status !== 200) {
    if (!graphs.refusedIn.has(serviceId)) {
      graphs.refusedIn.add(serviceId);
      graphs.log.warn(`[opencode] OpenCode's service refused the code graph's server (HTTP ${put.status})`);
    }
    return done(graphs, entry, { serviceId, result: 'unavailable' });
  }
  graphs.added.set(entry.folder, { serviceId, name });
  graphs.log.info(`[opencode] the code graph was added to OpenCode's service for ${entry.folder}`);
  return done(graphs, entry, { serviceId, result: (await isConnected(graphs, entry, name)) ? 'added' : 'unavailable' });
}

async function make(graphs: Graphs, entry: Entry, given: FoundService | null): Promise<Result> {
  const found = given ?? (await graphs.service.discover());
  if (!isHeld(graphs, entry) || !found.ok) return 'unavailable';
  const serviceId = found.id;
  if (!isRecentVersion(found.version)) {
    tellOnce(graphs, serviceId);
    return done(graphs, entry, { serviceId, result: 'unavailable', canTell: true });
  }
  if (isRegistered(graphs, entry.folder)) return done(graphs, entry, { serviceId, result: 'present' });
  const { server } = entry; // the one asked about is the one added, whatever another session brings meanwhile
  const isThere = await serverThere(graphs, entry, server.name, serviceId);
  if (!isHeld(graphs, entry)) return 'unavailable';
  if (isThere === null) return done(graphs, entry, { serviceId, result: 'unavailable' });
  if (isThere) return done(graphs, entry, { serviceId, result: 'present' });
  return addServer(graphs, entry, serviceId, server);
}

/** Once OpenCode says the server it was given is connected; false when it failed, or did not say in time. */
async function isConnected(graphs: Graphs, entry: Entry, name: string): Promise<boolean> {
  const giveUpAt = graphs.timers.now() + CONNECT_WAIT_MS;
  for (;;) {
    const { status, body } = await graphs.service.request('GET', '/api/mcp', { directory: entry.folder });
    const state = status === 200 ? statusOf(body, name) : null;
    if (state === 'connected') return true;
    if (state === 'failed') {
      graphs.log.warn(`[opencode] the code graph did not start in ${entry.folder}`);
      return false;
    }
    if (!isHeld(graphs, entry) || graphs.timers.now() >= giveUpAt) return false;
    await sleep(graphs, CONNECT_POLL_MS);
  }
}

// --- While folders are held ---

function watch(graphs: Graphs): void {
  if (graphs.watchTimer || graphs.isClosed || !graphs.folders.size) return;
  graphs.watchTimer = graphs.timers.setTimeout(() => {
    void tick(graphs);
  }, WATCH_EVERY_MS);
}

/** A new service (a restart), or a check that is due: the folder is made sure of again. */
async function tick(graphs: Graphs): Promise<void> {
  graphs.watchTimer = null;
  if (graphs.isClosed || !graphs.folders.size) return;
  const found = await graphs.service.discover();
  if (found.ok) {
    for (const entry of graphs.folders.values()) {
      if (!entry.running && (entry.checkedIn !== found.id || graphs.timers.now() >= entry.dueAt)) void check(graphs, entry, found);
    }
  }
  watch(graphs);
}

// --- What the app calls ---

async function ensure(graphs: Graphs, folder: string, server: unknown): Promise<Result> {
  const real = realOf(graphs, folder);
  if (!real || graphs.isClosed || !isServer(server)) return 'unavailable';
  let entry: Entry | undefined = graphs.folders.get(real);
  if (!entry) {
    entry = { folder: real, server, holds: 0, checkedIn: null, dueAt: 0, retryMs: 0, running: null };
    graphs.folders.set(real, entry);
  }
  entry.holds += 1;
  entry.server = server;
  watch(graphs);
  return check(graphs, entry);
}

function release(graphs: Graphs, folder: string): void {
  const entry = entryOf(graphs, folder);
  if (!entry) return;
  entry.holds -= 1;
  if (entry.holds > 0) return;
  graphs.folders.delete(entry.folder);
  if (!graphs.folders.size) stopWaiting(graphs);
}

/** Takes away the server this run added for the folder, in the service it added it to, while nobody else configured CBM. */
async function takeAway(graphs: Graphs, real: string): Promise<boolean> {
  const ours = graphs.added.get(real);
  graphs.added.delete(real);
  if (!ours || graphs.isClosed) return false;
  const found = await graphs.service.discover();
  if (!found.ok || found.id !== ours.serviceId || isRegistered(graphs, real)) return false;
  const removed = await graphs.service.request('DELETE', ROUTE + encodeURIComponent(ours.name), { directory: real });
  const isRemoved = removed.status === 204 || removed.status === 200;
  if (isRemoved) graphs.log.info(`[opencode] the code graph was taken away from OpenCode's service for ${real}`);
  return isRemoved;
}

async function remove(graphs: Graphs, folder: string): Promise<boolean> {
  const real = realOf(graphs, folder) ?? folder;
  const entry = graphs.folders.get(real);
  if (entry) {
    graphs.folders.delete(real);
    if (!graphs.folders.size) stopWaiting(graphs);
    await entry.running;
  }
  return takeAway(graphs, real);
}

function close(graphs: Graphs): void {
  graphs.isClosed = true;
  graphs.folders.clear();
  stopWaiting(graphs);
}

/**
 *   service      createOpencodeService's, for one state folder
 *   registered(folder)  whether OpenCode's configuration has CBM for that folder
 *                (cbm-locator.js opencodeRegistered): the user's own, or the project's
 *   realpath, timers ({ setTimeout, clearTimeout, now }), log
 * Returns:
 *   ensure(folder, server)  held from now on; resolves 'present' (somebody's is
 *                           there), 'added' (connected) or 'unavailable'. Never rejects.
 *   release(folder)         one session less; the last one stops the checks, nothing is removed
 *   remove(folder)          the graph turned off: resolves true when this run's own was taken away
 *   close()                 the app quits: nothing more is asked, nothing is removed
 */
export function createOpencodeGraph(options: GraphOptions) {
  const graphs: Graphs = {
    ...options,
    folders: new Map(),
    added: new Map(),
    named: new Map(),
    told: new Set(),
    refusedIn: new Set(),
    sleeps: new Set(),
    watchTimer: null,
    isClosed: false,
  };
  return {
    ensure: (folder: string, server: unknown) => ensure(graphs, folder, server),
    release: (folder: string) => release(graphs, folder),
    remove: (folder: string) => remove(graphs, folder),
    close: () => close(graphs),
  };
}
