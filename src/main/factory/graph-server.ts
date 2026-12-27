// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// graph-server.ts: the code graph a run of the software factory reads, confined to the graph of its own job.
//
// A run does not start CBM (codebase-memory-mcp) itself: its MCP configuration names this server, on the loopback of the app's main
// process, and a token of its own that is random, kept in memory only and dead when the run ends or is stopped (`lease`). A call is
// checked (graph-tools.ts), and CBM is asked by the app's own session with `project` always set to the graph of the lease: the run
// cannot name another project, and the tools that write (index, delete, ADR, traces) and those that list every project are not
// offered. Nothing here indexes a graph: a worktree's is made by graph.ts, once, when the folder asks for it.
//
// The token goes to the CLI in its environment (`${NAME}` in the header of its MCP configuration, which the CLI expands), never in
// an argument, which `ps` shows to every user of the computer, and never in a file. The loopback, the Host and Origin checks, the
// size of a body and the refusals are the ones of Axiboard's own MCP server (session-control-mcp.ts).
//
// A slow or missing CBM never holds a stage: a call has a time limit and gives the run an error in words, and an answer is cut at
// MAX_ANSWER_CHARS. Nothing of a request or an answer is logged, not even a token or a query: only the name of the tool, and its
// failure's kind.

import crypto from 'node:crypto';
import http from 'node:http';
import { bearerToken, expectsContinue, headerValues, listen, readBody, refuse, refusalStatus, reply } from '../session-control-mcp';
import type { RpcAnswer } from '../session-control-mcp';
import { GRAPH_TOOL_NAMES, checkArguments, namesOtherProject, offeredTool } from './graph-tools';
import { codeOf, messageOf, isList } from '../../common/unknown-values';

type Dict = Record<string, unknown>;

/** What the server needs of the app's CBM session (cbm-client.ts). */
interface GraphCbm {
  call(tool: string, args: Dict, opts?: { timeoutMs?: number }): Promise<unknown>;
  request(method: string, params: unknown, opts?: { timeoutMs?: number }): Promise<unknown>;
}

interface GraphServerDeps {
  cbm: GraphCbm;
  log: (message: string) => void;
  /** Milliseconds a call of CBM may take; 40 seconds when left out. */
  callTimeoutMs?: number;
  /** The time in milliseconds; the clock when left out. */
  now?: () => number;
}

/** What a run is given to reach its graph: the address, and the token, which goes in an environment variable. */
interface GraphLease {
  url: string;
  token: string;
  /** The token dies and the calls in progress are dropped. */
  revoke: () => void;
}

/** One live token: the graph it reads, and what stops its calls. */
interface Grant {
  project: string;
  controller: AbortController;
}

/** CBM's tools as the runs are offered them: by name with their argument schema, and as the list; when it was read. */
interface Catalog {
  at: number;
  schemas: Map<string, Dict>;
  tools: Dict[];
}

/** The server that listens, and its address. */
interface Opened {
  url: string;
  server: http.Server;
}

const HOST = '127.0.0.1';
const ENDPOINT = '/mcp';
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26'];
const CALL_TIMEOUT_MS = 40_000;
const LIST_TIMEOUT_MS = 10_000;
const LIST_TTL_MS = 10 * 60_000;
const MAX_ANSWER_CHARS = 60_000;
const MAX_IN_FLIGHT = 4;

const NAMES_OTHER_PROJECT = 'This answer names another repository, so it is not passed on: ask for the columns you need, not a whole edge.';
const NOT_AVAILABLE = 'The code graph of this repository is not available now: use Read, Grep and Glob.';

const isDict = (value: unknown): value is Dict => typeof value === 'object' && value !== null && !Array.isArray(value);
const hashOf = (token: string): string => crypto.createHash('sha256').update(token).digest('hex');

const rpcError = (id: unknown, code: number, message: string): RpcAnswer => ({ jsonrpc: '2.0', id, error: { code, message } });
const toolText = (text: string, isError: boolean): Dict => ({ content: [{ type: 'text', text }], isError });

/** The answer as the run reads it: CBM's JSON text, cut when it is long; never a list of the projects CBM has. */
function answerText(answer: unknown, tool = ''): string {
  const text = typeof answer === 'string' ? answer : JSON.stringify(answer);
  // CBM names every project it has when the one asked for is not there (a graph deleted during the run).
  if (text.includes('available_projects')) return NOT_AVAILABLE;
  if (namesOtherProject(tool, text)) return NAMES_OTHER_PROJECT;
  return text.length <= MAX_ANSWER_CHARS ? text : `${text.slice(0, MAX_ANSWER_CHARS)}\n[cut: the answer was longer than ${MAX_ANSWER_CHARS} characters; ask for less]`;
}

/** Rejects when the signal is aborted, or after `ms`; the wait ends with whichever comes first. */
function withLimit<T>(work: Promise<T>, ms: number, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stop = (): void => {
      clearTimeout(timer);
      reject(new Error('stopped'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      reject(new Error('timeout'));
    }, ms);
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
    });
  });
}

/** The tools of CBM as the runs are offered them, read when first asked and again every ten minutes. */
function createCatalog(deps: GraphServerDeps) {
  const now = deps.now ?? Date.now;
  let listed: Catalog | null = null;
  return async function read(signal: AbortSignal): Promise<Catalog> {
    if (listed !== null && now() - listed.at < LIST_TTL_MS) return listed;
    const answer = await withLimit(deps.cbm.request('tools/list', {}, { timeoutMs: LIST_TIMEOUT_MS }), LIST_TIMEOUT_MS, signal);
    const items = isDict(answer) && isList(answer.tools) ? answer.tools : [];
    const tools = GRAPH_TOOL_NAMES.flatMap((name) => {
      const tool = offeredTool(items.find((item) => isDict(item) && item.name === name));
      return tool === null ? [] : [tool];
    });
    const found: Catalog = { at: now(), schemas: new Map(tools.map((tool) => [tool.name, tool.inputSchema])), tools };
    if (tools.length > 0) listed = found;
    return found;
  };
}

type ReadCatalog = ReturnType<typeof createCatalog>;

/**
 * What a call that failed comes to for the run. CBM's own words for a call it refused (a symbol that is not there, a query it does
 * not support) go on, cut and checked like an answer: they help the run ask again. Any other failure (CBM down, slow or gone) is
 * logged by the tool's name and its kind and says only that the graph is not available.
 */
function failure(err: unknown, name: string, log: (message: string) => void): Dict {
  const code = codeOf(err);
  if (code === 'cbm-tool-error') return toolText(answerText(messageOf(err)), true);
  log(`factory: code graph server: ${name} failed (${code ?? messageOf(err)})`);
  return toolText(NOT_AVAILABLE, true);
}

/** One `tools/call`: checked, asked of CBM for the graph of the grant, answered in words. It never throws. */
function createCaller(deps: GraphServerDeps, catalog: ReadCatalog) {
  const callMs = deps.callTimeoutMs ?? CALL_TIMEOUT_MS;
  let inFlight = 0;

  async function ask(name: string, given: Dict, grant: Grant): Promise<Dict> {
    const schema = (await catalog(grant.controller.signal)).schemas.get(name);
    if (schema === undefined) return toolText(`The tool ${name} is not offered.`, true);
    const checked = checkArguments(name, given, schema);
    if ('error' in checked) return toolText(checked.error, true);
    const answer = await withLimit(deps.cbm.call(name, { ...checked.args, project: grant.project }, { timeoutMs: callMs }), callMs + 1000, grant.controller.signal);
    return toolText(answerText(answer, name), false);
  }

  return async function callTool(params: unknown, grant: Grant): Promise<Dict> {
    const name = isDict(params) && typeof params.name === 'string' ? params.name : '';
    const given = isDict(params) && isDict(params.arguments) ? params.arguments : {};
    if (inFlight >= MAX_IN_FLIGHT) return toolText('The code graph is busy: wait and ask again.', true);
    inFlight += 1;
    try {
      return await ask(name, given, grant);
    } catch (err) {
      return failure(err, name, deps.log);
    } finally {
      inFlight -= 1;
    }
  };
}

type CallTool = ReturnType<typeof createCaller>;

const result = (id: unknown, value: unknown): RpcAnswer => ({ jsonrpc: '2.0', id, result: value });

function initializeAnswer(id: unknown, params: unknown): RpcAnswer {
  const asked = isDict(params) ? params.protocolVersion : undefined;
  const version = PROTOCOL_VERSIONS.find((one) => one === asked) ?? PROTOCOL_VERSIONS[0];
  return result(id, { protocolVersion: version, capabilities: { tools: {} }, serverInfo: { name: 'axiboard-code-graph', version: '1' } });
}

/** The answer to one JSON-RPC message, or null when it gets none (a notification). */
function createAnswerer(catalog: ReadCatalog, callTool: CallTool) {
  async function listAnswer(id: unknown, grant: Grant): Promise<RpcAnswer> {
    try {
      return result(id, { tools: (await catalog(grant.controller.signal)).tools });
    } catch {
      return result(id, { tools: [] });
    }
  }

  return async function answerTo(message: unknown, grant: Grant): Promise<RpcAnswer | null> {
    if (!isDict(message) || message.jsonrpc !== '2.0') return rpcError(null, -32600, 'Invalid Request');
    const { id, method, params } = message;
    if (id === undefined) return null;
    if (method === 'initialize') return initializeAnswer(id, params);
    if (method === 'ping') return result(id, {});
    if (method === 'tools/list') return listAnswer(id, grant);
    if (method === 'tools/call') return result(id, await callTool(params, grant));
    return rpcError(id, -32601, 'Method not found');
  };
}

/** The tokens that are alive: by the hash of the token, each with the graph it reads. */
function createGrants() {
  const grants = new Map<string, Grant>();
  return {
    find: (token: string | null): Grant | undefined => (token !== null && TOKEN.test(token) ? grants.get(hashOf(token)) : undefined),
    issue(project: string): { token: string; grant: Grant; revoke: () => void } {
      const token = crypto.randomBytes(32).toString('base64url');
      const grant: Grant = { project, controller: new AbortController() };
      grants.set(hashOf(token), grant);
      return {
        token,
        grant,
        revoke: () => {
          grants.delete(hashOf(token));
          grant.controller.abort();
        },
      };
    },
    revokeAll(): void {
      for (const grant of grants.values()) grant.controller.abort();
      grants.clear();
    },
  };
}

type Grants = ReturnType<typeof createGrants>;

const isRevoked = (grant: Grant): boolean => grant.controller.signal.aborted;

/** The body of a request, or null when it was refused or its sender is gone. */
async function bodyOf(req: http.IncomingMessage, res: http.ServerResponse): Promise<string | null> {
  try {
    const body = await readBody(req, res);
    if (body === null) refuse(req, res, 413);
    return body;
  } catch {
    return null; // nobody waits for the answer any more
  }
}

/** The request handler: the refusals of Axiboard's own MCP server, then the token, the body and the answer. */
function createHandler(grants: Grants, answerTo: ReturnType<typeof createAnswerer>) {
  /** The status that refuses a request before its body is read, or null. */
  function refusalOf(req: http.IncomingMessage, token: string | null): number | null {
    const status = refusalStatus(req);
    if (status !== null) return status;
    if (grants.find(token) === undefined) return 401;
    return headerValues(req, 'expect').length > 0 && !expectsContinue(req) ? 417 : null;
  }

  /** The token of a request that may go on, or null after it was refused. */
  function admit(req: http.IncomingMessage, res: http.ServerResponse): string | null {
    const token = bearerToken(req);
    const refusal = refusalOf(req, token);
    if (refusal === null) return token;
    refuse(req, res, refusal);
    return null;
  }

  return async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const token = admit(req, res);
    const body = token === null ? null : await bodyOf(req, res);
    if (token === null || body === null) return;
    // A body can take a while: the run may be over by now.
    const grant = grants.find(token);
    if (grant === undefined || isRevoked(grant)) {
      refuse(req, res, 401);
      return;
    }
    let message: unknown;
    try {
      message = JSON.parse(body);
    } catch {
      reply(res, 400, rpcError(null, -32700, 'Parse error'));
      return;
    }
    const answer = await answerTo(message, grant);
    // A run that was stopped while the call was in progress gets no answer.
    if (isRevoked(grant)) res.destroy();
    else reply(res, answer ? 200 : 202, answer);
  };
}

/** A server on any free port of the loopback, whose requests `handle` takes; its address, or null when it cannot listen. */
async function listenOn(handle: ReturnType<typeof createHandler>, log: (message: string) => void): Promise<Opened | null> {
  const onRequest = (req: http.IncomingMessage, res: http.ServerResponse): void => {
    // Nothing here is meant to throw; a request that does is dropped, and says nothing of itself.
    handle(req, res).catch(() => res.destroy());
  };
  const server = http.createServer({ requireHostHeader: false }, onRequest);
  server.timeout = 0;
  server.maxHeadersCount = 0;
  server.on('checkContinue', onRequest);
  server.on('checkExpectation', onRequest);
  server.on('error', () => {});
  server.unref(); // an idle server never keeps the app, or a test, from ending
  try {
    const port = await listen(server, 0, new AbortController().signal);
    return { url: `http://${HOST}:${port}${ENDPOINT}`, server };
  } catch {
    server.close();
    log('factory: the code graph server could not listen on the loopback');
    return null;
  }
}

/** The server over `deps`. */
function createGraphServer(deps: GraphServerDeps) {
  const grants = createGrants();
  const catalog = createCatalog(deps);
  const handle = createHandler(grants, createAnswerer(catalog, createCaller(deps, catalog)));
  let opening: Promise<Opened | null> | null = null;
  let generation = 0; // each stop() starts another: a server that was opening meanwhile is closed

  /** The server, opened once; closed again at once when a stop() came while it was opening. */
  function opened(): Promise<Opened | null> {
    const mine = generation;
    opening ??= listenOn(handle, deps.log).then((found) => {
      if (found !== null && mine !== generation) {
        found.server.close();
        return null;
      }
      return found;
    });
    return opening;
  }

  /** A token for a run that reads the graph `project`; null when the server cannot listen. */
  async function lease(project: string): Promise<GraphLease | null> {
    const found = await opened();
    if (found === null) {
      opening = null;
      return null;
    }
    const { token, revoke } = grants.issue(project);
    return { url: found.url, token, revoke };
  }

  /** Every token dies, every call stops and the server closes (the app quits). */
  async function stop(): Promise<void> {
    generation += 1;
    grants.revokeAll();
    const closing = opening === null ? null : await opening;
    opening = null;
    if (closing === null) return;
    await new Promise<void>((resolve) => {
      closing.server.close(() => resolve());
      closing.server.closeAllConnections();
    });
  }

  return { lease, stop };
}

type GraphServer = ReturnType<typeof createGraphServer>;

export { createGraphServer };
export type { GraphCbm, GraphLease, GraphServer, GraphServerDeps };
