// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// api.ts — the GitLab API through `glab api`: REST and GraphQL, for a project on a host.
//
// glab is the only transport: it holds the login and talks to the host, so the app
// never sees a token. Every call names the host with --hostname, and the endpoint
// is checked here first: it cannot name another host, climb with `..` or look like
// an option. REST answers are read with -i, which gives the status, the paging
// headers (X-Next-Page, X-Total) and the rate-limit ones next to the body.

import { ACTION_TIMEOUT_MS, READ_TIMEOUT_MS, glabFailure, runGlab, thrownFailure } from './glab';
import type { GlabError, GlabResult } from './glab';

/** The host and the project path of a folder, as remote.ts gives them. */
export interface Target {
  host: string;
  path: string;
}

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** A REST answer: the JSON of the body (null when it has none), and what the headers say about paging. */
export interface RestOk<T> {
  ok: true;
  status: number;
  json: T;
  headers: Record<string, string>;
  nextPage: number | null;
  total: number | null;
}

export type RestResult<T> = RestOk<T> | GlabError;

/** A GraphQL answer: its `data`. */
export type GraphqlResult<T> = { ok: true; data: T } | GlabError;

export interface CallOptions {
  /** A JSON body, sent as it is. */
  body?: unknown;
  timeoutMs?: number;
}

const HOST_NAME = /^[a-z0-9][a-z0-9.-]*$/;
const PORT = /^\d{1,5}$/;
const ENDPOINT = /^[\w.~%/?=&,:+[\]-]+$/;
const METHODS: ReadonlySet<string> = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const BAD_REQUEST = 'This is not a request the app sends to GitLab.';
const UNREADABLE = 'GitLab answered with something the app cannot read.';

function badRequest(): GlabError {
  return { error: BAD_REQUEST, code: 'glab-failed' };
}

/** Whether `host` is a plain host name (with a port when it has one), never something that reads as an option. */
export function validHost(host: unknown): host is string {
  if (typeof host !== 'string' || host.length > 253) return false;
  const parts = host.split(':');
  const portOk = parts.length === 1 || (parts.length === 2 && PORT.test(parts[1] ?? ''));
  return portOk && HOST_NAME.test(parts[0] ?? '');
}

/** Whether `endpoint` stays on the host: a relative path of safe characters, with no `..` and no second host. */
export function validEndpoint(endpoint: unknown): endpoint is string {
  return typeof endpoint === 'string' && endpoint.length <= 2000 && ENDPOINT.test(endpoint)
    && !endpoint.startsWith('-') && !endpoint.includes('..') && !endpoint.includes('//') && !endpoint.includes(':/');
}

/** `projects/<encoded path>` and what follows it: the REST endpoint of a project. */
export function projectEndpoint(target: Target, rest = ''): string {
  return `projects/${encodeURIComponent(target.path)}${rest}`;
}

/** The head of an `-i` answer (status line and headers) and its body. */
function splitAnswer(stdout: string): { status: number; headers: Record<string, string>; body: string } | null {
  const end = /\r?\n\r?\n/.exec(stdout);
  const head = end ? stdout.slice(0, end.index) : stdout;
  const body = end ? stdout.slice(end.index + end[0].length) : '';
  const [statusLine = '', ...lines] = head.split(/\r?\n/);
  const status = /^HTTP\/\S+\s+(\d{3})/.exec(statusLine);
  if (!status) return null;
  const headers: Record<string, string> = {};
  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon > 0) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
  }
  return { status: Number(status[1]), headers, body };
}

function numberHeader(headers: Record<string, string>, name: string): number | null {
  const n = Number.parseInt(headers[name] ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseJson(text: string): { json: unknown } | null {
  if (!text.trim()) return { json: null };
  try { return { json: JSON.parse(text) as unknown }; } catch { return null; }
}

async function run(args: string[], input: string | null, timeoutMs: number): Promise<GlabResult | GlabError> {
  try {
    return await runGlab(args, { input, timeoutMs });
  } catch (err) {
    return thrownFailure(err);
  }
}

function isFailure(result: object): result is GlabError {
  return 'error' in result;
}

/** What a finished `glab api -i` run says: the answer, or the failure in plain words. */
function readRest<T>(result: GlabResult, host: string): RestResult<T> {
  if (result.code !== 0) return glabFailure(result, host);
  const answer = splitAnswer(result.stdout);
  const parsed = answer ? parseJson(answer.body) : null;
  if (!answer || !parsed) return { error: UNREADABLE, code: 'glab-failed' };
  return { ok: true, status: answer.status, json: parsed.json as T, headers: answer.headers, nextPage: numberHeader(answer.headers, 'x-next-page'), total: numberHeader(answer.headers, 'x-total') };
}

/** The arguments of a REST call: the endpoint, the host, the headers wanted, the method and, with a body, stdin as its source. */
function restArgs(host: string, method: Method, endpoint: string, hasBody: boolean): string[] {
  const args = ['api', endpoint, '--hostname', host, '-i', '-X', method];
  return hasBody ? [...args, '--input', '-', '-H', 'Content-Type: application/json'] : args;
}

/**
 * One REST call on `target`'s host: `endpoint` is relative to /api/v4 (`projects/…`, `user`, `version`).
 * A body is sent as JSON. The answer is the parsed JSON with the paging headers, or the failure in plain words.
 */
export async function rest<T = unknown>(target: Pick<Target, 'host'>, method: Method, endpoint: string, { body, timeoutMs }: CallOptions = {}): Promise<RestResult<T>> {
  if (!validHost(target.host) || !validEndpoint(endpoint) || !METHODS.has(method)) return badRequest();
  const hasBody = body !== undefined;
  const result = await run(restArgs(target.host, method, endpoint, hasBody), hasBody ? JSON.stringify(body) : null, timeoutMs ?? (method === 'GET' ? READ_TIMEOUT_MS : ACTION_TIMEOUT_MS));
  return isFailure(result) ? result : readRest<T>(result, target.host);
}

/** GET `endpoint` on `target`'s host. */
export function restGet<T = unknown>(target: Pick<Target, 'host'>, endpoint: string, options?: CallOptions): Promise<RestResult<T>> {
  return rest<T>(target, 'GET', endpoint, options);
}

interface GraphqlAnswer<T> {
  data?: T | null;
  errors?: { message?: unknown }[] | null;
}

/** The first message of a GraphQL answer's errors, or a plain one. */
function graphqlMessage(errors: GraphqlAnswer<unknown>['errors']): string {
  const first = errors?.[0]?.message;
  return typeof first === 'string' && first ? first : 'GitLab could not answer the query.';
}

/** What a finished `glab api graphql` run says: its data, or the failure in plain words. */
function readGraphql<T>(result: GlabResult, host: string): GraphqlResult<T> {
  if (result.code !== 0) return glabFailure(result, host);
  const answer = (parseJson(result.stdout)?.json ?? null) as GraphqlAnswer<T> | null;
  if (!answer) return { error: UNREADABLE, code: 'glab-failed' };
  if (answer.errors?.length && !answer.data) return { error: graphqlMessage(answer.errors), code: 'glab-failed' };
  return { ok: true, data: (answer.data ?? {}) as T };
}

/** One GraphQL query or mutation on `host`, with its variables. The answer is its `data`, or the failure in plain words. */
export async function graphql<T = unknown>(host: string, query: string, variables: Record<string, unknown> = {}, { timeoutMs = READ_TIMEOUT_MS }: CallOptions = {}): Promise<GraphqlResult<T>> {
  if (!validHost(host)) return badRequest();
  const result = await run(['api', 'graphql', '--hostname', host, '--input', '-'], JSON.stringify({ query, variables }), timeoutMs);
  return isFailure(result) ? result : readGraphql<T>(result, host);
}

/** The version of the GitLab at `host` ("17.9.1-ee"), or null when it cannot be read. */
export async function serverVersion(host: string): Promise<string | null> {
  const answer = await restGet<{ version?: unknown } | null>({ host }, 'version');
  return !isFailure(answer) && typeof answer.json?.version === 'string' ? answer.json.version : null;
}

/** Whether the version "17.9.1-ee" is at least `major.minor`; false for a version that cannot be read. */
export function versionAtLeast(version: string | null, major: number, minor = 0): boolean {
  const m = /^(\d+)\.(\d+)/.exec(version ?? '');
  if (!m) return false;
  const haveMajor = Number(m[1]);
  const haveMinor = Number(m[2]);
  return haveMajor > major || (haveMajor === major && haveMinor >= minor);
}
