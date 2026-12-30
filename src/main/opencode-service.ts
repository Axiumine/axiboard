// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// OpenCode's shared service, as Axiboard's tools reach it (design 5b).
// OpenCode 2 runs one service for all its sessions, and registers it in a file
// of its state folder. The app only reads that file: it never starts, stops or
// replaces the service. The session's own shell starts it (opencode-launch.js).
//
// The registration has the service's password, with which anybody can act on
// all the user's OpenCode sessions. It stays in this module's memory and in the
// headers of its requests: never in a log, an error, an argument, a variable of
// an environment, a result or anything a phone gets. So a registration is used
// only when it is a file of this user that nobody else may read, and only with
// a loopback address. Every request goes straight there, never through a proxy,
// whatever the app's environment says. And only while the registered process
// runs as this user: a service that was killed leaves its file, and its port
// may be another program's by then.

import nodeFs from 'fs';
import http from 'http';
import path from 'path';
import { codeOf } from '../common/unknown-values';

/** The first version with the tools: 2.4.1. */
const [MIN_MAJOR, MIN_MINOR, MIN_PATCH] = [2, 4, 1];
// A name the route refuses (400) when it is there; without it, the path is unknown (404).
const ROUTE_PROBE = '/api/experimental/client-mcp?name=bad%20name!';
const MAX_REGISTRATION_BYTES = 64 * 1024;
const MAX_ANSWER_BYTES = 1024 * 1024;
const REQUEST_TIME_LIMIT_MS = 10_000;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

type Json = Record<string, unknown>;

interface FetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string | undefined;
  signal?: AbortSignal | undefined;
}
interface FetchResponse {
  status: number;
  text(): Promise<string>;
}
type Fetch = (url: string, options?: FetchOptions) => Promise<FetchResponse>;

interface Stat {
  uid: number;
  mode: number;
  size: number;
  isFile(): boolean;
}
/** The part of `fs` the registration is read with. */
interface RegistrationFs {
  openSync(file: string, flags: number): number;
  fstatSync(fd: number): Stat;
  readFileSync(fd: number, encoding: 'utf8'): string;
  closeSync(fd: number): void;
  constants: { O_RDONLY: number; O_NOFOLLOW?: number };
}
interface Logger {
  info(message: string): void;
}

interface Service {
  id: string;
  version: string;
  url: string;
  pid: number;
  authorization: string;
}
type Registration = { ok: true; service: Service } | { ok: false; reason: string };
type DiscoverResult = { ok: true; id: string; version: string; url: string; reason?: undefined } | { ok: false; reason: string };
interface Answer {
  status: number;
  body: unknown;
}

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** A value as text, as String() writes it. */
const written = (value: unknown): string => String(value);

/** Is a version of OpenCode 2.4.1 or newer? Anything that is not one is not. */
export function isRecentVersion(version: unknown): boolean {
  const found = /^v?(\d+)\.(\d+)\.(\d+)/.exec(written(version ?? '').trim());
  if (!found) return false;
  const [major, minor, patch] = [Number(found[1]), Number(found[2]), Number(found[3])];
  if (major !== MIN_MAJOR) return major > MIN_MAJOR;
  return minor !== MIN_MINOR ? minor > MIN_MINOR : patch >= MIN_PATCH;
}

/** The origin of a loopback http address, or null for any other one. */
function loopbackOrigin(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' || !LOOPBACK.has(url.hostname) || url.username || url.password) return null;
  return url.origin;
}

/**
 * Does a process with this pid run as this user? `kill(pid, 0)` sends nothing
 * (`kill` is process.kill unless a test says otherwise).
 * ESRCH: there is none. EPERM: there is one, of another user, so it is not
 * this user's service either.
 */
export function processAlive(pid: unknown, kill: (pid: number, signal: number) => unknown = (target, signal) => process.kill(target, signal)): boolean {
  if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * A request to a loopback address, as fetch makes it: resolves { status,
 * text() }. It has an agent of its own, which knows of no proxy (Node's global
 * one follows the environment's when NODE_USE_ENV_PROXY is set). Rejects for
 * any other address before it connects.
 */
export function loopbackFetch(url: string, { method = 'GET', headers = {}, body, signal }: FetchOptions = {}): Promise<FetchResponse> {
  return new Promise((resolve, reject) => {
    if (!loopbackOrigin(url)) {
      reject(new Error('Only a loopback address can be reached'));
      return;
    }
    const request = http.request(new URL(url), { method, headers, signal, agent: false, timeout: REQUEST_TIME_LIMIT_MS }, (response) => {
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_ANSWER_BYTES) request.destroy(new Error('The answer is too long'));
        else chunks.push(chunk);
      });
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: Number(response.statusCode), text: () => Promise.resolve(text) });
      });
      response.on('error', reject);
    });
    request.on('timeout', () => request.destroy(new Error('No answer in time')));
    request.on('error', reject);
    request.end(body);
  });
}

/** Is what was opened not a file of this user that nobody else may read, or too large to be a registration? */
function isUnsafe(stat: Stat, uid: number | null): boolean {
  const isOthers = uid !== null && stat.uid !== uid;
  return !stat.isFile() || isOthers || (stat.mode & 0o077) !== 0 || stat.size > MAX_REGISTRATION_BYTES;
}

/**
 * The text of the registration in `file`, or why it is not read. A link is not
 * followed, and the file is checked through what was opened, so it cannot be
 * another one by then.
 */
function readProtected(fs: RegistrationFs, file: string, uid: number | null): { ok: true; text: string } | { ok: false; reason: string } {
  let fd: number;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  } catch (err) {
    const code = codeOf(err);
    return { ok: false, reason: code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'unsafe' };
  }
  try {
    if (isUnsafe(fs.fstatSync(fd), uid)) return { ok: false, reason: 'unsafe' };
    return { ok: true, text: fs.readFileSync(fd, 'utf8') };
  } catch {
    return { ok: false, reason: 'unreadable' };
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      // What was read, or why it was not, is the answer either way.
    }
  }
}

const isFilled = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isPid = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** The service a registration's text describes, when it is complete and on this computer. */
function serviceOf(text: string): Registration {
  const registration = parseJson(text);
  if (!isObject(registration)) return { ok: false, reason: 'broken' };
  const { id, version, url, pid, password } = registration;
  if (!isFilled(id) || typeof version !== 'string' || typeof url !== 'string' || !isPid(pid) || !isFilled(password)) return { ok: false, reason: 'broken' };
  const origin = loopbackOrigin(url);
  if (!origin) return { ok: false, reason: 'not local' };
  const basic = Buffer.from(`opencode:${password}`).toString('base64');
  return { ok: true, service: { id, version, url: origin, pid, authorization: `Basic ${basic}` } };
}

/** The registration in `file`, read once and checked: { ok: true, service } or { ok: false, reason }. */
function readRegistration(fs: RegistrationFs, file: string, uid: number | null): Registration {
  const read = readProtected(fs, file, uid);
  return read.ok ? serviceOf(read.text) : read;
}

interface ServiceOptions {
  stateHome: string;
  fs?: RegistrationFs;
  fetch?: Fetch;
  uid?: number | null;
  log?: Logger;
  isAlive?: (pid: number) => boolean;
}

/** One state folder's service, and what was last found of it. */
type Connection = Required<ServiceOptions> & {
  file: string;
  found: Service | null; // the service as /api/info last confirmed it
  route: { id: string; answer: string } | null; // supportsClientMcp's answer for one service: { id, answer }
  lastReason: string | null; // said once in the log, until it changes
};

/** One request to `service`, which must still run. Its error is never shown: it may quote the request. */
async function ask({ isAlive, fetch }: Connection, service: Service, { method, apiPath, query = '', body, signal }: { method: string; apiPath: string; query?: string; body?: unknown; signal?: AbortSignal | undefined }): Promise<Answer> {
  if (!isAlive(service.pid)) return { status: 0, body: null };
  try {
    const response = await fetch(new URL(apiPath + query, service.url).href, {
      method,
      signal,
      headers: {
        Authorization: service.authorization,
        Accept: 'application/json',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: parseJson(await response.text()) };
  } catch {
    return { status: 0, body: null };
  }
}

function lost(connection: Connection, reason: string): DiscoverResult {
  connection.found = null;
  if (reason !== connection.lastReason) connection.log.info(`[opencode] the service in ${connection.stateHome} cannot be used now: ${reason}`);
  connection.lastReason = reason;
  return { ok: false, reason };
}

async function discover(connection: Connection, { signal }: { signal?: AbortSignal | undefined } = {}): Promise<DiscoverResult> {
  const read = readRegistration(connection.fs, connection.file, connection.uid);
  if (!read.ok) return lost(connection, read.reason);
  const candidate = read.service;
  if (!connection.isAlive(candidate.pid)) return lost(connection, 'gone');
  const { status, body } = await ask(connection, candidate, { method: 'GET', apiPath: '/api/info', signal });
  if (status === 503) return lost(connection, 'starting');
  if (status === 401) return lost(connection, 'refused');
  if (status !== 200) return lost(connection, 'unreachable');
  if (!isObject(body) || Number(body.pid) !== candidate.pid || String(body.version) !== candidate.version) return lost(connection, 'mismatch');
  connection.found = candidate;
  connection.lastReason = null;
  return { ok: true, id: candidate.id, version: candidate.version, url: candidate.url };
}

async function current(connection: Connection, signal?: AbortSignal): Promise<Service | null> {
  if (connection.found && !connection.isAlive(connection.found.pid)) connection.found = null;
  if (!connection.found) await discover(connection, { signal });
  return connection.found;
}

/** `location[directory]` for a request to `apiPath`, which may have a query of its own; nothing without a directory. */
function locationQuery(apiPath: string, directory: string | undefined): string {
  if (directory === undefined) return '';
  const joint = apiPath.includes('?') ? '&' : '?';
  return `${joint}location[directory]=${encodeURIComponent(directory)}`;
}

async function request(connection: Connection, method: string, apiPath: string, { directory, body, signal }: { directory?: string; body?: unknown; signal?: AbortSignal | undefined } = {}): Promise<Answer> {
  const query = locationQuery(apiPath, directory);
  const service = await current(connection, signal);
  if (!service) return { status: 0, body: null };
  const answer = await ask(connection, service, { method, apiPath, query, body, signal });
  // A new password: the service has started again, and its file says so.
  const renewed = answer.status === 401 && (await discover(connection, { signal })).ok ? connection.found : null;
  return renewed ? ask(connection, renewed, { method, apiPath, query, body, signal }) : answer;
}

/** What the route's status, for a name it refuses, says of the route. */
function routeAnswer(status: number): string {
  if (status === 400) return 'yes';
  return status === 404 ? 'no' : 'unknown';
}

async function supportsClientMcp(connection: Connection): Promise<string> {
  const service = await current(connection);
  if (!service) return 'unknown';
  if (!isRecentVersion(service.version)) return 'no';
  if (connection.route?.id === service.id) return connection.route.answer;
  const { status } = await ask(connection, service, { method: 'GET', apiPath: ROUTE_PROBE });
  const answer = routeAnswer(status);
  if (answer !== 'unknown') connection.route = { id: service.id, answer };
  return answer;
}

function socket({ found, isAlive }: Connection, apiPath: string, params: Record<string, string | number> = {}): { url: string; headers: { Authorization: string } } | null {
  if (!found || !isAlive(found.pid)) return null;
  const url = new URL(apiPath, found.url);
  url.protocol = 'ws:';
  url.search = Object.entries(params)
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join('&');
  return { url: url.href, headers: { Authorization: found.authorization } };
}

/**
 * The service registered in `<stateHome>/opencode/service.json`. `stateHome`
 * is the session shell's XDG_STATE_HOME, or ~/.local/state.
 *   discover({ signal }) reads the registration again and asks /api/info: resolves
 *                         { ok: true, id, version, url } or { ok: false, reason }
 *   request(method, path, { directory, body, signal })
 *                         resolves { status, body } (body parsed, or null); status 0 when
 *                         the service cannot be found or reached. A 401 reads the file again
 *   supportsClientMcp()   'yes', 'no' or 'unknown': 2.4.1 or newer, and the route is there.
 *                         'yes' and 'no' are kept for the service's id
 *   socket(path, params)  { url, headers } for a WebSocket to the service found, or null
 *   serviceId()           the id of the service found, or null
 * Nothing here rejects. `isAlive(pid)` is processAlive unless a test says otherwise.
 */
export function createOpencodeService({ stateHome, fs = nodeFs, fetch = loopbackFetch, uid = process.getuid?.() ?? null, log = console, isAlive = processAlive }: ServiceOptions) {
  const file = path.join(stateHome, 'opencode', 'service.json');
  const connection: Connection = { stateHome, fs, fetch, uid, log, isAlive, file, found: null, route: null, lastReason: null };
  return {
    discover: (options?: { signal?: AbortSignal }) => discover(connection, options),
    request: (method: string, apiPath: string, options?: { directory?: string; body?: unknown; signal?: AbortSignal | undefined }) => request(connection, method, apiPath, options),
    supportsClientMcp: () => supportsClientMcp(connection),
    socket: (apiPath: string, params?: Record<string, string | number>) => socket(connection, apiPath, params),
    serviceId: () => connection.found?.id ?? null,
  };
}
