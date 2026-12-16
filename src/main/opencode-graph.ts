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
const NEED_VERSION = "the code graph needs OpenCode 2.4.1 or newer, with its route for MCP servers";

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
  const data = (answer as { data?: unknown } | null | undefined)?.data;
  const listed = Array.isArray(data) ? (data as Array<{ name?: unknown; status?: { status?: unknown } } | null | undefined>).find(server => server?.name === name) : null;
  return typeof listed?.status?.status === 'string' ? listed.status.status : null;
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
export function createOpencodeGraph({ service, registered, realpath, timers, log }: {
  service: GraphService;
  registered: (folder: string) => unknown;
  realpath: (folder: string) => string;
  timers: Timers;
  log: Logger;
}) {
  const folders = new Map<string, Entry>(); // real folder → { folder, server, holds, checkedIn, dueAt, retryMs, running }
  const added = new Map<string, { serviceId: string; name: string }>(); // real folder → { serviceId, name }: what this run added
  const named = new Map<string, string>(); // real folder → the id of the service this run last named it in
  const told = new Set<string>(); // the ids of the services said to be too old
  const refusedIn = new Set<string>(); // the ids of the services whose refusal of a PUT was said
  const sleeps = new Set<Wait>();
  let watchTimer: unknown = null;
  let isClosed = false;

  const realOf = (folder: string): string | null => {
    try { return realpath(folder); } catch { return null; }
  };
  const entryOf = (folder: string): Entry | undefined => folders.get(folder) ?? folders.get(realOf(folder) as string);
  const isHeld = (entry: Entry): boolean => !isClosed && folders.get(entry.folder) === entry;
  /** Whether the configuration has CBM; one that cannot be read cannot say no. */
  const isRegistered = (folder: string): boolean => {
    try { return !!registered(folder); } catch { return true; }
  };

  function sleep(ms: number): Promise<void> {
    return new Promise<void>((resolve) => {
      const wait: Wait = { resolve, timer: timers.setTimeout(() => { sleeps.delete(wait); resolve(); }, ms) };
      sleeps.add(wait);
    });
  }

  /** Nothing waits any more: every folder is gone, or the app quits. */
  function stopWaiting() {
    if (watchTimer) timers.clearTimeout(watchTimer);
    watchTimer = null;
    for (const wait of sleeps) {
      timers.clearTimeout(wait.timer);
      wait.resolve();
    }
    sleeps.clear();
  }

  function tellOnce(serviceId: string): void {
    if (told.has(serviceId)) return;
    told.add(serviceId);
    log.info(`[opencode] ${NEED_VERSION}`);
  }

  // --- Making sure of one folder ---

  /** One check at a time for a folder: a second call meanwhile gets the same answer. */
  function check(entry: Entry, found: FoundService | null = null): Promise<Result> {
    entry.running ??= make(entry, found).finally(() => { entry.running = null; });
    return entry.running;
  }

  /** Until the next check: 5 minutes after one that could tell, sooner after one that could not. */
  function done(entry: Entry, serviceId: string, result: Result, { canTell = result !== 'unavailable' }: { canTell?: boolean } = {}): Result {
    entry.checkedIn = serviceId;
    entry.retryMs = canTell ? 0 : Math.min(CHECK_EVERY_MS, entry.retryMs ? entry.retryMs * 2 : FIRST_RETRY_MS);
    entry.dueAt = timers.now() + (canTell ? CHECK_EVERY_MS : entry.retryMs);
    return result;
  }

  async function make(entry: Entry, found: FoundService | null): Promise<Result> {
    found ??= await service.discover();
    if (!isHeld(entry) || !found.ok) return 'unavailable';
    if (!isRecentVersion(found.version)) {
      tellOnce(found.id);
      return done(entry, found.id, 'unavailable', { canTell: true });
    }
    if (isRegistered(entry.folder)) return done(entry, found.id, 'present');
    const { name, config } = entry.server;
    const isFirstLoad = named.get(entry.folder) !== found.id;
    named.set(entry.folder, found.id);
    let isThere = await hasServerIn(service, entry.folder, name, { strict: true });
    if (isThere === false && isFirstLoad && isHeld(entry)) {
      await sleep(FIRST_LOAD_MS);
      if (isHeld(entry)) isThere = await hasServerIn(service, entry.folder, name, { strict: true });
    }
    if (!isHeld(entry)) return 'unavailable';
    if (isThere === null) return done(entry, found.id, 'unavailable');
    if (isThere) return done(entry, found.id, 'present');
    const put = await service.request('PUT', ROUTE + encodeURIComponent(name), { directory: entry.folder, body: { config: { ...config, cwd: entry.folder } } });
    if (put.status === 404) {
      tellOnce(found.id);
      return done(entry, found.id, 'unavailable', { canTell: true });
    }
    if (put.status !== 204 && put.status !== 200) {
      if (!refusedIn.has(found.id)) {
        refusedIn.add(found.id);
        log.warn(`[opencode] OpenCode's service refused the code graph's server (HTTP ${put.status})`);
      }
      return done(entry, found.id, 'unavailable');
    }
    added.set(entry.folder, { serviceId: found.id, name });
    log.info(`[opencode] the code graph was added to OpenCode's service for ${entry.folder}`);
    return done(entry, found.id, (await isConnected(entry, name)) ? 'added' : 'unavailable');
  }

  /** Once OpenCode says the server it was given is connected; false when it failed, or did not say in time. */
  async function isConnected(entry: Entry, name: string): Promise<boolean> {
    const giveUpAt = timers.now() + CONNECT_WAIT_MS;
    for (;;) {
      const { status, body } = await service.request('GET', '/api/mcp', { directory: entry.folder });
      const state = status === 200 ? statusOf(body, name) : null;
      if (state === 'connected') return true;
      if (state === 'failed') {
        log.warn(`[opencode] the code graph did not start in ${entry.folder}`);
        return false;
      }
      if (!isHeld(entry) || timers.now() >= giveUpAt) return false;
      await sleep(CONNECT_POLL_MS);
    }
  }

  // --- While folders are held ---

  function watch(): void {
    if (watchTimer || isClosed || !folders.size) return;
    watchTimer = timers.setTimeout(tick, WATCH_EVERY_MS);
  }

  /** A new service (a restart), or a check that is due: the folder is made sure of again. */
  async function tick(): Promise<void> {
    watchTimer = null;
    if (isClosed || !folders.size) return;
    const found = await service.discover();
    if (found.ok) {
      for (const entry of folders.values()) {
        if (!entry.running && (entry.checkedIn !== found.id || timers.now() >= entry.dueAt)) void check(entry, found);
      }
    }
    watch();
  }

  // --- What the app calls ---

  async function ensure(folder: string, server: unknown): Promise<Result> {
    const real = realOf(folder);
    if (!real || isClosed || !isServer(server)) return 'unavailable';
    let entry: Entry | undefined = folders.get(real);
    if (!entry) {
      entry = { folder: real, server, holds: 0, checkedIn: null, dueAt: 0, retryMs: 0, running: null };
      folders.set(real, entry);
    }
    entry.holds += 1;
    entry.server = server;
    watch();
    return check(entry);
  }

  function release(folder: string): void {
    const entry = entryOf(folder);
    if (!entry) return;
    entry.holds -= 1;
    if (entry.holds > 0) return;
    folders.delete(entry.folder);
    if (!folders.size) stopWaiting();
  }

  async function remove(folder: string): Promise<boolean> {
    const real = realOf(folder) ?? folder;
    const entry = folders.get(real);
    if (entry) {
      folders.delete(real);
      if (!folders.size) stopWaiting();
      await entry.running;
    }
    const ours = added.get(real);
    added.delete(real);
    if (!ours || isClosed) return false;
    const found = await service.discover();
    if (!found.ok || found.id !== ours.serviceId || isRegistered(real)) return false;
    const removed = await service.request('DELETE', ROUTE + encodeURIComponent(ours.name), { directory: real });
    const isRemoved = removed.status === 204 || removed.status === 200;
    if (isRemoved) log.info(`[opencode] the code graph was taken away from OpenCode's service for ${real}`);
    return isRemoved;
  }

  function close(): void {
    isClosed = true;
    folders.clear();
    stopWaiting();
  }

  return { ensure, release, remove, close };
}
